// 本地工程目录 → 产物文件树：按后端白名单扫描源码，跳过工程杂项，并保留被忽略文件清单方便排查。
import fs from "node:fs";
import path from "node:path";
import { ALLOWED_SUFFIXES, suffixOf } from "./constraints.js";
import { IGNORED_DIRS } from "../config/paths.js";
import type { ProjectFile } from "../types.js";

const IGNORED_FILES: Set<string> = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  ".DS_Store",
  "Thumbs.db",
]);

export interface ReadProjectResult {
  files: ProjectFile[];
  ignored: string[];
  skippedLarge: string[];
}

export function readProjectFiles(dir: string): ReadProjectResult {
  const root = path.resolve(dir);
  const files: ProjectFile[] = [];
  const ignored: string[] = [];
  const skippedLarge: string[] = [];

  if (!fs.existsSync(root)) throw new Error(`目录不存在：${root}`);
  if (!fs.statSync(root).isDirectory()) throw new Error(`不是目录：${root}`);

  const walk = (absDir: string, relDir: string): void => {
    const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      const abs = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        walk(abs, rel);
        continue;
      }
      if (!entry.isFile()) continue;
      if (IGNORED_FILES.has(entry.name) || entry.name.startsWith(".")) {
        ignored.push(rel);
        continue;
      }
      const suffix = suffixOf(entry.name);
      if (!ALLOWED_SUFFIXES.has(suffix)) {
        ignored.push(rel);
        continue;
      }
      const stat = fs.statSync(abs);
      if (stat.size > 2 * 1024 * 1024) {
        skippedLarge.push(rel);
        continue;
      }
      files.push({ path: rel, content: fs.readFileSync(abs, "utf8") });
    }
  };

  walk(root, "");
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, ignored, skippedLarge };
}

/** 把产物文件树写回本地目录（pull_project 用），并拒绝任何越界路径。 */
export function writeProjectFiles(dir: string, files: ProjectFile[], { clean = false }: { clean?: boolean } = {}): { written: string[]; root: string; clean: boolean } {
  const root = path.resolve(dir);
  fs.mkdirSync(root, { recursive: true });
  const written: string[] = [];
  for (const f of files) {
    const rel = String(f.path).replace(/\\/g, "/").replace(/^\.\//, "");
    if (rel.startsWith("/") || rel.includes("..") || rel.includes("\0")) {
      throw new Error(`拒绝写入越界路径：${f.path}`);
    }
    const abs = path.join(root, rel);
    if (!path.resolve(abs).startsWith(root + path.sep) && path.resolve(abs) !== root) {
      throw new Error(`拒绝写入越界路径：${f.path}`);
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.content, "utf8");
    written.push(rel);
  }
  return { written, root, clean };
}

/** 统计目录大小与文件数，用于 doctor / init 的输出。 */
export function dirSummary(dir: string): { fileCount: number; totalChars: number; ignoredCount: number } {
  const { files, ignored } = readProjectFiles(dir);
  const totalChars = files.reduce((n, f) => n + f.content.length, 0);
  return { fileCount: files.length, totalChars, ignoredCount: ignored.length };
}
