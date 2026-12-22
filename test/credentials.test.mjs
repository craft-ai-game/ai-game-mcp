// 凭证存取：隔离目录往返、0600 权限、过期/剩余天数、令牌脱敏。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  loadCredentials,
  saveCredentials,
  clearCredentials,
  daysLeft,
  maskToken,
  resolveCredentialBase,
  credentialsDirLabel,
} from "../dist/config/credentials.js";
import { credentialsPath, homeDir } from "../dist/config/paths.js";
import { makeTempDir, removeDir, useIsolatedHome } from "./helpers.mjs";

test("saveCredentials 写到隔离目录，loadCredentials 原样读回", () => {
  const home = makeTempDir("maker-home-");
  const restore = useIsolatedHome(home);
  try {
    assert.equal(loadCredentials(), null);
    const file = saveCredentials({
      accessToken: "tok_abc123",
      tokenType: "Bearer",
      expiresAt: new Date(Date.now() + 30 * 86400_000).toISOString(),
      baseUrl: "http://127.0.0.1:8080",
      user: { id: 101, username: "alice", role: "DEVELOPER" },
    });
    assert.equal(file, path.join(home, "credentials.json"));
    assert.equal(credentialsPath(), file);
    assert.equal(homeDir(), home);

    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.ok(raw.savedAt, "落盘时应带 savedAt");

    const cred = loadCredentials();
    assert.equal(cred.accessToken, "tok_abc123");
    assert.equal(cred.baseUrl, "http://127.0.0.1:8080");
    assert.equal(cred.user.username, "alice");

    if (process.platform !== "win32") {
      const mode = fs.statSync(file).mode & 0o777;
      assert.equal(mode, 0o600, "凭证文件应为 0600");
      const dirMode = fs.statSync(home).mode & 0o777;
      assert.equal(dirMode, 0o700, "凭证目录应为 0700");
    }
  } finally {
    restore();
    removeDir(home);
  }
});

test("损坏的凭证文件 / 缺 accessToken 视为未登录", () => {
  const home = makeTempDir("maker-home-");
  const restore = useIsolatedHome(home);
  try {
    saveCredentials({ notAToken: true });
    assert.equal(loadCredentials(), null);

    fs.writeFileSync(path.join(home, "credentials.json"), "{ not json", "utf8");
    assert.equal(loadCredentials(), null);

    fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({ accessToken: "" }), "utf8");
    assert.equal(loadCredentials(), null);
  } finally {
    restore();
    removeDir(home);
  }
});

test("clearCredentials 删除文件且可重复调用", () => {
  const home = makeTempDir("maker-home-");
  const restore = useIsolatedHome(home);
  try {
    saveCredentials({ accessToken: "tok" });
    assert.ok(fs.existsSync(credentialsPath()));
    clearCredentials();
    assert.equal(fs.existsSync(credentialsPath()), false);
    assert.equal(loadCredentials(), null);
    assert.doesNotThrow(() => clearCredentials());
  } finally {
    restore();
    removeDir(home);
  }
});

test("daysLeft：刚签发的 30 天令牌显示 30 天（容差 1 分钟）", () => {
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  assert.equal(daysLeft({ expiresAt: iso(now + 30 * 86400_000) }), 30);
  // 签发耗时 2 秒：仍然显示 30 天，而不是被向下取整成 29
  assert.equal(daysLeft({ expiresAt: iso(now + 30 * 86400_000 - 2000) }), 30);
  assert.equal(daysLeft({ expiresAt: iso(now + 29.5 * 86400_000) }), 29);
  assert.equal(daysLeft({ expiresAt: iso(now + 86400_000) }), 1);
  // 已过期 / 无 expiresAt / 非法时间
  assert.equal(daysLeft({ expiresAt: iso(now - 1000) }), null);
  assert.equal(daysLeft({}), null);
  assert.equal(daysLeft(null), null);
  assert.equal(daysLeft({ expiresAt: "not-a-date" }), null);
});

test("maskToken 只露出前 8 后 6，短令牌整体打码", () => {
  const jwtLike = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIzMzkifQ.abcdefgHIJKLMN";
  const masked = maskToken(jwtLike);
  assert.equal(masked, `${jwtLike.slice(0, 8)}…${jwtLike.slice(-6)}`);
  assert.ok(!masked.includes("eyJzdWIiOiIzMzkifQ"), "中间载荷不能出现在脱敏结果里");
  assert.equal(maskToken("tiny"), "***");
  assert.equal(maskToken(""), "");
  assert.equal(maskToken(undefined), "");
});

test("resolveCredentialBase：显式 flag > 环境变量 > 凭证记录", () => {
  const prev = process.env.CRAFT_AI_GAME_API_BASE;
  try {
    delete process.env.CRAFT_AI_GAME_API_BASE;
    const cred = { baseUrl: "http://stored:8080/" };
    assert.equal(resolveCredentialBase(cred, undefined), "http://stored:8080");
    assert.equal(resolveCredentialBase(cred, "http://flag:9000/"), "http://flag:9000");
    process.env.CRAFT_AI_GAME_API_BASE = "http://env:7000/";
    assert.equal(resolveCredentialBase(cred, undefined), "http://env:7000");
    assert.equal(resolveCredentialBase(cred, "http://flag:9000"), "http://flag:9000");
    assert.equal(resolveCredentialBase(null, undefined), "http://env:7000");
  } finally {
    if (prev === undefined) delete process.env.CRAFT_AI_GAME_API_BASE;
    else process.env.CRAFT_AI_GAME_API_BASE = prev;
  }
});

test("credentialsDirLabel 返回凭证所在目录", () => {
  const home = makeTempDir("maker-home-");
  const restore = useIsolatedHome(home);
  try {
    assert.equal(credentialsDirLabel(), home);
  } finally {
    restore();
    removeDir(home);
  }
});
