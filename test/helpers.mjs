// 测试公共工具：临时目录隔离、凭证目录隔离、可编程 fetch 桩。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** 新建一个独立的临时目录（每个用例用完自己删）。 */
export function makeTempDir(prefix = "maker-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function removeDir(dir) {
  if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

/** 把凭证目录指到临时目录，避免读写开发者真实的 ~/.craft-ai-game。 */
export function useIsolatedHome(dir) {
  const prev = process.env.CRAFT_AI_GAME_HOME;
  process.env.CRAFT_AI_GAME_HOME = dir;
  return () => {
    if (prev === undefined) delete process.env.CRAFT_AI_GAME_HOME;
    else process.env.CRAFT_AI_GAME_HOME = prev;
  };
}

/** 在目录里按 { 相对路径: 内容 } 写文件。 */
export function writeTree(root, tree) {
  for (const [rel, content] of Object.entries(tree)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
}

/**
 * 极简 fetch 桩：按 `METHOD /path` 匹配预设响应，记录所有请求。
 * 每条路由可以是 { status, body } 或 (req) => ({ status, body })。
 */
export function installFetchStub(routes) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? new URL(input) : input;
    const method = (init.method || "GET").toUpperCase();
    const key = `${method} ${url.pathname}`;
    const record = {
      method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      headers: init.headers || {},
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(record);
    const handler = routes[key];
    if (!handler) {
      return makeResponse(404, { error: "NOT_FOUND", message: `桩里没有配置 ${key}` });
    }
    const out = typeof handler === "function" ? handler(record) : handler;
    if (out && out.__networkError) throw new Error(out.__networkError);
    return makeResponse(out.status ?? 200, out.body ?? null);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

function makeResponse(status, body) {
  const text = body === null || body === undefined ? "" : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return text;
    },
  };
}
