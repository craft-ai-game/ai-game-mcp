// 业务动作层：用 fetch 桩模拟真实网关，覆盖发布五步的成功与每一处失败分支。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  login,
  logout,
  whoami,
  getStatus,
  listProjects,
  pullProject,
  resolveCategory,
  publishProject,
  validateProject,
  installDevkitTo,
  getDevkitInfo,
  fetchProjectSource,
  authedClient,
  AuthRequiredError,
  summarizeArtifact,
} from "../dist/core/service.js";
import { saveBinding, loadBinding } from "../dist/core/binding.js";
import { loadCredentials } from "../dist/config/credentials.js";
import { PlatformError } from "../dist/api/platform.js";
import { makeTempDir, removeDir, useIsolatedHome, writeTree, installFetchStub } from "./helpers.mjs";

const API = "http://gw.test:8080";
const pkgVersion = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const FUTURE = new Date(Date.now() + 30 * 86400_000).toISOString();
const PROJECT = { id: 154, name: "示例小游戏", status: "draft", engine: "three.js", genre: null, updated: "2026-01-01T00:00:00Z" };
const PUBLISHED = {
  id: 23,
  projectId: 154,
  status: "review",
  statusLabel: "待审核",
  category: "pet",
  islandKey: "pet",
  islandName: "模拟经营岛",
  artifactId: 268,
  sharePath: "/api/user/share/abc",
  reviewNote: null,
};
const ISLAND_PET = { id: 1, key: "pet", name: "模拟经营岛", category: "pet", enabled: true };

/** 建一个已登录 + 已装 dev kit + 已绑定项目的临时工程。 */
function setupProject({ bind = true } = {}) {
  const home = makeTempDir("maker-svc-home-");
  const dir = makeTempDir("maker-svc-proj-");
  const restoreHome = useIsolatedHome(home);
  fs.writeFileSync(
    path.join(home, "credentials.json"),
    JSON.stringify({ accessToken: "tok_test_1234567890", tokenType: "Bearer", expiresAt: FUTURE, baseUrl: API, user: { id: 101, username: "alice" } }),
    "utf8",
  );
  installDevkitTo(dir, { projectName: "示例小游戏" });
  if (bind) saveBinding(dir, { projectId: 154, projectName: "示例小游戏", apiBase: API });
  return { home, dir, cleanup: () => { restoreHome(); removeDir(home); removeDir(dir); } };
}

test("login：换设备令牌、落盘凭证、返回脱敏预览与 30 天有效期", async () => {
  const home = makeTempDir("maker-svc-home-");
  const restore = useIsolatedHome(home);
  const stub = installFetchStub({
    "POST /api/user/auth/cli/token": (req) => {
      assert.deepEqual(req.body, { username: "alice", password: "AlicePassw0rd!" });
      assert.equal(req.headers.Authorization, undefined, "登录请求不带旧令牌");
      return {
        status: 200,
        body: {
          accessToken: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIzMzkifQ.abcdefgHIJKLMN",
          tokenType: "Bearer",
          expiresIn: 2592000,
          user: { id: 101, username: "alice", nickname: "测试账号", role: "DEVELOPER" },
        },
      };
    },
  });
  try {
    const res = await login({ username: "alice", password: "AlicePassw0rd!", apiBase: API });
    assert.equal(res.ok, true);
    assert.equal(res.apiBase, API);
    assert.equal(res.expiresIn, 2592000);
    assert.equal(res.daysLeft, 30);
    assert.equal(res.file, path.join(home, "credentials.json"));
    assert.equal(res.user.role, "DEVELOPER");
    const fullToken = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIzMzkifQ.abcdefgHIJKLMN";
    assert.equal(res.tokenPreview, `${fullToken.slice(0, 8)}…${fullToken.slice(-6)}`);
    assert.ok(!JSON.stringify(res).includes("eyJzdWIiOiIzMzkifQ"), "返回值里不应含完整令牌载荷");
    const cred = loadCredentials();
    assert.equal(cred.accessToken, fullToken);
    assert.equal(cred.baseUrl, API);
    assert.equal(stub.calls.length, 1);
  } finally {
    stub.restore();
    restore();
    removeDir(home);
  }
});

