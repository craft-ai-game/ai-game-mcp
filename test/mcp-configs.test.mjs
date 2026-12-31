// MCP 配置生成：IDE 解析、各编辑器 JSON / TOML 合并、保留其它配置、拒绝覆盖坏文件、绝不写令牌。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  SERVER_NAME,
  SUPPORTED_IDES,
  parseIdeList,
  ideTargets,
  serverCommand,
  mergeJson,
  mergeCodexToml,
  writeIdeConfig,
  readServerEntry,
} from "../dist/config/mcp-configs.js";
import { makeTempDir, removeDir } from "./helpers.mjs";

test("parseIdeList：别名、空白、去重、all", () => {
  assert.deepEqual(parseIdeList("cursor,claude"), ["cursor", "claude"]);
  assert.deepEqual(parseIdeList(" claude-code  cursor , claude "), ["claude", "cursor"]);
  assert.deepEqual(parseIdeList("vscode-insiders,codex,vscode"), ["vscode", "codex"]);
  assert.deepEqual(parseIdeList("all"), SUPPORTED_IDES);
  assert.deepEqual(parseIdeList("all,cursor"), SUPPORTED_IDES);
  assert.deepEqual(parseIdeList(""), []);
  assert.deepEqual(parseIdeList(null), []);
  assert.throws(() => parseIdeList("cursor,unknown-ide"), /不支持的 IDE/);
});

test("parseIdeList：国产智能体与国际 CLI 的别名", () => {
  assert.deepEqual(parseIdeList("kimi-code,kimicode,kimi"), ["kimi"]);
  assert.deepEqual(parseIdeList("minimax-code,mcode,minimax"), ["minimax"]);
  assert.deepEqual(parseIdeList("codebuddy-code"), ["codebuddy"]);
  assert.deepEqual(parseIdeList("qodercli"), ["qoder"]);
  assert.deepEqual(parseIdeList("zai-code,zcode"), ["zcode"]);
  assert.deepEqual(parseIdeList("dsh,deepseek-harness,deepseek"), ["deepseek"]);
  assert.deepEqual(parseIdeList("workbuddy"), ["workbuddy"]);
  assert.deepEqual(parseIdeList("gemini-cli,gemini"), ["gemini"]);
  assert.deepEqual(parseIdeList("opencode"), ["opencode"]);
  assert.deepEqual(parseIdeList("copilot-cli,copilot"), ["copilot"]);
});

test("ideTargets：各 IDE 的配置文件位置与格式", () => {
  const targetDir = "/proj";
  const home = "/home/u";
  const pick = (ide, scope) => ideTargets(ide, { targetDir, home, scope })[0];
  assert.deepEqual(pick("cursor", "project"), { file: path.join(targetDir, ".cursor", "mcp.json"), format: "json-mcpServers" });
  assert.equal(pick("cursor", "global").file, path.join(home, ".cursor", "mcp.json"));
  assert.equal(pick("claude", "project").file, path.join(targetDir, ".mcp.json"));
  assert.equal(pick("claude", "global").file, path.join(home, ".claude.json"));
  assert.equal(pick("codex", "project").file, path.join(targetDir, ".codex", "config.toml"));
  assert.equal(pick("codex", "global").format, "toml-codex");
  assert.deepEqual(pick("vscode", "project"), { file: path.join(targetDir, ".vscode", "mcp.json"), format: "json-vscode" });
  assert.equal(pick("windsurf", "project").file, path.join(home, ".codeium", "windsurf", "mcp_config.json"));
  assert.equal(pick("trae", "project").file, path.join(targetDir, ".trae", "mcp.json"));
  // 新增客户端：国产智能体
  assert.deepEqual(pick("kimi", "project"), { file: path.join(targetDir, ".kimi", "mcp.json"), format: "json-mcpServers" });
  assert.equal(pick("kimi", "global").file, path.join(home, ".kimi", "mcp.json"));
  assert.equal(pick("minimax", "project").file, path.join(targetDir, ".mcp.json"));
  assert.equal(pick("minimax", "global").file, path.join(home, ".minimax", "mcp.json"));
  assert.equal(pick("codebuddy", "project").file, path.join(targetDir, ".mcp.json"));
  assert.equal(pick("codebuddy", "global").file, path.join(home, ".codebuddy", ".mcp.json"));
  assert.equal(pick("qoder", "project").file, path.join(targetDir, ".mcp.json"));
  assert.equal(pick("qoder", "global").file, path.join(home, ".qoder", "settings.json"));
  assert.deepEqual(pick("zcode", "project"), { file: path.join(targetDir, ".zcode", "config.json"), format: "json-zcode" });
  assert.equal(pick("zcode", "global").file, path.join(home, ".zcode", "cli", "config.json"));
  assert.deepEqual(pick("deepseek", "project"), { file: path.join(targetDir, ".dsh", "cordis.patch.yml"), format: "yaml-dsh" });
  assert.equal(pick("deepseek", "global").file, path.join(home, ".dsh", "cordis.patch.yml"));
  assert.equal(pick("workbuddy", "project").file, path.join(home, ".workbuddy", "mcp.json"));
  assert.equal(pick("workbuddy", "global").file, path.join(home, ".workbuddy", "mcp.json"));
  // 新增客户端：国际 CLI
  assert.deepEqual(pick("gemini", "project"), { file: path.join(targetDir, ".gemini", "settings.json"), format: "json-mcpServers" });
  assert.equal(pick("gemini", "global").file, path.join(home, ".gemini", "settings.json"));
  assert.deepEqual(pick("opencode", "project"), { file: path.join(targetDir, "opencode.json"), format: "json-opencode" });
  assert.equal(pick("opencode", "global").file, path.join(home, ".config", "opencode", "opencode.json"));
  assert.deepEqual(pick("copilot", "project"), { file: path.join(targetDir, ".copilot", "mcp-config.json"), format: "json-mcpServers" });
  assert.equal(pick("copilot", "global").file, path.join(home, ".copilot", "mcp-config.json"));
});

