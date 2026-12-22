// MCP 工具层（不经过传输）：六个工具的 ok / isError 分支、structuredContent 形状、get_devkit 默认只读。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  toolListProjects,
  toolPullProject,
  toolGetDevkit,
  toolValidateArtifact,
  toolPublishProject,
  toolGetStatus,
} from "../dist/mcp/tools.js";
import { installDevkitTo, getDevkitInfo } from "../dist/core/service.js";
import { loadBinding } from "../dist/core/binding.js";
import { makeTempDir, removeDir, useIsolatedHome, writeTree, installFetchStub } from "./helpers.mjs";

/** 所有工具结果都应带上和 JSON 文本一致的 structuredContent（undefined 字段按 JSON 序列化后的形态比较）。 */
function dataOf(result) {
  assert.equal(result.content?.length, 1);
  assert.equal(result.content[0].type, "text");
  const doc = JSON.parse(result.content[0].text);
  assert.deepEqual(JSON.parse(JSON.stringify(result.structuredContent)), doc, "structuredContent 应与文本内容一致");
  return doc;
}

const CRED = {
  accessToken: "tok-test-1234567890",
  baseUrl: "http://gw.test:8080",
  expiresAt: new Date(Date.now() + 3 * 86400000).toISOString(),
};

function seedLogin(home) {
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify(CRED), "utf8");
}

test("toolGetDevkit：默认只读，返回模板与约束，不往目录里写任何文件", async () => {
  const dir = makeTempDir("maker-mcp-kit-");
  try {
    const r = await toolGetDevkit({ target_dir: dir });
    assert.ok(!r.isError);
    const d = dataOf(r);
    assert.equal(d.ok, true);
    assert.ok(d.devkitVersion);
    assert.equal(d.installed, false);
    assert.equal(d.installedVersion, null);
    assert.equal(d.install, null, "没传 install 不应安装");
    assert.equal(d.template.length, 5);
    assert.ok(d.template.some((f) => f.path === "src/main.ts" && f.content.length > 0));
    assert.equal(d.constraints.maxFiles, 60);
    assert.deepEqual(d.constraints.externalPackages, ["three", "three/*"]);
    assert.deepEqual(fs.readdirSync(dir), [], "只读查询不应在工程目录里产生文件");
  } finally {
    removeDir(dir);
  }
});

test("toolGetDevkit：install=true 且给了 target_dir 才落盘，不覆盖已存在文件；没给目录时不安装", async () => {
  const dir = makeTempDir("maker-mcp-kit-");
  try {
    const noDir = await toolGetDevkit({ install: true });
    assert.ok(!noDir.isError);
    assert.equal(dataOf(noDir).install, null, "没有 target_dir 时没有可落盘的位置，保持只读");

    const r = await toolGetDevkit({ target_dir: dir, install: true });
    assert.ok(!r.isError);
    const d = dataOf(r);
    assert.ok(d.install);
    assert.equal(d.install.ok, true);
    assert.ok(d.install.installed.includes("src/main.ts"));
    assert.ok(d.install.installed.includes("src/game/Game.ts"));
    assert.ok(fs.existsSync(path.join(dir, "src/main.ts")));
    assert.equal(d.installed, false, "info 是在安装前读的，所以这一轮仍是未安装");
    assert.equal(getDevkitInfo({ targetDir: dir }).installed, true);

    // 用户改了模板文件后再 install：默认不覆盖
    fs.writeFileSync(path.join(dir, "src/main.ts"), "// 用户自己的代码\n", "utf8");
    const again = await toolGetDevkit({ target_dir: dir, install: true });
    const d2 = dataOf(again);
    assert.deepEqual(d2.install.installed, []);
    assert.ok(d2.install.skipped.includes("src/main.ts"));
    assert.equal(d2.installed, true);
    assert.equal(d2.installedVersion, d.devkitVersion);
    assert.equal(fs.readFileSync(path.join(dir, "src/main.ts"), "utf8"), "// 用户自己的代码\n");

    // force=true 才覆盖
    const forced = await toolGetDevkit({ target_dir: dir, install: true, force: true });
    assert.ok(dataOf(forced).install.installed.includes("src/main.ts"));
    assert.notEqual(fs.readFileSync(path.join(dir, "src/main.ts"), "utf8"), "// 用户自己的代码\n");
  } finally {
    removeDir(dir);
  }
});

