// 设备令牌的本地存取：~/.craft-ai-game/credentials.json（目录 0700 / 文件 0600）。
// 安全约定：凭证只存在开发者本机受信目录，不上传平台、不写进项目文件、不写进 MCP 配置。
import fs from "node:fs";
import path from "node:path";
import { credentialsPath, homeDir } from "./paths.js";

export interface Credentials {
  accessToken: string;
  tokenType?: string;
  expiresIn?: number;
  expiresAt?: string;
  baseUrl?: string;
  user?: { id: number; username: string; role?: string; [key: string]: any };
  savedAt?: string;
  [key: string]: any;
}

export function loadCredentials(): Credentials | null {
  const file = credentialsPath();
  if (!fs.existsSync(file)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!raw || typeof raw.accessToken !== "string" || !raw.accessToken) return null;
    return raw;
  } catch {
    return null;
  }
}

export function saveCredentials(data: Record<string, any>): string {
  const dir = homeDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = credentialsPath();
  const payload = JSON.stringify({ ...data, savedAt: new Date().toISOString() }, null, 2) + "\n";
  fs.writeFileSync(file, payload, { encoding: "utf8", mode: 0o600 });
  // Windows 上 mode 位不生效，仍尝试收紧；失败不影响功能
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* ignore */
  }
  return file;
}

export function clearCredentials(): string {
  const file = credentialsPath();
  if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  return file;
}

/** 设备令牌剩余有效天数（向下取整）；无效 / 已过期返回 null。 */
export function daysLeft(cred?: { expiresAt?: string | null } | null): number | null {
  if (!cred || !cred.expiresAt) return null;
  const ms = Date.parse(cred.expiresAt) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  // 容差 1 分钟：刚签发的 30 天令牌不会因为几毫秒误差显示成 29 天
  return Math.max(0, Math.floor(ms / 86_400_000 + 1 / 1440));
}

/**
 * 让令牌「对齐」到某个网关地址：凭证里记录了签发时的 baseUrl，
 * 若用户显式换了 --api-base / 环境变量，则以当前地址为准（令牌本身是同一套 JWT_SECRET 即可用）。
 */
export function resolveCredentialBase(cred: Credentials | null | undefined, flag?: string): string {
  return (flag || process.env.CRAFT_AI_GAME_API_BASE || cred?.baseUrl || "").replace(/\/+$/, "");
}

export function maskToken(token?: string | null): string {
  if (!token) return "";
  if (token.length <= 16) return "***";
  return `${token.slice(0, 8)}…${token.slice(-6)}`;
}

export function credentialsDirLabel(): string {
  return path.dirname(credentialsPath());
}
