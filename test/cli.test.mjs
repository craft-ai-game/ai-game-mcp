// CLI 入口：参数解析、--version/--help、--json 输出形状、退出码、错误出口。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "../dist/cli/args.js";
import { run, VERSION } from "../dist/cli/index.js";
import { setOutputSink } from "../dist/cli/output.js";
import { installDevkitTo } from "../dist/core/service.js";
import { makeTempDir, removeDir, useIsolatedHome, writeTree, installFetchStub } from "./helpers.mjs";

/** 捕获 run() 期间的 CLI 输出文本，返回原始文本与退出码。注意：进程级 stdout 被 node:test 报告器占用，不能直接劫持。 */
async function runCapture(argv) {
  let out = "";
  const prev = setOutputSink((text) => {
    out += text;
  });
  try {
    const code = await run(argv, { exit: false });
    return { code, out };
  } finally {
    setOutputSink(prev);
  }
}

test("parseArgs：布尔 flag、--k=v、--k v、短选项、-- 之后进位置参数", () => {
  assert.deepEqual(parseArgs(["validate", "--json", "--target-dir", "D:/proj", "--entry=src/main.ts"]), {
    _: ["validate"],
    json: true,
    targetDir: "D:/proj",
    entry: "src/main.ts",
  });
  assert.deepEqual(parseArgs(["-j", "-h"]), { _: [], json: true, help: true });
  assert.deepEqual(parseArgs(["mcp", "install", "--ide", "cursor,claude", "--no-verify"]), {
    _: ["mcp", "install"],
    ide: "cursor,claude",
    noVerify: true,
  });
  // 非布尔 flag 后面直接跟另一个 flag：当作 true，不吞掉下一个 flag
  assert.deepEqual(parseArgs(["validate", "--entry", "--json"]), { _: ["validate"], entry: true, json: true });
  assert.deepEqual(parseArgs(["pull", "--", "--not-a-flag", "x"]), { _: ["pull", "--not-a-flag", "x"] });
  assert.deepEqual(parseArgs(["init", "--new", "--name=冒烟 小游戏"]), { _: ["init"], new: true, name: "冒烟 小游戏" });
});

test("--version / --help：退出码 0，--json 时输出机器可读 JSON", async () => {
  const v = await runCapture(["--version"]);
  assert.equal(v.code, 0);
  assert.equal(v.out.trim(), `@craft-ai-game/maker ${VERSION}`);

  const vj = await runCapture(["version", "--json"]);
  assert.equal(vj.code, 0);
  assert.deepEqual(JSON.parse(vj.out), { ok: true, version: VERSION, name: "@craft-ai-game/maker" });

  for (const argv of [["--help"], ["help"], []]) {
    const h = await runCapture(argv);
    assert.equal(h.code, 0);
    assert.match(h.out, /Craft AI Game Maker · 本地开发 CLI \/ MCP/);
    assert.match(h.out, /maker <命令> \[选项\]/);
    for (const cmd of ["login", "init", "projects", "pull", "dev-kit", "validate", "publish", "preview", "mcp serve", "mcp install", "mcp verify", "doctor"]) {
      assert.ok(h.out.includes(cmd), `帮助里应有 ${cmd}`);
    }
  }
});

test("未知命令：文本模式退出码 1 并提示 --help；--json 输出 {ok:false, code, error}", async () => {
  const t = await runCapture(["no-such-command"]);
  assert.equal(t.code, 1);
  assert.match(t.out, /未知命令：no-such-command/);

  const j = await runCapture(["no-such-command", "--json"]);
  assert.equal(j.code, 1);
  const doc = JSON.parse(j.out);
  assert.equal(doc.ok, false);
  assert.equal(doc.code, "Error");
  assert.match(doc.error, /未知命令/);
});

test("未登录跑 whoami / projects：--json 输出结构化错误，退出码 1", async () => {
  const home = makeTempDir("maker-cli-home-");
  const restore = useIsolatedHome(home);
  try {
    for (const cmd of ["whoami", "projects"]) {
      const r = await runCapture([cmd, "--json", "--api-base", "http://gw.test:8080"]);
      assert.equal(r.code, 1);
      const doc = JSON.parse(r.out);
      assert.equal(doc.ok, false);
      assert.equal(doc.code, "AuthRequiredError");
      assert.match(doc.error, /尚未登录/);
    }
  } finally {
    restore();
    removeDir(home);
  }
});

test("validate --json：通过时退出码 0，输出 files/entry/build；不通过时退出码 1", async () => {
  const dir = makeTempDir("maker-cli-proj-");
  try {
    installDevkitTo(dir, { projectName: "cli-test" });
    const ok = await runCapture(["validate", "--json", "--target-dir", dir, "--no-compile"]);
    assert.equal(ok.code, 0);
    const doc = JSON.parse(ok.out);
    assert.equal(doc.ok, true);
    assert.equal(doc.entry, "src/main.ts");
    assert.ok(doc.files >= 5);
    assert.equal(doc.build, null);
    assert.equal(doc.limits.files, 60);

    writeTree(dir, { "src/main.ts": 'import _ from "lodash";\nconsole.log(_);\n' });
    const bad = await runCapture(["validate", "--json", "--target-dir", dir]);
    assert.equal(bad.code, 1);
    const badDoc = JSON.parse(bad.out);
    assert.equal(badDoc.ok, false);
    assert.ok(badDoc.errors.some((e) => /外部包 "lodash"/.test(e)));
  } finally {
    removeDir(dir);
  }
});

