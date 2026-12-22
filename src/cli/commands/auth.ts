// 认证相关命令：login / logout / whoami
import { login, logout, whoami } from "../../core/service.js";
import { loadCredentials } from "../../config/credentials.js";
import { resolveApiBase } from "../../config/paths.js";
import { ask, askPassword, isInteractive } from "../prompt.js";
import { emit, color, printLine, statusBadge } from "../output.js";
import type { CliOptions } from "../../types.js";

export async function cmdLogin(opts: CliOptions): Promise<number> {
  const json = !!opts.json;
  let username = opts.username;
  let password = opts.password;

  if (!username && isInteractive() && !json) {
    username = await ask("平台账号（用户名）：");
  }
  if (!password && isInteractive() && !json) {
    password = await askPassword("密码：");
  }
  if (!username || !password) {
    throw new Error("缺少账号或密码：请用 maker login --username <用户名> --password <密码>（或交互式运行 maker login）");
  }

  const res = await login({ username, password, apiBase: opts.apiBase });
  emit(res, {
    json,
    lines: [
      `${statusBadge(true)} 已登录 ${color.bold(res.user.username)}（${res.user.role || "USER"}，ID ${res.user.id}）`,
      `  设备令牌有效期 ${res.daysLeft} 天（至 ${res.expiresAt.slice(0, 10)}），已保存到 ${color.dim(res.file)}`,
      color.dim(`  平台网关：${res.apiBase}`),
    ],
  });
  return 0;
}

export async function cmdLogout(opts: CliOptions): Promise<number> {
  const res = logout();
  return emitAndReturn(res, opts, [`${statusBadge(true)} ${res.message}（${res.file}）`]);
}

export async function cmdWhoami(opts: CliOptions): Promise<number> {
  const res = await whoami({ apiBase: opts.apiBase });
  emit(res, {
    json: !!opts.json,
    lines: [
      `${color.bold(res.user.username)}（${res.user.role || "USER"}，ID ${res.user.id}）`,
      `  平台网关：${res.apiBase}`,
      `  设备令牌：${res.tokenPreview}，剩余 ${res.daysLeft ?? 0} 天（至 ${(res.expiresAt || "").slice(0, 10)}）`,
      color.dim(`  凭证文件：${res.credentialsFile}`),
    ],
  });
  return 0;
}

function emitAndReturn<T>(res: T, opts: CliOptions, lines: Array<string | ((result: T) => string)>): number {
  emit(res, { json: !!opts.json, lines });
  return 0;
}

/** 非交互时若未登录，由调用方决定是否报错；这里只读本地状态。 */
export function peekLogin(apiBase?: string) {
  const cred = loadCredentials();
  if (!cred) return null;
  return { cred, apiBase: resolveApiBase({ flag: apiBase, stored: cred.baseUrl }) };
}

export function hintLogin(): void {
  printLine(color.warn("提示") + "：还没有登录。请先运行 " + color.bold("maker login") + "，或直接运行 " + color.bold("maker init") + " 一步完成初始化。");
}