test("serverCommand：默认走 npx，开发态走本机 node + bin，apiBase 写进 env", () => {
  const def = serverCommand({});
  assert.equal(def.command, "npx");
  assert.deepEqual(def.args, ["-y", "@craft-ai-game/maker", "mcp", "serve"]);
  assert.deepEqual(def.env, {});

  const dev = serverCommand({ binPath: "/opt/ai-game-mcp/bin/maker.js", apiBase: "http://127.0.0.1:8080" });
  assert.equal(dev.command, process.execPath);
  assert.deepEqual(dev.args, ["/opt/ai-game-mcp/bin/maker.js", "mcp", "serve"]);
  assert.deepEqual(dev.env, { CRAFT_AI_GAME_API_BASE: "http://127.0.0.1:8080" });
});

test("mergeJson：保留其它键与其它 server，幂等", () => {
  const before = JSON.stringify({ mcpServers: { other: { command: "x" } }, theme: "dark" }, null, 2);
  const entry = { command: "npx", args: ["-y", "@craft-ai-game/maker", "mcp", "serve"] };
  const once = mergeJson(before, SERVER_NAME, entry);
  const doc = JSON.parse(once);
  assert.equal(doc.theme, "dark");
  assert.deepEqual(doc.mcpServers.other, { command: "x" });
  assert.deepEqual(doc.mcpServers[SERVER_NAME], entry);
  assert.equal(mergeJson(once, SERVER_NAME, entry), once, "再次合并结果应完全一致");
});

test("mergeJson：空内容/空文件新建 mcpServers；坏 JSON 或非对象拒绝覆盖", () => {
  const entry = { command: "npx", args: [] };
  assert.deepEqual(JSON.parse(mergeJson(null, SERVER_NAME, entry)), { mcpServers: { [SERVER_NAME]: entry } });
  assert.deepEqual(JSON.parse(mergeJson("   \n", SERVER_NAME, entry)), { mcpServers: { [SERVER_NAME]: entry } });
  assert.deepEqual(JSON.parse(mergeJson("{}", SERVER_NAME, entry)), { mcpServers: { [SERVER_NAME]: entry } });
  assert.throws(() => mergeJson("{ broken", SERVER_NAME, entry), /拒绝覆盖/);
  assert.throws(() => mergeJson("[1,2]", SERVER_NAME, entry), /拒绝覆盖/);
});

