// 本地工程扫描 / 写回 / dev kit 安装 / 目录绑定。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readProjectFiles, writeProjectFiles, dirSummary } from "../dist/devkit/project.js";
import { installDevkit, templateFiles, devkitVersion } from "../dist/devkit/install.js";
import { loadBinding, saveBinding, clearBinding, resolveProjectId } from "../dist/core/binding.js";
import { makeTempDir, removeDir, writeTree } from "./helpers.mjs";

test("readProjectFiles 忽略 IDE 的 MCP 配置目录（回归：.cursor/.trae/.codex 不能被当源码上传）", () => {
  const dir = makeTempDir("maker-proj-");
  try {
    writeTree(dir, {
      "src/main.ts": "export {};\n",
      ".cursor/mcp.json": '{"mcpServers":{}}',
      ".trae/mcp.json": '{"mcpServers":{}}',
      ".codex/config.toml": "[mcp_servers.craft-ai-game]\n",
      ".vscode/mcp.json": '{"mcpServers":{}}',
      ".craft-ai-game/project.json": '{"projectId":1}',
      "node_modules/x/index.js": "module.exports = 1;",
      "dist/bundle.js": "console.log(1);",
    });
    const { files, ignored } = readProjectFiles(dir);
    assert.deepEqual(files.map((f) => f.path), ["src/main.ts"]);
    // 点文件与非法后缀进 ignored（.gitignore 之类）
    writeTree(dir, { ".gitignore": "node_modules/\n", "package-lock.json": "{}", "notes.pdf": "x" });
    const again = readProjectFiles(dir);
    assert.deepEqual(again.files.map((f) => f.path), ["src/main.ts"]);
    assert.ok(again.ignored.includes(".gitignore"));
    assert.ok(again.ignored.includes("package-lock.json"));
    assert.ok(again.ignored.includes("notes.pdf"));
    assert.equal(again.ignored.length, ignored.length + 3);
  } finally {
    removeDir(dir);
  }
});

test("readProjectFiles：后缀白名单、跳过 >2MB 大文件、按路径排序", () => {
  const dir = makeTempDir("maker-proj-");
  try {
    writeTree(dir, {
      "src/game/Game.ts": "// game\n",
      "src/main.ts": "// main\n",
      "src/main.css": "body{}\n",
      "README.md": "# hi\n",
      "tsconfig.json": "{}\n",
      "big.ts": "x".repeat(2 * 1024 * 1024 + 10),
      "image.png": "binary",
    });
    const { files, ignored, skippedLarge } = readProjectFiles(dir);
    assert.deepEqual(files.map((f) => f.path), ["README.md", "src/game/Game.ts", "src/main.css", "src/main.ts", "tsconfig.json"]);
    assert.deepEqual(skippedLarge, ["big.ts"]);
    assert.ok(ignored.includes("image.png"));
  } finally {
    removeDir(dir);
  }
});

test("readProjectFiles：目录不存在 / 不是目录时报明确错误", () => {
  const dir = makeTempDir("maker-proj-");
  try {
    assert.throws(() => readProjectFiles(path.join(dir, "nope")), /目录不存在/);
    writeTree(dir, { "a.txt": "x" });
    assert.throws(() => readProjectFiles(path.join(dir, "a.txt")), /不是目录/);
  } finally {
    removeDir(dir);
  }
});

test("writeProjectFiles 写回文件并拒绝越界路径", () => {
  const dir = makeTempDir("maker-proj-");
  try {
    const { written } = writeProjectFiles(dir, [
      { path: "src/main.ts", content: "a" },
      { path: "./src/game/Game.ts", content: "b" },
      { path: "src\\win\\path.ts", content: "c" },
    ]);
    assert.deepEqual(written, ["src/main.ts", "src/game/Game.ts", "src/win/path.ts"]);
    assert.equal(fs.readFileSync(path.join(dir, "src/game/Game.ts"), "utf8"), "b");
    assert.ok(fs.existsSync(path.join(dir, "src/win/path.ts")));

    for (const bad of ["/etc/passwd", "../escape.ts", "a/../../escape.ts", "src/\0evil.ts"]) {
      assert.throws(() => writeProjectFiles(dir, [{ path: bad, content: "x" }]), /拒绝写入越界路径/, bad);
    }
    assert.equal(fs.existsSync(path.join(path.dirname(dir), "escape.ts")), false);
  } finally {
    removeDir(dir);
  }
});

