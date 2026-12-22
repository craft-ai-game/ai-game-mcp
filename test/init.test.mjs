// `maker init` 一条命令的完整流程：登录 → 建项目 → 绑定 → 拉项目 → 装 dev kit → 写 MCP 配置 → 基础验证。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadBinding } from "../dist/core/binding.js";
import { run } from "../dist/cli/index.js";
import { setOutputSink } from "../dist/cli/output.js";
import { makeTempDir, removeDir, useIsolatedHome, installFetchStub } from "./helpers.mjs";

async function runCapture(argv) {
  let out = "";
  const prev = setOutputSink((text) => {
    out += text;
  });
  try {
    const code = await run(argv, { exit: false });
    let doc = null;
    try {
      doc = JSON.parse(out);
    } catch {
      doc = null;
    }
    return { code, out, doc };
  } finally {
    setOutputSink(prev);
  }
}

const ME = { status: 200, body: { user: { id: 101, username: "alice", role: "DEVELOPER" }, servedBy: "user" } };
const ISLANDS = { status: 200, body: [{ id: 1, key: "pet", category: "pet", enabled: true }] };

function seedLogin(home) {
  fs.writeFileSync(
    path.join(home, "credentials.json"),
    JSON.stringify({ accessToken: "tok-init-1234567890", baseUrl: "http://gw.test:8080", expiresAt: new Date(Date.now() + 86400000).toISOString() }),
    "utf8",
  );
}

/** init 会调到的读接口桩：项目列表可变、最新产物默认 404（新项目还没有产物）、岛屿只有一个 pet。 */
function installInitStub(state) {
  return installFetchStub({
    "GET /api/user/me": ME,
    "GET /api/user/projects": () => ({ status: 200, body: state.projects }),
    "POST /api/user/projects": (req) => {
      const created = { id: 200, name: req.body.name, engine: req.body.engine, status: "draft" };
      state.projects = [created, ...state.projects];
      return { status: 201, body: created };
    },
    "GET /api/agent/artifacts/latest": () => ({ status: 404, body: { error: "NOT_FOUND", message: "该项目还没有任何产物" } }),
    "GET /api/user/catalog/islands": ISLANDS,
  });
}