test("mergeCodexToml：新建 / 追加 / 替换同名段，其余内容原样保留", () => {
  const cmd = { command: "npx", args: ["-y", "@craft-ai-game/maker", "mcp", "serve"], env: { CRAFT_AI_GAME_API_BASE: "http://127.0.0.1:8080" } };
  const created = mergeCodexToml(null, SERVER_NAME, cmd);
  assert.match(created, /^\[mcp_servers\.craft-ai-game\]/);
  assert.match(created, /^command = "npx"$/m);
  assert.match(created, /^args = \["-y", "@craft-ai-game\/maker", "mcp", "serve"\]$/m);
  assert.match(created, /^\[mcp_servers\.craft-ai-game\.env\]$/m);
  assert.match(created, /^CRAFT_AI_GAME_API_BASE = "http:\/\/127\.0\.0\.1:8080"$/m);

  // 已有其它配置：追加且原样保留
  const existing = `model = "gpt-5"\n\n[mcp_servers.other]\ncommand = "foo"\n`;
  const appended = mergeCodexToml(existing, SERVER_NAME, { command: "npx", args: ["a"], env: {} });
  assert.ok(appended.startsWith(existing.trimEnd()));
  assert.match(appended, /\[mcp_servers\.other\]\ncommand = "foo"/);
  assert.match(appended, /\[mcp_servers\.craft-ai-game\]/);
  assert.doesNotMatch(appended, /\[mcp_servers\.craft-ai-game\.env\]/, "没有 env 时不写 env 段");

  // 已有同名段：替换而不是重复追加
  const replaced = mergeCodexToml(appended, SERVER_NAME, { command: "node", args: ["x.mjs", "mcp", "serve"], env: {} });
  assert.equal(replaced.match(/\[mcp_servers\.craft-ai-game\]/g).length, 1);
  assert.match(replaced, /\[mcp_servers\.craft-ai-game\]\ncommand = "node"/);
  assert.match(replaced, /\[mcp_servers\.other\]\ncommand = "foo"/);

  // 带 env 的段替换：旧 env 行不残留
  const replaced2 = mergeCodexToml(created, SERVER_NAME, { command: "npx", args: ["b"], env: {} });
  assert.doesNotMatch(replaced2, /CRAFT_AI_GAME_API_BASE/);
});

test("writeIdeConfig：cursor 首次 created、再次 unchanged，带 apiBase 写 env", () => {
  const dir = makeTempDir("maker-ide-");
  try {
    const [r1] = writeIdeConfig("cursor", { targetDir: dir, apiBase: "http://127.0.0.1:8080" });
    assert.equal(r1.ide, "cursor");
    assert.equal(r1.action, "created");
    assert.equal(r1.serverName, "craft-ai-game");
    assert.equal(r1.file, path.join(dir, ".cursor", "mcp.json"));
    const doc = JSON.parse(fs.readFileSync(r1.file, "utf8"));
    const entry = doc.mcpServers["craft-ai-game"];
    assert.equal(entry.command, "npx");
    assert.deepEqual(entry.args, ["-y", "@craft-ai-game/maker", "mcp", "serve"]);
    assert.deepEqual(entry.env, { CRAFT_AI_GAME_API_BASE: "http://127.0.0.1:8080" });

    const [r2] = writeIdeConfig("cursor", { targetDir: dir, apiBase: "http://127.0.0.1:8080" });
    assert.equal(r2.action, "unchanged");

    const [r3] = writeIdeConfig("cursor", { targetDir: dir, apiBase: "http://gw:9000" });
    assert.equal(r3.action, "updated");
    assert.equal(JSON.parse(fs.readFileSync(r3.file, "utf8")).mcpServers["craft-ai-game"].env.CRAFT_AI_GAME_API_BASE, "http://gw:9000");
  } finally {
    removeDir(dir);
  }
});

test("writeIdeConfig：vscode 带 type=stdio；已有配置里的其它 server 不被破坏", () => {
  const dir = makeTempDir("maker-ide-");
  try {
    const vscodeFile = path.join(dir, ".vscode", "mcp.json");
    fs.mkdirSync(path.dirname(vscodeFile), { recursive: true });
    fs.writeFileSync(vscodeFile, JSON.stringify({ inputs: [], servers: { keep: { command: "k" } }, mcpServers: { other: { command: "o" } } }, null, 2), "utf8");
    const [r] = writeIdeConfig("vscode", { targetDir: dir });
    assert.equal(r.action, "updated");
    const doc = JSON.parse(fs.readFileSync(vscodeFile, "utf8"));
    assert.deepEqual(doc.inputs, []);
    assert.deepEqual(doc.servers, { keep: { command: "k" } });
    assert.deepEqual(doc.mcpServers.other, { command: "o" });
    assert.equal(doc.mcpServers["craft-ai-game"].type, "stdio");
    assert.equal(doc.mcpServers["craft-ai-game"].command, "npx");
  } finally {
    removeDir(dir);
  }
});