test("dirSummary 统计文件数、字符数与忽略数", () => {
  const dir = makeTempDir("maker-proj-");
  try {
    writeTree(dir, { "src/main.ts": "abcd", "src/a.css": "ef", ".env": "SECRET=1", "notes.txt": "hello" });
    const s = dirSummary(dir);
    assert.equal(s.fileCount, 3);
    assert.equal(s.totalChars, 4 + 2 + 5);
    assert.equal(s.ignoredCount, 1);
  } finally {
    removeDir(dir);
  }
});

test("installDevkit：首次写入模板与元信息，二次不覆盖用户改动", () => {
  const dir = makeTempDir("maker-kit-");
  try {
    const first = installDevkit(dir, { projectName: "冒烟小游戏" });
    assert.equal(first.installed.length, templateFiles().length);
    assert.deepEqual(first.skipped, []);
    assert.equal(first.installed.includes("package.json"), true);
    assert.equal(first.installed.includes("src/main.ts"), true);

    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    assert.equal(pkg.name, "冒烟小游戏");
    assert.ok(fs.existsSync(path.join(dir, "src/main.ts")));
    assert.ok(fs.existsSync(path.join(dir, "src/game/Game.ts")));
    assert.ok(fs.existsSync(path.join(dir, "tsconfig.json")));
    assert.ok(fs.existsSync(path.join(dir, "README.md")));

    const meta = JSON.parse(fs.readFileSync(path.join(dir, ".craft-ai-game/devkit.json"), "utf8"));
    assert.equal(meta.devkitVersion, devkitVersion());
    assert.ok(meta.constraints && meta.constraints.maxFiles === 60);
    assert.ok(fs.readFileSync(path.join(dir, ".gitignore"), "utf8").includes(".craft-ai-game/local-bundle.js"));

    // 用户改了源码后再装：不覆盖
    fs.writeFileSync(path.join(dir, "src/main.ts"), "// my game\n", "utf8");
    const second = installDevkit(dir, { projectName: "other" });
    assert.deepEqual(second.installed, []);
    assert.equal(second.skipped.length, templateFiles().length);
    assert.equal(fs.readFileSync(path.join(dir, "src/main.ts"), "utf8"), "// my game\n");

    // --force 才覆盖
    const forced = installDevkit(dir, { projectName: "other", force: true });
    assert.equal(forced.installed.length, templateFiles().length);
    assert.equal(forced.skipped.length, 0);
    assert.match(fs.readFileSync(path.join(dir, "src/main.ts"), "utf8"), /startGame/);
  } finally {
    removeDir(dir);
  }
});

test("installDevkit：已存在的 .gitignore 不被改写", () => {
  const dir = makeTempDir("maker-kit-");
  try {
    fs.writeFileSync(path.join(dir, ".gitignore"), "# mine\n", "utf8");
    installDevkit(dir);
    assert.equal(fs.readFileSync(path.join(dir, ".gitignore"), "utf8"), "# mine\n");
  } finally {
    removeDir(dir);
  }
});

test("binding：保存/读取/清除，resolveProjectId 优先级与校验", () => {
  const dir = makeTempDir("maker-bind-");
  try {
    assert.equal(loadBinding(dir), null);
    saveBinding(dir, { projectId: 154, projectName: "demo", apiBase: "http://127.0.0.1:8080" });
    const b = loadBinding(dir);
    assert.equal(b.projectId, 154);
    assert.equal(b.projectName, "demo");
    assert.equal(b.category, null);
    assert.ok(b.boundAt);
    assert.ok(fs.existsSync(path.join(dir, ".craft-ai-game/project.json")));
    // 绑定文件里绝不含令牌
    assert.ok(!/token/i.test(fs.readFileSync(path.join(dir, ".craft-ai-game/project.json"), "utf8")));

    assert.equal(resolveProjectId(dir, undefined), 154);
    assert.equal(resolveProjectId(dir, "200"), 200);
    assert.throws(() => resolveProjectId(dir, "abc"), /不是合法项目 ID/);
    assert.throws(() => resolveProjectId(dir, "0"), /不是合法项目 ID/);
    assert.equal(resolveProjectId(makeTempDir("maker-nobind-"), undefined), null);

    clearBinding(dir);
    assert.equal(loadBinding(dir), null);

    // 损坏的绑定文件视为无绑定
    fs.mkdirSync(path.join(dir, ".craft-ai-game"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".craft-ai-game/project.json"), "{bad", "utf8");
    assert.equal(loadBinding(dir), null);
  } finally {
    removeDir(dir);
  }
});