test("doctor --json：未登录时退出码 1 并列出全部检查项", async () => {
  const home = makeTempDir("maker-cli-home-");
  const dir = makeTempDir("maker-cli-proj-");
  const restore = useIsolatedHome(home);
  try {
    const r = await runCapture(["doctor", "--json", "--target-dir", dir, "--api-base", "http://gw.test:8080"]);
    assert.equal(r.code, 1);
    const doc = JSON.parse(r.out);
    assert.equal(doc.ok, false);
    assert.deepEqual(doc.checks.map((c) => c.name), ["auth", "api", "binding", "project", "devkit"]);
    assert.ok(doc.checks.every((c) => c.ok === false ? c.name !== "project" : true));
  } finally {
    restore();
    removeDir(home);
    removeDir(dir);
  }
});

test("projects --json：登录后列出项目并标注当前目录绑定", async () => {
  const home = makeTempDir("maker-cli-home-");
  const dir = makeTempDir("maker-cli-proj-");
  const restore = useIsolatedHome(home);
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({ accessToken: "tok", baseUrl: "http://gw.test:8080", expiresAt: new Date(Date.now() + 86400000).toISOString() }), "utf8");
  const stub = installFetchStub({
    "GET /api/user/projects": { status: 200, body: [{ id: 154, name: "示例小游戏", status: "draft", engine: "three.js" }] },
    "GET /api/user/me/published": { status: 200, body: [{ id: 23, projectId: 154, status: "review", statusLabel: "待审核", category: "pet", islandKey: "pet" }] },
  });
  try {
    fs.mkdirSync(path.join(dir, ".craft-ai-game"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".craft-ai-game/project.json"), JSON.stringify({ projectId: 154, projectName: "示例小游戏" }), "utf8");
    const r = await runCapture(["projects", "--json", "--target-dir", dir]);
    assert.equal(r.code, 0);
    const doc = JSON.parse(r.out);
    assert.equal(doc.ok, true);
    assert.equal(doc.count, 1);
    assert.equal(doc.boundProjectId, 154);
    assert.equal(doc.projects[0].publishStatusLabel, "待审核");

    const text = await runCapture(["ls", "--target-dir", dir]);
    assert.equal(text.code, 0);
    assert.match(text.out, /#154\s+示例小游戏\s+\[draft\] · 待审核（pet） ← 当前目录已绑定/);
  } finally {
    stub.restore();
    restore();
    removeDir(home);
    removeDir(dir);
  }
});

test("publish --json：成功退出码 0；校验失败退出码 1 且 step=validate", async () => {
  const home = makeTempDir("maker-cli-home-");
  const dir = makeTempDir("maker-cli-proj-");
  const restore = useIsolatedHome(home);
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({ accessToken: "tok", baseUrl: "http://gw.test:8080", expiresAt: new Date(Date.now() + 86400000).toISOString() }), "utf8");
  installDevkitTo(dir, { projectName: "cli-test" });
  fs.mkdirSync(path.join(dir, ".craft-ai-game"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".craft-ai-game/project.json"), JSON.stringify({ projectId: 154, projectName: "cli-test" }), "utf8");
  const stub = installFetchStub({
    "POST /api/agent/artifacts": { status: 201, body: { id: 300, project_id: 154, version: 1, status: "SUCCESS", file_count: 5, bundle_bytes: 4000, build_ms: 10 } },
    "GET /api/user/catalog/islands": { status: 200, body: [{ id: 1, key: "pet", category: "pet", enabled: true }] },
    "POST /api/user/projects/154/publish": { status: 200, body: { id: 30, status: "review", statusLabel: "待审核", category: "pet", islandKey: "pet", islandName: "模拟经营岛", sharePath: "/s/x" } },
  });
  try {
    const ok = await runCapture(["publish", "--json", "--target-dir", dir]);
    assert.equal(ok.code, 0);
    const doc = JSON.parse(ok.out);
    assert.equal(doc.ok, true);
    assert.equal(doc.step, "done");
    assert.equal(doc.artifact.id, 300);
    assert.equal(doc.previewUrl, "http://gw.test:8080/api/agent/artifacts/300/preview.html");

    writeTree(dir, { "src/main.ts": 'import x from "moment";\nconsole.log(x);\n' });
    const bad = await runCapture(["publish", "--json", "--target-dir", dir]);
    assert.equal(bad.code, 1);
    const badDoc = JSON.parse(bad.out);
    assert.equal(badDoc.ok, false);
    assert.equal(badDoc.step, "validate");
  } finally {
    stub.restore();
    restore();
    removeDir(home);
    removeDir(dir);
  }
});

