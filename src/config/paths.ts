// 本机路径约定：凭证 / 配置只落在用户主目录的 ~/.craft-ai-game，不进项目文件、不入库。
import os from "node:os";
import path from "node:path";

export const APP_DIR_NAME = ".craft-ai-game";
export const DEFAULT_API_BASE = "http://127.0.0.1:8080";

/** 用户级配置目录（可用 CRAFT_AI_GAME_HOME 覆盖，单测用临时目录隔离）。 */
export function homeDir(): string {
  const override = process.env.CRAFT_AI_GAME_HOME;
  if (override && override.trim()) return path.resolve(override.trim());
  return path.join(os.homedir(), APP_DIR_NAME);
}

export function credentialsPath(): string {
  return path.join(homeDir(), "credentials.json");
}

/** 项目目录内的绑定文件（只存项目 ID 等非敏感信息，不含令牌）。 */
export function bindingPath(targetDir: string): string {
  return path.join(targetDir, APP_DIR_NAME, "project.json");
}

/** 解析平台网关地址：--api-base > CRAFT_AI_GAME_API_BASE > 已存凭证里的 baseUrl > 默认本机网关。 */
export function resolveApiBase({ flag, stored }: { flag?: string; stored?: string | null } = {}): string {
  const pick = flag || process.env.CRAFT_AI_GAME_API_BASE || stored || DEFAULT_API_BASE;
  return String(pick).replace(/\/+$/, "");
}

/** 本地忽略目录：与后端打包无关的工程杂项目录（含各 IDE 的 MCP 配置文件目录），既不校验也不上传。 */
export const IGNORED_DIRS: Set<string> = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".craft-ai-game",
  ".idea",
  ".vscode",
  ".cursor",
  ".trae",
  ".codex",
  ".turbo",
  ".next",
]);
