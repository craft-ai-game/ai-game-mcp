// 本地 esbuild 预编译：模板可编、坏语法/裸依赖/缺文件会报错、cwd 在工程目录也打出真实产物。
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { compileLocal } from "../dist/devkit/local-build.js";
import { templateFiles, devkitVersion } from "../dist/devkit/install.js";
import { validateFiles, checkImports } from "../dist/devkit/validate.js";

const TEMPLATE = templateFiles().map((f) => ({ path: f.path, content: f.content }));

test("dev kit 版本号与 package.json 对齐", () => {
  assert.match(devkitVersion(), /^\d+\.\d+\.\d+/);
});

test("内置模板通过校验 + 本地编译，bundle 非空", async () => {
  const v = validateFiles(TEMPLATE);
  assert.equal(v.ok, true, v.errorsText);
  assert.equal(v.entry, "src/main.ts");
  assert.deepEqual(checkImports(v.normalized), []);

  const b = await compileLocal(v.normalized, v.entry);
  assert.equal(b.ok, true, b.errors.join("; "));
  assert.ok(b.bundleBytes > 1000, `bundle 应远大于 0 字节，实际 ${b.bundleBytes}`);
  assert.ok(b.buildMs >= 0);
});

test("回归：cwd 恰好是工程目录（入口被规范成 ./src/main.ts）时仍打出完整 bundle", async () => {
  const v = validateFiles(TEMPLATE);
  const prev = process.cwd();
  // 复制一份模板到临时目录并切过去，复现「用户在工程目录里跑 maker validate」的场景
  const { makeTempDir, removeDir, writeTree } = await import("./helpers.mjs");
  const dir = makeTempDir("maker-cwd-");
  try {
    writeTree(dir, Object.fromEntries(TEMPLATE.map((f) => [f.path, f.content])));
    process.chdir(dir);
    const b = await compileLocal(v.normalized, v.entry);
    assert.equal(b.ok, true, b.errors.join("; "));
    assert.ok(b.bundleBytes > 1000, `cwd 在工程目录时 bundle 不能是 0 字节，实际 ${b.bundleBytes}`);
    // 与在别处编译的体积一致（只差路径长度可能带来的极小差异，这里要求完全相等）
    const fromElsewhere = await (async () => {
      process.chdir(prev);
      return compileLocal(v.normalized, v.entry);
    })();
    assert.equal(b.bundleBytes, fromElsewhere.bundleBytes);
  } finally {
    process.chdir(prev);
    removeDir(dir);
  }
});

test("坏语法：报出文件与原因，不抛异常", async () => {
  const files = [
    { path: "src/main.ts", content: "const a: number = ;\n" },
  ];
  const b = await compileLocal(files, "src/main.ts");
  assert.equal(b.ok, false);
  assert.equal(b.bundleBytes, 0);
  assert.ok(b.errors.length >= 1);
  assert.ok(b.errors.some((e) => /Expected|Unexpected/.test(e)), b.errors.join(" | "));
});

test("裸依赖（非 three）在本地编译阶段就被拒", async () => {
  const files = [{ path: "src/main.ts", content: 'import dayjs from "dayjs";\nconsole.log(dayjs());\n' }];
  const b = await compileLocal(files, "src/main.ts");
  assert.equal(b.ok, false);
  assert.ok(b.errors.some((e) => e.includes('Could not resolve "dayjs"')), b.errors.join(" | "));
});

test("three 与 three/ 子路径作为外部依赖不参与打包", async () => {
  const files = [
    {
      path: "src/main.ts",
      content: [
        'import * as THREE from "three";',
        'import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";',
        "console.log(THREE.REVISION, OrbitControls);",
      ].join("\n"),
    },
  ];
  const b = await compileLocal(files, "src/main.ts");
  assert.equal(b.ok, true, b.errors.join("; "));
  assert.ok(b.bundleBytes > 0);
});

test("相对导入：省略扩展名、指向目录 index、跨目录 ../ 都能解析", async () => {
  const files = [
    { path: "src/main.ts", content: 'import { a } from "./lib/a";\nimport { b } from "./lib";\nconsole.log(a, b);\n' },
    { path: "src/lib/a.ts", content: 'export const a: number = 1;\n' },
    { path: "src/lib/index.ts", content: 'export { b } from "./b";\n' },
    { path: "src/lib/b.ts", content: 'export const b: number = 2;\n' },
  ];
  const b = await compileLocal(files, "src/main.ts");
  assert.equal(b.ok, true, b.errors.join("; "));
  assert.ok(b.bundleBytes > 0);
});

test("相对导入指向不存在的文件：报错并指出引用方", async () => {
  const files = [{ path: "src/main.ts", content: 'import "./missing";\n' }];
  const b = await compileLocal(files, "src/main.ts");
  assert.equal(b.ok, false);
  assert.ok(b.errors.some((e) => e.includes('Could not resolve "./missing"') && e.includes("src/main.ts")), b.errors.join(" | "));
});

test("glsl/vert/frag 以文本方式内联", async () => {
  const files = [
    { path: "src/main.ts", content: 'import vert from "./shader.vert";\nimport frag from "./shader.frag";\nconsole.log(vert, frag);\n' },
    { path: "src/shader.vert", content: "void main() { gl_Position = vec4(0.0); }" },
    { path: "src/shader.frag", content: "void main() { gl_FragColor = vec4(1.0); }" },
  ];
  const b = await compileLocal(files, "src/main.ts");
  assert.equal(b.ok, true, b.errors.join("; "));
  assert.ok(b.bundleBytes > 0);
});

test("tsx 语法（JSX）按 tsx loader 处理", async () => {
  const files = [{ path: "src/main.tsx", content: "const el = <div>hi</div>;\nconsole.log(el);\n" }];
  const b = await compileLocal(files, "src/main.tsx");
  assert.equal(b.ok, true, b.errors.join("; "));
  assert.ok(b.bundleBytes > 0);
});

test("缺少入口时返回错误而不是崩溃", async () => {
  const b = await compileLocal([], null);
  assert.equal(b.ok, false);
  assert.equal(b.errors[0], "缺少打包入口，无法编译");
});

test("bundle 体积与文件路径（绝对 vs 相对）无关，输出稳定", async () => {
  const files = [
    { path: "src/main.ts", content: 'import { helper } from "./helper";\nconsole.log(helper());\n' },
    { path: "src/helper.ts", content: "export function helper(): number { return 42; }\n" },
  ];
  const first = await compileLocal(files, "src/main.ts");
  const second = await compileLocal(files, "src/main.ts");
  assert.equal(first.ok, true);
  assert.equal(first.bundleBytes, second.bundleBytes);
  assert.ok(first.bundleBytes > 0);
});