test("mcp install --json 与 install 别名：写入配置且不含令牌；坏 IDE 名报错退出码 1", async () => {
  const home = makeTempDir("maker-cli-home-");
  const dir = makeTempDir("maker-cli-proj-");
  const restore = useIsolatedHome(home);
  const prevBin = process.env.CRAFT_AI_GAME_MAKER_BIN;
  process.env.CRAFT_AI_GAME_MAKER_BIN = "/opt/ai-game-mcp/bin/maker.js";
  try {
    const r = await runCapture(["install", "--json", "--ide", "cursor,claude", "--target-dir", dir, "--api-base", "http://gw.test:8080"]);
    assert.equal(r.code, 0);
    const doc = JSON.parse(r.out);
    assert.equal(doc.ok, true);
    assert.equal(doc.configs.length, 2);
    assert.deepEqual(doc.configs.map((c) => c.ide), ["cursor", "claude"]);
    assert.ok(doc.configs.every((c) => c.action === "created"));
    for (const c of doc.configs) {
      const text = fs.readFileSync(c.file, "utf8");
      assert.ok(!text.includes("tok") && !/authorization/i.test(text));
      assert.ok(text.includes("maker.js"));
    }

    // 再装一次都是 unchanged
    const again = await runCapture(["mcp", "install", "--json", "--ide", "cursor,claude", "--target-dir", dir, "--api-base", "http://gw.test:8080"]);
    assert.equal(again.code, 0);
    assert.ok(JSON.parse(again.out).configs.every((c) => c.action === "unchanged"));

    const bad = await runCapture(["mcp", "install", "--json", "--ide", "nope", "--target-dir", dir]);
    assert.equal(bad.code, 1);
    assert.match(JSON.parse(bad.out).error, /不支持的 IDE/);

    const badSub = await runCapture(["mcp", "wat", "--json"]);
    assert.equal(badSub.code, 1);
    assert.match(JSON.parse(badSub.out).error, /未知的 mcp 子命令/);
  } finally {
    if (prevBin === undefined) delete process.env.CRAFT_AI_GAME_MAKER_BIN;
    else process.env.CRAFT_AI_GAME_MAKER_BIN = prevBin;
    restore();
    removeDir(home);
    removeDir(dir);
  }
});

test("preview：绑定项目后打印带令牌的预览地址，--json 中令牌脱敏", async () => {
  const home = makeTempDir("maker-cli-home-");
  const dir = makeTempDir("maker-cli-proj-");
  const restore = useIsolatedHome(home);
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({ accessToken: "SECRET-TOKEN-1234567890", baseUrl: "http://gw.test:8080" }), "utf8");
  fs.mkdirSync(path.join(dir, ".craft-ai-game"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".craft-ai-game/project.json"), JSON.stringify({ projectId: 154 }), "utf8");
  const stub = installFetchStub({
    "GET /api/user/me/published": { status: 200, body: [{ projectId: 154, artifactId: 268, status: "review", statusLabel: "待审核" }] },
  });
  try {
    const r = await runCapture(["preview", "--json", "--target-dir", dir]);
    assert.equal(r.code, 0);
    const doc = JSON.parse(r.out);
    assert.equal(doc.ok, true);
    assert.equal(doc.artifactId, 268);
    assert.equal(doc.previewUrl, "http://gw.test:8080/api/agent/artifacts/268/preview.html");
    assert.equal(doc.authUrl, "http://gw.test:8080/api/agent/artifacts/268/preview.html?token=<token>");
    assert.ok(!r.out.includes("SECRET-TOKEN-1234567890"), "--json 输出里不能出现明文令牌");
    assert.equal(doc.publishStatus, "待审核");
  } finally {
    stub.restore();
    restore();
    removeDir(home);
    removeDir(dir);
  }
});

test("dev-kit install/info：JSON 输出与未知子命令", async () => {
  const dir = makeTempDir("maker-cli-kit-");
  try {
    const info0 = await runCapture(["dev-kit", "info", "--json", "--target-dir", dir]);
    assert.equal(info0.code, 0);
    assert.equal(JSON.parse(info0.out).installed, false);

    const inst = await runCapture(["devkit", "install", "--json", "--target-dir", dir, "--name", "我的岛"]);
    assert.equal(inst.code, 0);
    const doc = JSON.parse(inst.out);
    assert.equal(doc.ok, true);
    assert.ok(doc.installed.includes("src/main.ts"));
    assert.ok(doc.devkitVersion);

    const info1 = await runCapture(["dev-kit", "info", "--json", "--target-dir", dir]);
    assert.equal(JSON.parse(info1.out).installed, true);

    const bad = await runCapture(["dev-kit", "wat", "--json"]);
    assert.equal(bad.code, 1);
    assert.match(JSON.parse(bad.out).error, /未知的 dev-kit 子命令/);
  } finally {
    removeDir(dir);
  }
});