test("writeIdeConfig：坏 JSON 抛错且不修改原文件", () => {
  const dir = makeTempDir("maker-ide-");
  try {
    const file = path.join(dir, ".mcp.json");
    fs.writeFileSync(file, "{ not valid json", "utf8");
    assert.throws(() => writeIdeConfig("claude", { targetDir: dir }), /拒绝覆盖/);
    assert.equal(fs.readFileSync(file, "utf8"), "{ not valid json");
  } finally {
    removeDir(dir);
  }
});

test("writeIdeConfig：zcode 嵌套 mcp.servers、opencode 的 mcp 键，幂等且保留其它配置", () => {
  const dir = makeTempDir("maker-ide-");
  try {
    const [z1] = writeIdeConfig("zcode", { targetDir: dir, apiBase: "http://127.0.0.1:8080" });
    assert.equal(z1.action, "created");
    assert.equal(z1.file, path.join(dir, ".zcode", "config.json"));
    const zdoc = JSON.parse(fs.readFileSync(z1.file, "utf8"));
    assert.equal(zdoc.mcp.servers["craft-ai-game"].command, "npx");
    zdoc.model = "glm-5";
    fs.writeFileSync(z1.file, JSON.stringify(zdoc, null, 2) + "\n", "utf8");
    const [z2] = writeIdeConfig("zcode", { targetDir: dir, apiBase: "http://127.0.0.1:8080" });
    assert.equal(z2.action, "unchanged");
    const zdoc2 = JSON.parse(fs.readFileSync(z2.file, "utf8"));
    assert.equal(zdoc2.model, "glm-5", "其它顶层键保留");
    assert.deepEqual(zdoc2.mcp.servers["craft-ai-game"].args, ["-y", "@craft-ai-game/maker", "mcp", "serve"]);

    const [o1] = writeIdeConfig("opencode", { targetDir: dir, apiBase: "http://127.0.0.1:8080" });
    assert.equal(o1.action, "created");
    assert.equal(o1.file, path.join(dir, "opencode.json"));
    const odoc = JSON.parse(fs.readFileSync(o1.file, "utf8"));
    const oe = odoc.mcp["craft-ai-game"];
    assert.equal(oe.type, "local");
    assert.deepEqual(oe.command, ["npx", "-y", "@craft-ai-game/maker", "mcp", "serve"]);
    assert.deepEqual(oe.environment, { CRAFT_AI_GAME_API_BASE: "http://127.0.0.1:8080" });
    const [o2] = writeIdeConfig("opencode", { targetDir: dir, apiBase: "http://127.0.0.1:8080" });
    assert.equal(o2.action, "unchanged");
  } finally {
    removeDir(dir);
  }
});