test("init --new --ide：一条命令跑通全流程，绑定目录、装 dev kit、写 MCP 配置、基础验证（含真实 MCP 握手）", async () => {
  const home = makeTempDir("maker-init-home-");
  const dir = makeTempDir("maker-init-proj-");
  const restore = useIsolatedHome(home);
  const prevBin = process.env.CRAFT_AI_GAME_MAKER_BIN;
  process.env.CRAFT_AI_GAME_MAKER_BIN = path.resolve("bin", "maker.js");
  seedLogin(home);
  const state = { projects: [{ id: 154, name: "旧项目", status: "draft" }] };
  const stub = installInitStub(state);
  try {
    const r = await runCapture([
      "init",
      "--json",
      "--new",
      "--name",
      "示例工程",
      "--ide",
      "cursor,claude",
      "--target-dir",
      dir,
      "--api-base",
      "http://gw.test:8080",
    ]);
    assert.equal(r.code, 0, `init 应成功退出，输出：${r.out}`);
    const doc = r.doc;
    assert.equal(doc.ok, true);
    assert.equal(doc.projectId, 200);
    assert.equal(doc.projectName, "示例工程");
    assert.equal(doc.baseUrl, "http://gw.test:8080");
    const names = doc.steps.map((s) => s.name);
    for (const n of ["login", "project", "bind", "pull", "devkit", "mcp", "validate", "platform", "mcp-verify"]) {
      assert.ok(names.includes(n), `steps 里应有 ${n}`);
    }
    assert.ok(doc.steps.every((s) => s.ok), `每一步都应为 ok：${JSON.stringify(doc.steps.filter((s) => !s.ok))}`);
    assert.match(doc.steps.find((s) => s.name === "mcp-verify").detail, /tools\/list 返回 6 个工具/);
    assert.match(doc.steps.find((s) => s.name === "project").detail, /已创建项目 #200 示例工程/);

    // 本地目录：绑定 + dev kit + MCP 配置
    assert.equal(loadBinding(dir).projectId, 200);
    assert.ok(fs.existsSync(path.join(dir, "src", "main.ts")));
    assert.ok(fs.existsSync(path.join(dir, ".craft-ai-game", "devkit.json")));
    for (const rel of [".cursor/mcp.json", ".mcp.json"]) {
      const text = fs.readFileSync(path.join(dir, rel), "utf8");
      assert.ok(text.includes("maker.js"), `${rel} 应指向本机 maker 入口`);
      assert.ok(!text.includes("tok-init-1234567890"), `${rel} 不应包含任何令牌`);
    }
    // 新项目没有产物，拉取步骤应明确标注跳过
    assert.match(doc.steps.find((s) => s.name === "pull").detail, /还没有产物/);
  } finally {
    stub.restore();
    restore();
    if (prevBin === undefined) delete process.env.CRAFT_AI_GAME_MAKER_BIN;
    else process.env.CRAFT_AI_GAME_MAKER_BIN = prevBin;
    removeDir(home);
    removeDir(dir);
  }
});

test("init --no-verify：跳过基础验证，不跑 MCP 握手；没有账号密码且未登录时报错退出码 1", async () => {
  const home = makeTempDir("maker-init-home-");
  const dir = makeTempDir("maker-init-proj-");
  const restore = useIsolatedHome(home);
  try {
    const anon = await runCapture(["init", "--json", "--target-dir", dir, "--api-base", "http://gw.test:8080"]);
    assert.equal(anon.code, 1);
    assert.equal(anon.doc.ok, false);
    assert.match(anon.doc.error, /尚未登录/);

    seedLogin(home);
    const state = { projects: [{ id: 154, name: "已有项目", status: "draft" }] };
    const stub = installInitStub(state);
    try {
      // 不传 --new：非交互默认用最近更新（列表第一个）的项目
      const r = await runCapture(["init", "--json", "--no-verify", "--target-dir", dir, "--api-base", "http://gw.test:8080"]);
      assert.equal(r.code, 0, `输出：${r.out}`);
      const doc = r.doc;
      assert.equal(doc.ok, true);
      assert.equal(doc.projectId, 154);
      const names = doc.steps.map((s) => s.name);
      assert.ok(names.includes("validate"));
      assert.ok(!names.includes("platform"), "--no-verify 时不应做平台检查");
      assert.ok(!names.includes("mcp-verify"), "--no-verify 时不应做 MCP 握手");
      assert.match(doc.steps.find((s) => s.name === "validate").detail, /--no-verify/);
      assert.match(doc.steps.find((s) => s.name === "mcp").detail, /未指定 IDE/);
      assert.ok(fs.existsSync(path.join(dir, "src", "main.ts")), "仍然会装 dev kit");
    } finally {
      stub.restore();
    }
  } finally {
    restore();
    removeDir(home);
    removeDir(dir);
  }
});

test("init --project-id + --no-install：项目已有产物时优先拉源码；--project-id 不存在直接报错", async () => {
  const home = makeTempDir("maker-init-home-");
  const dir = makeTempDir("maker-init-proj-");
  const restore = useIsolatedHome(home);
  seedLogin(home);
  const stub = installFetchStub({
    "GET /api/user/me": ME,
    "GET /api/user/projects": {
      status: 200,
      body: [
        { id: 154, name: "小游戏", status: "draft" },
        { id: 200, name: "另一个", status: "draft" },
      ],
    },
    "GET /api/agent/artifacts/latest": {
      status: 200,
      body: {
        id: 268,
        project_id: 200,
        version: 3,
        status: "SUCCESS",
        file_count: 1,
        source_chars: 30,
        files: [{ path: "src/main.ts", content: "console.log('from platform');\n" }],
      },
    },
    "GET /api/user/catalog/islands": ISLANDS,
  });
  try {
    const r = await runCapture(["init", "--json", "--project-id", "200", "--no-install", "--no-verify", "--target-dir", dir, "--api-base", "http://gw.test:8080"]);
    assert.equal(r.code, 0, `输出：${r.out}`);
    const doc = r.doc;
    assert.equal(doc.projectId, 200);
    assert.match(doc.steps.find((s) => s.name === "pull").detail, /已拉取最近产物 #268/);
    assert.match(doc.steps.find((s) => s.name === "devkit").detail, /--no-install/);
    assert.equal(fs.readFileSync(path.join(dir, "src/main.ts"), "utf8"), "console.log('from platform');\n");
    assert.equal(loadBinding(dir).projectId, 200);

    const miss = await runCapture(["init", "--json", "--project-id", "999", "--target-dir", dir, "--api-base", "http://gw.test:8080"]);
    assert.equal(miss.code, 1);
    assert.match(miss.doc.error, /平台上找不到项目 #999/);
  } finally {
    stub.restore();
    restore();
    removeDir(home);
    removeDir(dir);
  }
});
