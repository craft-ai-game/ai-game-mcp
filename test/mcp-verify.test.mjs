// `maker mcp verify`：用真实 MCP 客户端起子进程 server 做握手自检，并核对 IDE 配置文件。
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifyStdioServer, verifyMcp, EXPECTED_TOOLS } from "../dist/cli/commands/verify.js";
import { writeIdeConfig, SERVER_NAME } from "../dist/config/mcp-configs.js";
import { makeTempDir, removeDir } from "./helpers.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAKER_BIN = path.resolve(HERE, "..", "bin", "maker.js");

test("EXPECTED_TOOLS 是约定的标准套件 6 个工具", () => {
  assert.deepEqual([...EXPECTED_TOOLS].sort(), [
    "get_devkit",
    "get_status",
    "list_projects",
    "publish_project",
    "pull_project",
    "validate_artifact",
  ]);
});

test("verifyStdioServer：真实握手成功，tools/list 返回 6 个工具且 get_devkit 只读调用可用", async () => {
  const dir = makeTempDir("maker-verify-cwd-");
  try {
    const res = await verifyStdioServer({ entry: MAKER_BIN, cwd: dir });
    assert.equal(res.ok, true, `握手应通过，errors=${JSON.stringify(res.errors)} stderr=${res.stderr}`);
    assert.deepEqual(res.errors, []);
    assert.deepEqual(res.tools.map((t) => t.name).sort(), [...EXPECTED_TOOLS].sort());
    for (const t of res.tools) {
      assert.ok(t.title, `${t.name} 应带 title`);
      assert.ok(t.description, `${t.name} 应带 description`);
      assert.equal(t.hasInputSchema, true, `${t.name} 应声明 inputSchema`);
    }
    assert.ok(res.sample, "应有一次 get_devkit 示例调用结果");
    assert.equal(res.sample.isError, false);
    assert.equal(res.sample.templateFiles, 5);
    assert.equal(res.sample.constraintKeys, 12);
    assert.ok(res.sample.devkitVersion);
  } finally {
    removeDir(dir);
  }
});

test("verifyStdioServer：server 入口不存在时返回 ok=false 与错误原因，不抛异常", async () => {
  const res = await verifyStdioServer({ entry: path.join("Z:", "no-such-maker", "bin", "maker.js"), timeoutMs: 8000 });
  assert.equal(res.ok, false);
  assert.deepEqual(res.tools, []);
  assert.equal(res.sample, null);
  assert.ok(res.errors.length >= 1);
});

test("verifyMcp：IDE 配置未写入时报「未找到 craft-ai-game 的 MCP 配置」；写入后通过", async () => {
  const dir = makeTempDir("maker-verify-proj-");
  try {
    const missing = await verifyMcp({ ides: "cursor", targetDir: dir });
    assert.equal(missing.ok, false);
    assert.equal(missing.checks.length, 1);
    assert.equal(missing.checks[0].ide, "cursor");
    assert.equal(missing.checks[0].exists, false);
    assert.ok(missing.checks[0].file.endsWith(path.join(".cursor", "mcp.json")));
    assert.ok(missing.errors.some((e) => e.includes("cursor 未找到 craft-ai-game 的 MCP 配置")));
    // 握手本身应该是通过的，失败只来自配置缺失
    assert.equal(missing.handshake.ok, true);
    assert.equal(missing.tools.length, 6);

    writeIdeConfig("cursor", { targetDir: dir, apiBase: "http://gw.test:8080", binPath: MAKER_BIN });
    const ok = await verifyMcp({ ides: "cursor,codex", targetDir: dir });
    // codex 还没写，所以整体仍失败，但 cursor 这一项应命中
    assert.equal(ok.ok, false);
    const cursor = ok.checks.find((c) => c.ide === "cursor");
    assert.equal(cursor.exists, true);
    assert.equal(cursor.entry.serverName ?? SERVER_NAME, SERVER_NAME);
    assert.ok(ok.errors.some((e) => e.includes("codex 未找到")));
    assert.ok(!ok.errors.some((e) => e.includes("cursor")));

    writeIdeConfig("codex", { targetDir: dir, apiBase: "http://gw.test:8080", binPath: MAKER_BIN });
    const all = await verifyMcp({ ides: "cursor,codex", targetDir: dir });
    assert.equal(all.ok, true, `两个 IDE 都配好后应通过：${JSON.stringify(all.errors)}`);
    assert.deepEqual(all.errors, []);
    assert.ok(all.checks.every((c) => c.exists));
    assert.equal(all.sample.templateFiles, 5);
  } finally {
    removeDir(dir);
  }
});