test("writeIdeConfig：deepseek(DSH) 写 cordis.patch.yml，追加/替换同名块、保留其它内容", () => {
  const dir = makeTempDir("maker-ide-");
  const home = makeTempDir("maker-home3-");
  try {
    const [d1] = writeIdeConfig("deepseek", { targetDir: dir, home, apiBase: "http://127.0.0.1:8080" });
    assert.equal(d1.action, "created");
    assert.equal(d1.file, path.join(dir, ".dsh", "cordis.patch.yml"));
    let text = fs.readFileSync(d1.file, "utf8");
    assert.match(text, /^- insert:$/m);
    assert.match(text, /serverName: craft-ai-game$/m);
    assert.match(text, /command: npx$/m);
    assert.match(text, /- '-y'$/m, "以 - 开头的参数要加引号");
    assert.match(text, /CRAFT_AI_GAME_API_BASE: 'http:\/\/127\.0\.0\.1:8080'$/m);

    // 已有其它配置：追加且原样保留
    const existing = "- insert:\n  - id: other-loader\n    name: some-plugin\n";
    fs.mkdirSync(path.join(dir, ".dsh"), { recursive: true });
    fs.writeFileSync(d1.file, existing, "utf8");
    const [d2] = writeIdeConfig("deepseek", { targetDir: dir, home, apiBase: "http://127.0.0.1:8080" });
    assert.equal(d2.action, "updated");
    text = fs.readFileSync(d2.file, "utf8");
    assert.ok(text.startsWith(existing.trimEnd()));
    assert.match(text, /id: other-loader/);
    assert.match(text, /serverName: craft-ai-game/);

    // 再次写入：替换同名块而不是重复追加
    const [d3] = writeIdeConfig("deepseek", { targetDir: dir, home, apiBase: "http://gw:9000" });
    assert.equal(d3.action, "updated");
    text = fs.readFileSync(d3.file, "utf8");
    assert.equal(text.match(/serverName: craft-ai-game/g).length, 1);
    assert.match(text, /CRAFT_AI_GAME_API_BASE: 'http:\/\/gw:9000'/);
    assert.match(text, /id: other-loader/, "其它 loader 块保留");

    // 全局作用域写 ~/.dsh/cordis.patch.yml
    const [d4] = writeIdeConfig("deepseek", { targetDir: dir, home, scope: "global" });
    assert.equal(d4.file, path.join(home, ".dsh", "cordis.patch.yml"));
  } finally {
    removeDir(dir);
    removeDir(home);
  }
});

test("writeIdeConfig：kimi/codebuddy/qoder/gemini/copilot 的用户级与工程级落点", () => {
  const dir = makeTempDir("maker-ide-");
  const home = makeTempDir("maker-home4-");
  try {
    const cases = [
      ["kimi", path.join(dir, ".kimi", "mcp.json"), path.join(home, ".kimi", "mcp.json")],
      ["minimax", path.join(dir, ".mcp.json"), path.join(home, ".minimax", "mcp.json")],
      ["codebuddy", path.join(dir, ".mcp.json"), path.join(home, ".codebuddy", ".mcp.json")],
      ["qoder", path.join(dir, ".mcp.json"), path.join(home, ".qoder", "settings.json")],
      ["gemini", path.join(dir, ".gemini", "settings.json"), path.join(home, ".gemini", "settings.json")],
      ["copilot", path.join(dir, ".copilot", "mcp-config.json"), path.join(home, ".copilot", "mcp-config.json")],
      ["workbuddy", path.join(home, ".workbuddy", "mcp.json"), path.join(home, ".workbuddy", "mcp.json")],
    ];
    for (const [ide, projectFile, globalFile] of cases) {
      const ideDir = path.join(dir, ide);
      const pf = projectFile.startsWith(home) ? projectFile : path.join(ideDir, path.relative(dir, projectFile));
      const [p] = writeIdeConfig(ide, { targetDir: ideDir, home, scope: "project" });
      assert.equal(p.file, pf, `${ide} 工程级落点`);
      assert.equal(p.action, "created");
      const [g] = writeIdeConfig(ide, { targetDir: ideDir, home, scope: "global" });
      assert.equal(g.file, globalFile, `${ide} 用户级落点`);
      assert.equal(readServerEntry(ide, { targetDir: ideDir, home, scope: "project" }).exists, true);
    }
    // gemini 全局写 settings.json 时保留已有设置
    const settingsFile = path.join(home, ".gemini", "settings.json");
    fs.writeFileSync(settingsFile, JSON.stringify({ theme: "dark", mcpServers: { other: { command: "x" } } }, null, 2), "utf8");
    const [g2] = writeIdeConfig("gemini", { targetDir: dir, home, scope: "global" });
    assert.equal(g2.action, "updated");
    const doc = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
    assert.equal(doc.theme, "dark");
    assert.deepEqual(doc.mcpServers.other, { command: "x" });
    assert.equal(doc.mcpServers["craft-ai-game"].command, "npx");
  } finally {
    removeDir(dir);
    removeDir(home);
  }
});