test("toolListProjects：未登录返回 isError 与 AuthRequiredError；登录后合并发布状态", async () => {
  const home = makeTempDir("maker-mcp-home-");
  const restore = useIsolatedHome(home);
  try {
    const r = await toolListProjects({ api_base: "http://gw.test:8080" });
    assert.equal(r.isError, true);
    const d = dataOf(r);
    assert.equal(d.ok, false);
    assert.equal(d.code, "AuthRequiredError");
    assert.match(d.error, /尚未登录/);

    seedLogin(home);
    const stub = installFetchStub({
      "GET /api/user/projects": { status: 200, body: [{ id: 154, name: "小游戏", status: "draft" }] },
      "GET /api/user/me/published": {
        status: 200,
        body: [{ id: 23, projectId: 154, status: "review", statusLabel: "待审核", category: "pet", islandKey: "pet" }],
      },
    });
    try {
      const ok = await toolListProjects({});
      assert.ok(!ok.isError);
      const list = dataOf(ok);
      assert.equal(list.ok, true);
      assert.equal(list.count, 1);
      assert.equal(list.projects[0].publishStatusLabel, "待审核");
      assert.equal(list.projects[0].category, "pet");
      assert.equal(stub.calls[0].headers.Authorization, `Bearer ${CRED.accessToken}`);
    } finally {
      stub.restore();
    }
  } finally {
    restore();
    removeDir(home);
  }
});

test("toolPullProject：缺 project_id 且无绑定返回 isError；显式 project_id 或目录绑定都能拉回源码", async () => {
  const home = makeTempDir("maker-mcp-home-");
  const dir = makeTempDir("maker-mcp-proj-");
  const restore = useIsolatedHome(home);
  try {
    seedLogin(home);
    const stub = installFetchStub({
      "GET /api/user/projects": { status: 200, body: [{ id: 154, name: "小游戏", status: "draft" }] },
      "GET /api/agent/artifacts/latest": {
        status: 200,
        body: {
          id: 268,
          project_id: 154,
          version: 1,
          status: "SUCCESS",
          file_count: 2,
          source_chars: 40,
          bundle_bytes: 1200,
          build_ms: 30,
          files: [
            { path: "src/main.ts", content: "console.log(1);\n" },
            { path: "src/util.ts", content: "export const a = 1;\n" },
          ],
        },
      },
    });
    try {
      const miss = await toolPullProject({ target_dir: dir });
      assert.equal(miss.isError, true);
      assert.match(dataOf(miss).error, /缺少 project_id/);

      const r = await toolPullProject({ project_id: 154, target_dir: dir });
      assert.ok(!r.isError);
      const d = dataOf(r);
      assert.equal(d.ok, true);
      assert.equal(d.projectId, 154);
      assert.equal(d.projectName, "小游戏");
      assert.equal(d.artifact.id, 268);
      assert.equal(d.artifact.previewPath, "/api/agent/artifacts/268/preview.html");
      assert.equal(d.written.length, 2);
      assert.equal(fs.readFileSync(path.join(dir, "src/main.ts"), "utf8"), "console.log(1);\n");
      assert.equal(loadBinding(dir).projectId, 154);

      const latestCall = stub.calls.find((c) => c.path === "/api/agent/artifacts/latest");
      assert.deepEqual(latestCall.query, { project_id: "154" });

      // 不给 project_id：走目录绑定
      const again = await toolPullProject({ target_dir: dir });
      assert.ok(!again.isError);
      assert.equal(dataOf(again).projectId, 154);
    } finally {
      stub.restore();
    }
  } finally {
    restore();
    removeDir(home);
    removeDir(dir);
  }
});

test("toolValidateArtifact：通过时 isError 不置位；有约束错误时 isError 且带逐条文案", async () => {
  const dir = makeTempDir("maker-mcp-val-");
  try {
    installDevkitTo(dir, { projectName: "mcp-test" });
    const ok = await toolValidateArtifact({ target_dir: dir, compile: false });
    assert.ok(!ok.isError);
    const d = dataOf(ok);
    assert.equal(d.ok, true);
    assert.equal(d.entry, "src/main.ts");
    assert.equal(d.build, null);
    assert.equal(d.files, 5);

    writeTree(dir, {
      "src/main.ts": 'import _ from "lodash";\nimport x from "../outside";\nconsole.log(_, x);\n',
    });
    const bad = await toolValidateArtifact({ target_dir: dir, compile: false });
    assert.equal(bad.isError, true);
    const bd = dataOf(bad);
    assert.equal(bd.ok, false);
    assert.ok(bd.errors.some((e) => /外部包 "lodash"/.test(e)));
    assert.ok(bd.errorsText.includes("工程校验未通过"));
  } finally {
    removeDir(dir);
  }
});

