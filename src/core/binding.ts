// 工程目录与平台项目的绑定：<targetDir>/.craft-ai-game/project.json。
// 只存 projectId / apiBase / 绑定时间等非敏感信息；令牌永远只在 ~/.craft-ai-game/credentials.json。
import fs from "node:fs";
import path from "node:path";
import { bindingPath } from "../config/paths.js";

export interface Binding {
  projectId: number;
  projectName: string | null;
  apiBase: string | null;
  category: string | null;
  boundAt: string;
  [key: string]: any;
}

export interface BindingInput {
  projectId: number;
  projectName?: string | null;
  apiBase?: string | null;
  category?: string | null;
}

export function loadBinding(targetDir: string): Binding | null {
  const file = bindingPath(targetDir);
  if (!fs.existsSync(file)) return null;
  try {
    const doc = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!doc || typeof doc.projectId !== "number") return null;
    return doc;
  } catch {
    return null;
  }
}

export function saveBinding(targetDir: string, data: BindingInput): { file: string; doc: Binding } {
  const file = bindingPath(targetDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const doc: Binding = {
    projectId: data.projectId,
    projectName: data.projectName ?? null,
    apiBase: data.apiBase ?? null,
    category: data.category ?? null,
    boundAt: new Date().toISOString(),
  };
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + "\n", "utf8");
  return { file, doc };
}

export function clearBinding(targetDir: string): string {
  const file = bindingPath(targetDir);
  if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  return file;
}

/**
 * 解析当前工程应该操作哪个项目：
 * 显式 --project-id > .craft-ai-game/project.json > null。
 */
export function resolveProjectId(targetDir: string, flagValue?: string | number | null): number | null {
  if (flagValue !== undefined && flagValue !== null && String(flagValue).trim() !== "") {
    const n = Number(flagValue);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`--project-id 不是合法项目 ID：${flagValue}`);
    return n;
  }
  const bound = loadBinding(targetDir);
  return bound ? bound.projectId : null;
}