test("logout 清掉本地凭证；authedClient 未登录抛 AuthRequiredError", () => {
  const home = makeTempDir("maker-svc-home-");
  const restore = useIsolatedHome(home);
  try {
    assert.throws(() => authedClient({ apiBase: API }), AuthRequiredError);
    const soft = authedClient({ apiBase: API, requireAuth: false });
    assert.equal(soft.cred, null);
    assert.equal(soft.client.token, "");
    fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({ accessToken: "tok" }), "utf8");
    assert.equal(authedClient({ apiBase: API }).client.token, "tok");
    const res = logout();
    assert.equal(res.ok, true);
    assert.equal(fs.existsSync(path.join(home, "credentials.json")), false);
  } finally {
    restore();
    removeDir(home);
  }
});

test("whoami：/api/user/me 返回 { user } 时取出 user，附令牌脱敏与剩余天数", async () => {
  const { cleanup } = setupProject();
  const stub = installFetchStub({
    "GET /api/user/me": (req) => {
      assert.equal(req.headers.Authorization, "Bearer tok_test_1234567890");
      return { status: 200, body: { user: { id: 101, username: "alice", role: "DEVELOPER" }, servedBy: "user" } };
    },
  });
  try {
    const res = await whoami({ apiBase: API });
    assert.equal(res.ok, true);
    assert.equal(res.user.username, "alice");
    assert.equal(res.apiBase, API);
    assert.equal(res.daysLeft, 30);
    assert.match(res.tokenPreview, /^tok_test…567890$/);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("PlatformError：非 2xx 取 message/detail/error，网络异常抛 NETWORK_ERROR", async () => {
  const { cleanup } = setupProject();
  const stub = installFetchStub({
    "GET /api/user/projects": { status: 403, body: { error: "ADMIN_NOT_ALLOWED", message: "管理员账号不能使用 CLI 设备令牌" } },
    "GET /api/user/me": { status: 401, body: { error: "UNAUTHORIZED" } },
    "GET /api/user/catalog/islands": { __networkError: "fetch failed" },
  });
  try {
    const { client } = authedClient({ apiBase: API });
    await assert.rejects(() => client.listProjects(), (err) => {
      assert.ok(err instanceof PlatformError);
      assert.equal(err.status, 403);
      assert.equal(err.code, "ADMIN_NOT_ALLOWED");
      assert.match(err.message, /管理员账号不能使用/);
      return true;
    });
    // 没有 message 字段时回落到 error 码；连 error 都没有才是 HTTP <status>
    await assert.rejects(() => client.me(), (err) => err.status === 401 && err.code === "UNAUTHORIZED" && err.message === "UNAUTHORIZED");
    await assert.rejects(() => client.listIslands(), (err) => err.code === "NETWORK_ERROR" && /无法连接平台网关/.test(err.message));
  } finally {
    stub.restore();
    cleanup();
  }
});

test("resolveCategory：显式指定原样返回；唯一可发布标签自动选；hub/停用不算；多个/没有报错", async () => {
  const clientOf = (islands) => ({ listIslands: async () => islands });
  // 显式传了就直接用，不请求岛屿列表
  assert.equal(await resolveCategory(null, "explicit"), "explicit");
  // 唯一的启用岛屿
  assert.equal(await resolveCategory(clientOf([ISLAND_PET]), undefined), "pet");
  // hub 与停用岛屿不参与自动选择
  assert.equal(
    await resolveCategory(
      clientOf([ISLAND_PET, { id: 2, key: "hub", category: "hub", enabled: true }, { id: 3, key: "off", category: "farm", enabled: false }]),
      undefined,
    ),
    "pet",
  );
  await assert.rejects(
    () => resolveCategory(clientOf([{ id: 1, key: "a", category: "pet", enabled: true }, { id: 2, key: "b", category: "farm", enabled: true }]), undefined),
    /存在多个可发布标签（pet, farm），请用 --category 显式指定/,
  );
  await assert.rejects(
    () => resolveCategory(clientOf([{ id: 2, key: "hub", category: "hub", enabled: true }]), undefined),
    /没有启用中的发布岛屿/,
  );
});

test("publishProject 成功：本地校验 → 上传编译 → 选标签 → 提交审核，返回预览地址", async () => {
  const { dir, cleanup } = setupProject();
  const stub = installFetchStub({
    "POST /api/agent/artifacts": (req) => {
      assert.equal(req.body.project_id, 154);
      assert.equal(req.body.title, "maker-cli");
      const paths = req.body.files.map((f) => f.path);
      assert.ok(paths.includes("src/main.ts"));
      assert.ok(!paths.some((p) => p.startsWith(".cursor/") || p.startsWith(".craft-ai-game/")), "IDE 配置与元信息不能上传");
      return { status: 201, body: { id: 268, project_id: 154, version: 2, status: "SUCCESS", file_count: req.body.files.length, source_chars: 7529, bundle_bytes: 4781, build_ms: 11, error: null, entry: "src/main.ts" } };
    },
    "GET /api/user/catalog/islands": { status: 200, body: [ISLAND_PET] },
    "POST /api/user/projects/154/publish": (req) => {
      assert.deepEqual(req.body, { artifactId: 268, category: "pet" });
      return { status: 200, body: PUBLISHED };
    },
  });
  try {
    const res = await publishProject({ targetDir: dir, apiBase: API });
    assert.equal(res.ok, true);
    assert.equal(res.step, "done");
    assert.equal(res.projectId, 154);
    assert.equal(res.category, "pet");
    assert.equal(res.artifact.id, 268);
    assert.equal(res.artifact.status, "SUCCESS");
    assert.equal(res.artifact.previewPath, "/api/agent/artifacts/268/preview.html");
    assert.equal(res.publish.id, 23);
    assert.equal(res.publish.statusLabel, "待审核");
    assert.equal(res.publish.islandName, "模拟经营岛");
    assert.equal(res.previewUrl, `${API}/api/agent/artifacts/268/preview.html`);
    assert.match(res.message, /产物 #268 构建成功并已提交发布（待审核，标签 pet）/);
    assert.deepEqual(stub.calls.map((c) => `${c.method} ${c.path}`), ["POST /api/agent/artifacts", "GET /api/user/catalog/islands", "POST /api/user/projects/154/publish"]);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("publishProject：本地校验不过 → step=validate，一次请求都不发", async () => {
  const { dir, cleanup } = setupProject();
  const stub = installFetchStub({});
  try {
    writeTree(dir, { "src/main.ts": 'import dayjs from "dayjs";\nconsole.log(dayjs);\n' });
    const res = await publishProject({ targetDir: dir, apiBase: API });
    assert.equal(res.ok, false);
    assert.equal(res.step, "validate");
    assert.ok(res.errors.some((e) => /外部包 "dayjs"/.test(e)));
    assert.equal(stub.calls.length, 0, "校验不过不应上传源码");
  } finally {
    stub.restore();
    cleanup();
  }
});

test("publishProject：上传被平台拒绝 → step=upload，保留状态码与错误码", async () => {
  const { dir, cleanup } = setupProject();
  const stub = installFetchStub({
    "POST /api/agent/artifacts": { status: 422, body: { detail: "产物预检未通过：缺少入口文件" } },
  });
  try {
    const res = await publishProject({ targetDir: dir, apiBase: API });
    assert.equal(res.ok, false);
    assert.equal(res.step, "upload");
    assert.equal(res.status, 422);
    assert.match(res.error, /产物预检未通过/);
    assert.equal(stub.calls.length, 1);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("publishProject：平台编译失败（201 但 status≠SUCCESS）→ step=build，不提交发布", async () => {
  const { dir, cleanup } = setupProject();
  const stub = installFetchStub({
    "POST /api/agent/artifacts": { status: 201, body: { id: 270, project_id: 154, version: 3, status: "FAILED", error: "esbuild: Unexpected token", file_count: 5, bundle_bytes: 0, build_ms: 300 } },
  });
  try {
    const res = await publishProject({ targetDir: dir, apiBase: API });
    assert.equal(res.ok, false);
    assert.equal(res.step, "build");
    assert.equal(res.artifact.id, 270);
    assert.equal(res.artifact.status, "FAILED");
    assert.equal(res.artifact.error, "esbuild: Unexpected token");
    assert.match(res.errorsText, /平台编译失败：esbuild: Unexpected token/);
    assert.equal(stub.calls.length, 1, "编译失败不应继续提交发布");
  } finally {
    stub.restore();
    cleanup();
  }
});

test("publishProject：无法确定发布标签 → step=category（不传 category 且多个岛屿）", async () => {
  const { dir, cleanup } = setupProject();
  const stub = installFetchStub({
    "POST /api/agent/artifacts": { status: 201, body: { id: 271, project_id: 154, version: 3, status: "SUCCESS", file_count: 5 } },
    "GET /api/user/catalog/islands": { status: 200, body: [{ id: 1, key: "pet", category: "pet", enabled: true }, { id: 2, key: "farm", category: "farm", enabled: true }] },
  });
  try {
    const res = await publishProject({ targetDir: dir, apiBase: API });
    assert.equal(res.ok, false);
    assert.equal(res.step, "category");
    assert.equal(res.artifact.id, 271);
    assert.match(res.error, /请用 --category 显式指定/);
    assert.equal(stub.calls.filter((c) => c.method === "POST" && c.path.includes("/publish")).length, 0);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("publishProject：显式 category 时不再查询岛屿列表", async () => {
  const { dir, cleanup } = setupProject();
  const stub = installFetchStub({
    "POST /api/agent/artifacts": { status: 201, body: { id: 272, project_id: 154, version: 3, status: "SUCCESS" } },
    "POST /api/user/projects/154/publish": (req) => {
      assert.equal(req.body.category, "pet");
      return { status: 200, body: { ...PUBLISHED, artifactId: 272 } };
    },
  });
  try {
    const res = await publishProject({ targetDir: dir, apiBase: API, category: "pet", title: "自定义标题" });
    assert.equal(res.ok, true);
    assert.equal(stub.calls.some((c) => c.path === "/api/user/catalog/islands"), false);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("publishProject：提交审核被拒（如 403）→ step=publish，保留 artifact 与标签", async () => {
  const { dir, cleanup } = setupProject();
  const stub = installFetchStub({
    "POST /api/agent/artifacts": { status: 201, body: { id: 273, project_id: 154, version: 4, status: "SUCCESS" } },
    "GET /api/user/catalog/islands": { status: 200, body: [ISLAND_PET] },
    "POST /api/user/projects/154/publish": { status: 403, body: { error: "FORBIDDEN", message: "项目不属于当前账号" } },
  });
  try {
    const res = await publishProject({ targetDir: dir, apiBase: API });
    assert.equal(res.ok, false);
    assert.equal(res.step, "publish");
    assert.equal(res.status, 403);
    assert.equal(res.category, "pet");
    assert.equal(res.artifact.id, 273);
    assert.match(res.error, /项目不属于当前账号/);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("publishProject：没有绑定也没有 --project-id 时报错；目录未绑定时成功后自动补绑定", async () => {
  const { dir, cleanup } = setupProject({ bind: false });
  const stub = installFetchStub({
    "POST /api/agent/artifacts": { status: 201, body: { id: 274, project_id: 154, version: 5, status: "SUCCESS" } },
    "GET /api/user/catalog/islands": { status: 200, body: [ISLAND_PET] },
    "POST /api/user/projects/154/publish": { status: 200, body: { ...PUBLISHED, artifactId: 274 } },
    "GET /api/user/projects": { status: 200, body: [PROJECT] },
  });
  try {
    await assert.rejects(() => publishProject({ targetDir: dir, apiBase: API }), /缺少项目 ID/);
    assert.equal(loadBinding(dir), null);

    const res = await publishProject({ targetDir: dir, apiBase: API, projectId: 154 });
    assert.equal(res.ok, true);
    const b = loadBinding(dir);
    assert.equal(b.projectId, 154);
    assert.equal(b.projectName, "示例小游戏");
    assert.equal(b.category, "pet");
    assert.ok(stub.calls.some((c) => c.path === "/api/user/projects"));
  } finally {
    stub.restore();
    cleanup();
  }
});

test("publishProject：未登录直接抛 AuthRequiredError", async () => {
  const dir = makeTempDir("maker-svc-proj-");
  const home = makeTempDir("maker-svc-home-");
  const restore = useIsolatedHome(home);
  try {
    await assert.rejects(() => publishProject({ targetDir: dir, apiBase: API, projectId: 154 }), AuthRequiredError);
  } finally {
    restore();
    removeDir(dir);
    removeDir(home);
  }
});

test("getStatus：全绿时 ok=true，六项检查齐全并带平台项目与发布状态", async () => {
  const { dir, cleanup } = setupProject();
  const stub = installFetchStub({
    "GET /api/user/me": { status: 200, body: { user: { id: 101, username: "alice", role: "DEVELOPER" } } },
    "GET /api/user/projects": { status: 200, body: [PROJECT] },
    "GET /api/user/me/published": { status: 200, body: [PUBLISHED] },
  });
  try {
    const res = await getStatus({ targetDir: dir, apiBase: API });
    assert.equal(res.ok, true);
    assert.equal(res.projectId, 154);
    assert.deepEqual(res.checks.map((c) => c.name), ["auth", "api", "binding", "project", "devkit", "platform"]);
    assert.ok(res.checks.every((c) => c.ok), JSON.stringify(res.checks));
    assert.match(res.checks[0].detail, /已登录 alice（DEVELOPER），令牌剩余 30 天/);
    assert.match(res.checks[2].detail, /已绑定项目 #154（示例小游戏）/);
    assert.match(res.checks[3].detail, /源码 5 个文件.*入口 src\/main\.ts/);
    // 版本号随手改，断言跟随 package.json，避免每次发版都要改测试
    assert.match(res.checks[4].detail, new RegExp(`dev kit ${pkgVersion.replace(/\./g, "\\.")}`));
    assert.match(res.checks[5].detail, /平台项目 #154 示例小游戏（状态 draft，发布状态 待审核）/);
    assert.equal(res.platform.project.id, 154);
    assert.equal(res.platform.publish.id, 23);
    assert.equal(res.devkit.installed, true);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("getStatus：未登录 / 未绑定 / 空目录 / 平台无此项目 时对应检查为 false", async () => {
  const dir = makeTempDir("maker-svc-proj-");
  const home = makeTempDir("maker-svc-home-");
  const restore = useIsolatedHome(home);
  const stub = installFetchStub({});
  try {
    const anon = await getStatus({ targetDir: dir, apiBase: API });
    assert.equal(anon.ok, false);
    assert.equal(anon.checks.find((c) => c.name === "auth").ok, false);
    assert.equal(anon.checks.find((c) => c.name === "api").ok, false);
    assert.equal(anon.checks.find((c) => c.name === "binding").ok, false);
    assert.equal(anon.checks.find((c) => c.name === "project").ok, true, "空目录不算错误");
    assert.equal(anon.checks.some((c) => c.name === "platform"), false, "未登录不做平台检查");
    assert.equal(stub.calls.length, 0);
  } finally {
    stub.restore();
    restore();
    removeDir(dir);
    removeDir(home);
  }

  const p = setupProject();
  const stub2 = installFetchStub({
    "GET /api/user/me": { status: 200, body: { user: { id: 101, username: "alice", role: "DEVELOPER" } } },
    "GET /api/user/projects": { status: 200, body: [PROJECT] },
    "GET /api/user/me/published": { status: 200, body: [PUBLISHED] },
  });
  try {
    const res = await getStatus({ targetDir: p.dir, apiBase: API, projectId: 999 });
    assert.equal(res.ok, false);
    const platform = res.checks.find((c) => c.name === "platform");
    assert.equal(platform.ok, false);
    assert.match(platform.detail, /平台上找不到项目 #999/);
  } finally {
    stub2.restore();
    p.cleanup();
  }
});

test("getStatus：工程里有非法文件时 project 检查给出具体错误", async () => {
  const { dir, cleanup } = setupProject();
  const stub = installFetchStub({
    "GET /api/user/me": { status: 200, body: { user: { id: 101, username: "alice", role: "DEVELOPER" } } },
    "GET /api/user/projects": { status: 200, body: [PROJECT] },
    "GET /api/user/me/published": { status: 200, body: [] },
  });
  try {
    writeTree(dir, { "src/main.ts": 'import x from "lodash";\nexport default x;\n' });
    const res = await getStatus({ targetDir: dir, apiBase: API });
    assert.equal(res.ok, false);
    const project = res.checks.find((c) => c.name === "project");
    assert.equal(project.ok, false);
    assert.match(project.detail, /外部包 "lodash"/);
    assert.match(res.checks.find((c) => c.name === "platform").detail, /未发布/);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("listProjects：合并发布状态（按 projectId 对齐）", async () => {
  const { cleanup } = setupProject();
  const stub = installFetchStub({
    "GET /api/user/projects": { status: 200, body: [PROJECT, { id: 155, name: "另一个", status: "draft", engine: "three.js" }] },
    "GET /api/user/me/published": { status: 200, body: [PUBLISHED] },
  });
  try {
    const list = await listProjects({ apiBase: API });
    assert.equal(list.length, 2);
    assert.equal(list[0].publishStatus, "review");
    assert.equal(list[0].publishStatusLabel, "待审核");
    assert.equal(list[0].category, "pet");
    assert.equal(list[0].islandKey, "pet");
    assert.equal(list[1].publishStatus, null);
    assert.equal(list[1].publishStatusLabel, null);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("listProjects：已发布列表接口失败时降级为未发布，不影响项目列表", async () => {
  const { cleanup } = setupProject();
  const stub = installFetchStub({
    "GET /api/user/projects": { status: 200, body: [PROJECT] },
    "GET /api/user/me/published": { status: 500, body: { message: "boom" } },
  });
  try {
    const list = await listProjects({ apiBase: API });
    assert.equal(list.length, 1);
    assert.equal(list[0].publishStatus, null);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("pullProject：拉回最近产物源码并写绑定；无产物时保持空目录仅写绑定", async () => {
  const { dir, cleanup } = setupProject({ bind: false });
  const stub = installFetchStub({
    "GET /api/user/projects": { status: 200, body: [PROJECT] },
    "GET /api/agent/artifacts/latest": (req) => {
      assert.equal(req.query.project_id, "154");
      assert.equal(req.headers.Authorization, "Bearer tok_test_1234567890");
      return { status: 200, body: { id: 268, project_id: 154, version: 2, status: "SUCCESS", file_count: 2, source_chars: 20, bundle_bytes: 100, build_ms: 5, files: [{ path: "src/main.ts", content: "// main\n" }, { path: "README.md", content: "# hi\n" }] } };
    },
  });
  try {
    const res = await pullProject({ projectId: 154, targetDir: dir, apiBase: API });
    assert.equal(res.ok, true);
    assert.equal(res.projectId, 154);
    assert.equal(res.projectName, "示例小游戏");
    assert.equal(res.artifact.id, 268);
    assert.equal(res.written.length, 2);
    assert.equal(fs.readFileSync(path.join(dir, "src/main.ts"), "utf8"), "// main\n");
    assert.equal(loadBinding(dir).projectId, 154);
    assert.match(res.message, /已拉取项目 #154 的最近产物（2 个文件）/);
  } finally {
    stub.restore();
    cleanup();

    const empty = makeTempDir("maker-svc-empty-");
    const home = makeTempDir("maker-svc-home2-");
    const restore = useIsolatedHome(home);
    fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({ accessToken: "tok", baseUrl: API }), "utf8");
    const stub2 = installFetchStub({
      "GET /api/user/projects": { status: 200, body: [PROJECT] },
      "GET /api/agent/artifacts/latest": { status: 404, body: { detail: "该项目还没有任何产物" } },
    });
    try {
      const r2 = await pullProject({ projectId: 154, targetDir: empty, apiBase: API });
      assert.equal(r2.ok, true);
      assert.equal(r2.artifact, null);
      assert.deepEqual(r2.written, []);
      assert.match(r2.message, /还没有产物/);
      assert.equal(fs.readdirSync(empty).filter((n) => n === "src").length, 0);
      assert.equal(loadBinding(empty).projectId, 154);
    } finally {
      stub2.restore();
      restore();
      removeDir(empty);
      removeDir(home);
    }
  }
});

test("pullProject：项目不存在 / 缺 project_id 报明确错误", async () => {
  const { dir, cleanup } = setupProject({ bind: false });
  const stub = installFetchStub({ "GET /api/user/projects": { status: 200, body: [PROJECT] } });
  try {
    await assert.rejects(() => pullProject({ projectId: 999, targetDir: dir, apiBase: API }), /平台上找不到项目 #999/);
    await assert.rejects(() => pullProject({ projectId: undefined, targetDir: dir, apiBase: API }), /缺少项目 ID/);
  } finally {
    stub.restore();
    cleanup();
  }
});

test("fetchProjectSource：非 404 错误继续抛出", async () => {
  const stub = installFetchStub({ "GET /api/agent/artifacts/latest": { status: 500, body: { message: "db down" } } });
  try {
    const client = { latestArtifact: async () => { throw new PlatformError("db down", { status: 500, path: "/api/agent/artifacts/latest" }); } };
    await assert.rejects(() => fetchProjectSource(client, 1), /db down/);
  } finally {
    stub.restore();
  }
});

test("summarizeArtifact 兼容 snake_case / camelCase 与缺失字段", () => {
  assert.equal(summarizeArtifact(null), null);
  const camel = summarizeArtifact({ id: 7, projectId: 154, status: "SUCCESS", files: [{}, {}, {}], entry: "src/main.ts" });
  assert.equal(camel.project_id, 154);
  assert.equal(camel.file_count, 3);
  assert.equal(camel.previewPath, "/api/agent/artifacts/7/preview.html");
  assert.equal(camel.bundle_bytes, null);
});

test("validateProject：--no-compile 时不跑 esbuild；entry 覆盖生效", async () => {
  const { dir, cleanup } = setupProject();
  try {
    const res = await validateProject({ targetDir: dir, compile: false });
    assert.equal(res.ok, true);
    assert.equal(res.build, null);
    assert.equal(res.entry, "src/main.ts");
    assert.equal(res.files, 5);
    assert.ok(res.ignored.includes(".gitignore"));
    assert.equal(res.limits.files, 60);

    const bad = await validateProject({ targetDir: dir, entry: "src/nope.ts", compile: false });
    assert.equal(bad.ok, false);
    assert.match(bad.errorsText, /声明的入口 src\/nope\.ts 不在文件树里/);
  } finally {
    cleanup();
  }
});

test("getDevkitInfo：未安装目录 / 已安装目录的版本识别；installDevkitTo 返回新建与跳过清单", () => {
  const dir = makeTempDir("maker-svc-kit-");
  try {
    const before = getDevkitInfo({ targetDir: dir });
    assert.equal(before.installed, false);
    assert.equal(before.installedVersion, null);
    assert.ok(before.constraints.maxFiles === 60);
    assert.ok(before.template.length >= 5);
    assert.ok(before.template.some((f) => f.path === "src/main.ts"));
    assert.equal(fs.existsSync(path.join(dir, "src")), false, "只读查询不能落盘");

    const first = installDevkitTo(dir, { projectName: "x" });
    assert.equal(first.ok, true);
    assert.ok(first.installed.length >= 5);
    assert.deepEqual(first.skipped, []);
    const after = getDevkitInfo({ targetDir: dir });
    assert.equal(after.installed, true);
    assert.equal(after.installedVersion, first.devkitVersion);

    const second = installDevkitTo(dir);
    assert.deepEqual(second.installed, []);
    assert.equal(second.skipped.length, first.installed.length);
  } finally {
    removeDir(dir);
  }
});