test("toolPublishProject：成功返回 done + 预览地址；校验失败/上传被拒都返回 isError 与对应 step", async () => {
  const home = makeTempDir("maker-mcp-home-");
  const dir = makeTempDir("maker-mcp-proj-");
  const restore = useIsolatedHome(home);
  try {
    seedLogin(home);
    installDevkitTo(dir, { projectName: "mcp-test" });
    fs.mkdirSync(path.join(dir, ".craft-ai-game"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".craft-ai-game/project.json"), JSON.stringify({ projectId: 154, projectName: "mcp-test" }), "utf8");

    let uploadStatus = 201;
    const stub = installFetchStub({
      "POST /api/agent/artifacts": () =>
        uploadStatus === 201
          ? { status: 201, body: { id: 310, project_id: 154, version: 2, status: "SUCCESS", file_count: 5, bundle_bytes: 4800, build_ms: 40 } }
          : { status: uploadStatus, body: { error: "PRECHECK_FAILED", message: "产物预检未通过：入口文件不存在" } },
      "GET /api/user/catalog/islands": { status: 200, body: [{ id: 1, key: "pet", category: "pet", enabled: true }] },
      "POST /api/user/projects/154/publish": {
        status: 200,
        body: { id: 33, status: "review", statusLabel: "待审核", category: "pet", islandKey: "pet", islandName: "模拟经营岛", sharePath: "/s/abc" },
      },
    });
    try {
      const ok = await toolPublishProject({ target_dir: dir });
      assert.ok(!ok.isError);
      const d = dataOf(ok);
      assert.equal(d.ok, true);
      assert.equal(d.step, "done");
      assert.equal(d.category, "pet");
      assert.equal(d.artifact.id, 310);
      assert.equal(d.publish.statusLabel, "待审核");
      assert.equal(d.previewUrl, "http://gw.test:8080/api/agent/artifacts/310/preview.html");
      const up = stub.calls.find((c) => c.path === "/api/agent/artifacts");
      assert.equal(up.body.project_id, 154);
      assert.ok(!up.body.files.some((f) => f.path.startsWith(".craft-ai-game/")), "上传不应带 IDE/绑定元数据");

      // 上传被平台拒绝
      uploadStatus = 422;
      const rejected = await toolPublishProject({ target_dir: dir });
      assert.equal(rejected.isError, true);
      const rd = dataOf(rejected);
      assert.equal(rd.ok, false);
      assert.equal(rd.step, "upload");
      assert.equal(rd.status, 422);
      assert.match(rd.error, /产物预检未通过/);

      // 本地校验不通过：一步请求都不发
      const before = stub.calls.length;
      writeTree(dir, { "src/main.ts": 'import m from "moment";\nconsole.log(m);\n' });
      const invalid = await toolPublishProject({ target_dir: dir });
      assert.equal(invalid.isError, true);
      const vd = dataOf(invalid);
      assert.equal(vd.ok, false);
      assert.equal(vd.step, "validate");
      assert.equal(stub.calls.length, before);
    } finally {
      stub.restore();
    }
  } finally {
    restore();
    removeDir(home);
    removeDir(dir);
  }
});

test("toolGetStatus：未登录也能返回体检结果（ok=false，检查项不含 platform）", async () => {
  const home = makeTempDir("maker-mcp-home-");
  const dir = makeTempDir("maker-mcp-proj-");
  const restore = useIsolatedHome(home);
  try {
    const r = await toolGetStatus({ target_dir: dir, api_base: "http://gw.test:8080" });
    assert.ok(!r.isError, "get_status 本身成功返回体检结果，业务失败体现在 data.ok");
    const d = dataOf(r);
    assert.equal(d.ok, false);
    assert.deepEqual(d.checks.map((c) => c.name), ["auth", "api", "binding", "project", "devkit"]);
    assert.equal(d.checks.find((c) => c.name === "auth").ok, false);
    assert.equal(d.checks.find((c) => c.name === "binding").ok, false);
    assert.equal(d.targetDir, dir);
    assert.equal(d.projectId, null);
    assert.equal(d.devkit.installed, false);
  } finally {
    restore();
    removeDir(home);
    removeDir(dir);
  }
});