test("writeIdeConfig：codex 写 TOML；windsurf 只认全局目录；trae 写工程目录", () => {
  const dir = makeTempDir("maker-ide-");
  const home = makeTempDir("maker-home2-");
  try {
    const [codex] = writeIdeConfig("codex", { targetDir: dir, binPath: "D:/x/bin/maker.js" });
    assert.equal(codex.file, path.join(dir, ".codex", "config.toml"));
    const toml = fs.readFileSync(codex.file, "utf8");
    assert.match(toml, /^\[mcp_servers\.craft-ai-game\]$/m);
    assert.match(toml, /\[mcp_servers\.craft-ai-game\]\ncommand = ".*node(.exe)?"/);

    const [ws] = writeIdeConfig("windsurf", { targetDir: dir, home, scope: "project" });
    assert.equal(ws.file, path.join(home, ".codeium", "windsurf", "mcp_config.json"));
    assert.equal(ws.action, "created");

    const [trae] = writeIdeConfig("trae", { targetDir: dir });
    assert.equal(trae.file, path.join(dir, ".trae", "mcp.json"));
    assert.equal(readServerEntry("trae", { targetDir: dir }).exists, true);
  } finally {
    removeDir(dir);
    removeDir(home);
  }
});

test("MCP 配置里绝不出现设备令牌或凭证文件内容", () => {
  const dir = makeTempDir("maker-ide-");
  const home = makeTempDir("maker-home5-");
  try {
    const secret = "eyJhbGciOiJIUzI1NiJ9.SUPER_SECRET_PAYLOAD.signature";
    const token = { accessToken: secret };
    const results = SUPPORTED_IDES.map((ide) => writeIdeConfig(ide, { targetDir: dir, home, apiBase: "http://127.0.0.1:8080" })[0]);
    for (const r of results) {
      const text = fs.readFileSync(r.file, "utf8");
      assert.ok(!text.includes(secret) && !text.includes(token.accessToken), `${r.ide} 配置不应包含令牌`);
      assert.ok(!/authorization|bearer|token/i.test(text), `${r.ide} 配置不应出现 token/bearer 字样`);
    }
  } finally {
    removeDir(dir);
    removeDir(home);
  }
});

test("readServerEntry：未配置 / 配置正确 / 坏文件", () => {
  const dir = makeTempDir("maker-ide-");
  try {
    const none = readServerEntry("cursor", { targetDir: dir });
    assert.equal(none.exists, false);
    assert.equal(none.entry, null);

    writeIdeConfig("cursor", { targetDir: dir });
    const hit = readServerEntry("cursor", { targetDir: dir });
    assert.equal(hit.exists, true);
    assert.equal(hit.entry.command, "npx");

    fs.writeFileSync(path.join(dir, ".mcp.json"), "{oops", "utf8");
    assert.equal(readServerEntry("claude", { targetDir: dir }).exists, false);

    // 有文件但没有 craft-ai-game 这一项
    fs.writeFileSync(path.join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { other: {} } }), "utf8");
    const miss = readServerEntry("claude", { targetDir: dir });
    assert.equal(miss.exists, false);
    assert.equal(miss.entry, null);

    writeIdeConfig("codex", { targetDir: dir });
    const codex = readServerEntry("codex", { targetDir: dir });
    assert.equal(codex.exists, true);
    assert.match(codex.entry, /\[mcp_servers\.craft-ai-game\]/);

    writeIdeConfig("zcode", { targetDir: dir });
    const zcode = readServerEntry("zcode", { targetDir: dir });
    assert.equal(zcode.exists, true);
    assert.equal(zcode.entry.command, "npx");

    writeIdeConfig("opencode", { targetDir: dir });
    const opencode = readServerEntry("opencode", { targetDir: dir });
    assert.equal(opencode.exists, true);
    assert.deepEqual(opencode.entry.command, ["npx", "-y", "@craft-ai-game/maker", "mcp", "serve"]);

    writeIdeConfig("deepseek", { targetDir: dir });
    const dsh = readServerEntry("deepseek", { targetDir: dir });
    assert.equal(dsh.exists, true);
    assert.match(dsh.entry, /serverName: craft-ai-game/);

    // DSH 文件里没有本服务时判定为未配置
    fs.mkdirSync(path.join(dir, ".dsh"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".dsh", "cordis.patch.yml"), "- insert:\n  - id: other\n    name: x\n", "utf8");
    assert.equal(readServerEntry("deepseek", { targetDir: dir }).exists, false);
  } finally {
    removeDir(dir);
  }
});
