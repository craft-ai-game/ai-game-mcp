// 本地校验规则与后端 compiler.validate_files / _pick_entry 的对拍。
// 断言的是「文案与后端一致」，因为开发者/模型最先看到的就是这句话。
import test from "node:test";
import assert from "node:assert/strict";
import { validateFiles, checkImports, pickEntry } from "../dist/devkit/validate.js";
import { MAX_FILES, MAX_FILE_CHARS, MAX_TOTAL_CHARS } from "../dist/devkit/constraints.js";

const ok = (path, content = "export const a = 1;\n") => ({ path, content });

test("空文件树：与后端的空树文案一致", () => {
  for (const input of [[], null, undefined]) {
    const v = validateFiles(input);
    assert.equal(v.ok, false);
    assert.deepEqual(v.errors, ["产物文件树为空"]);
    assert.match(v.errorsText, /^产物文件树不合规，共 1 处问题：\n  1\. 产物文件树为空$/);
  }
});

test("只有一个入口文件即可通过，并自动识别入口", () => {
  const v = validateFiles([ok("src/main.ts")]);
  assert.equal(v.ok, true);
  assert.equal(v.entry, "src/main.ts");
  assert.equal(v.stats.files, 1);
  assert.equal(v.stats.bySuffix[".ts"], 1);
});

test("路径规范化：反斜杠转正斜杠、去掉开头的 ./", () => {
  const v = validateFiles([ok(".\\src\\main.ts"), ok("./src/a.ts")]);
  assert.equal(v.ok, true);
  assert.deepEqual(v.normalized.map((f) => f.path), ["src/main.ts", "src/a.ts"]);
  assert.equal(v.entry, "src/main.ts");
});

test("路径非法：以 / 开头、含 ..、含空字符都被拒", () => {
  for (const bad of ["/etc/passwd", "../secret.ts", "src/\0evil.ts"]) {
    const v = validateFiles([ok(bad), ok("src/main.ts")]);
    assert.equal(v.ok, false);
    assert.ok(v.errors.some((e) => e.startsWith("文件路径非法：")), `应报路径非法：${bad}`);
  }
});

test("去掉 ./ 后为空的路径被拒", () => {
  const v = validateFiles([ok("./"), ok("src/main.ts")]);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /路径去掉 \.\/ 后为空/.test(e)));
});

test("后缀白名单：.png 被拒且文案列出全部允许后缀", () => {
  const v = validateFiles([ok("src/main.ts"), ok("assets/logo.png", "x")]);
  assert.equal(v.ok, false);
  const line = v.errors.find((e) => e.includes("logo.png"));
  assert.ok(line);
  assert.match(line, /文件 assets\/logo\.png 的后缀 \.png 不被允许，只接受：/);
  assert.ok(line.includes(".glsl") && line.includes(".frag") && line.includes(".md"));
});

test("无后缀文件：后缀显示为 (无)", () => {
  const v = validateFiles([ok("src/main.ts"), ok("Makefile", "all:")]);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("的后缀 (无) 不被允许")));
});

test("重复路径：去掉 ./ 后视为同一文件", () => {
  const v = validateFiles([ok("src/main.ts"), ok("./src/main.ts", "export const b = 2;")]);
  assert.equal(v.ok, false);
  assert.deepEqual(v.errors, ["文件路径重复：src/main.ts（同一路径只能出现一次）"]);
});

test("非对象、缺 path、content 非字符串各自独立报错", () => {
  const v = validateFiles([null, { content: "x" }, { path: "src/a.ts", content: 123 }, ok("src/main.ts")]);
  assert.equal(v.ok, false);
  assert.ok(v.errors.includes('files[0] 不是对象，应为 {"path": ..., "content": ...}'));
  assert.ok(v.errors.includes("files[1] 缺少 path"));
  assert.ok(v.errors.includes("文件 src/a.ts 的 content 不是字符串"));
});

test("文件数超限：报出实际值与上限", () => {
  const files = [ok("src/main.ts")];
  for (let i = 0; i < MAX_FILES; i++) files.push(ok(`src/f${i}.ts`, "export const x = 0;\n"));
  const v = validateFiles(files);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e === `文件数 ${MAX_FILES + 1} 个，超过上限 ${MAX_FILES} 个（必须合并或删除多余文件）`));
});

test("单文件超限：报出实际字符数、上限与超出量", () => {
  const big = "a".repeat(MAX_FILE_CHARS + 5);
  const v = validateFiles([ok("src/main.ts"), ok("src/big.ts", big)]);
  assert.equal(v.ok, false);
  assert.equal(
    v.errors[0],
    `文件 src/big.ts 有 ${MAX_FILE_CHARS + 5} 字符，超过单文件上限 ${MAX_FILE_CHARS} 字符（约 ${Math.round(MAX_FILE_CHARS / 1024)}KB），实际超出 5 字符`,
  );
});

test("总量超限：按累加顺序在越界那条报错", () => {
  // 每份 200KB 文本（.txt 在允许后缀里），11 份即可超过 2MB
  const chunk = "a".repeat(200 * 1024);
  const files = [ok("src/main.ts")];
  for (let i = 0; i < 12; i++) files.push(ok(`src/b${i}.txt`, chunk));
  const v = validateFiles(files);
  assert.equal(v.ok, false);
  const line = v.errors.find((e) => e.startsWith("源码总量已达 "));
  assert.ok(line, "应报源码总量超限");
  assert.match(line, new RegExp(`超过上限 ${MAX_TOTAL_CHARS} 字符（约 2048KB），超出 \\d+ 字符`));
});

test("违规超过 8 条时只列前 8 条并给出剩余数量", () => {
  const files = [ok("src/main.ts")];
  for (let i = 0; i < 10; i++) files.push(ok(`assets/${i}.png`, "x"));
  const v = validateFiles(files);
  assert.equal(v.ok, false);
  assert.equal(v.errors.length, 10);
  const lines = v.errorsText.split("\n");
  assert.match(lines[0], /^产物文件树不合规，共 10 处问题：$/);
  assert.equal(lines.length, 1 + 8 + 1);
  assert.equal(lines.at(-1), "  …还有 2 处同类问题未列出");
});

test("入口：候选表命中的优先级（src/main.ts > src/index.ts > index.ts）", () => {
  const v = validateFiles([ok("index.ts"), ok("src/index.ts"), ok("src/main.ts")]);
  assert.equal(v.ok, true);
  assert.equal(v.entry, "src/main.ts");
});

test("入口：候选表都不命中时用正则兜底（如 src/game/main.tsx）", () => {
  // src/main.tsx 本身在候选表里；这里用子目录里的 main.tsx 触发正则兜底
  const v = validateFiles([ok("src/game/main.tsx"), ok("src/styles.css", "body{}")]);
  assert.equal(v.ok, true);
  assert.equal(v.entry, "src/game/main.tsx");
});

test("入口：显式声明的入口不存在时报错并列出实际文件", () => {
  const v = validateFiles([ok("src/main.ts"), ok("src/a.ts")], { entry: "src/entry.ts" });
  assert.equal(v.ok, false);
  assert.equal(v.entry, null);
  assert.match(v.errors[0], /^声明的入口 src\/entry\.ts 不在文件树里。文件树实际包含：/);
  assert.ok(v.errors[0].includes("src/main.ts"));
});

test("入口：显式声明存在时的反斜杠归一化", () => {
  const v = validateFiles([ok("src/main.ts")], { entry: "src\\main.ts" });
  assert.equal(v.ok, true);
  assert.equal(v.entry, "src/main.ts");
});

test("入口：完全找不到入口（只有样式）时报错", () => {
  const v = validateFiles([ok("src/styles.css", "body{}")]);
  assert.equal(v.ok, false);
  assert.match(v.errors[0], /^找不到打包入口：请提供 src\/main\.ts，或在请求里指定 entry。当前文件：/);
});

test("文件级错误存在时不再做入口探测（避免叠加噪音）", () => {
  const v = validateFiles([ok("src/main.ts"), ok("assets/a.png", "x")]);
  assert.equal(v.entry, null);
  assert.ok(!v.errors.some((e) => e.startsWith("找不到打包入口")));
});

test("pickEntry 单独调用：声明缺失时不抛异常而是往 errors 里追加", () => {
  const errors = [];
  const entry = pickEntry([{ path: "a.ts" }], "src/main.ts", errors);
  assert.equal(entry, null);
  assert.equal(errors.length, 1);
});

test("checkImports：three 与相对路径放行，其它裸包报错", () => {
  const files = [
    { path: "src/main.ts", content: 'import * as THREE from "three";\nimport { x } from "./util";\nimport "three/examples/jsm/controls/OrbitControls.js";\n' },
    { path: "src/bad.ts", content: 'import { cloneDeep } from "lodash-es";\n' },
    { path: "src/bad2.ts", content: 'import "./side-effect-only";\nimport foo from "foo";\n' },
  ];
  const problems = checkImports(files);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /文件 src\/bad\.ts 引入了外部包 "lodash-es"/);
  assert.match(problems[1], /文件 src\/bad2\.ts 引入了外部包 "foo"/);
});

test("checkImports：只扫脚本文件，样式与文档里的 import 字样不算", () => {
  const files = [{ path: "README.md", content: 'import x from "not-a-package";' }];
  assert.deepEqual(checkImports(files), []);
});
