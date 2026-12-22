// 本地校验：与后端 compiler.validate_files / _pick_entry 同一套规则与措辞，
// 让开发者在 `maker validate` 就能看到后端会报的错，而不是等上传后被 422 退回。
import {
  ALLOWED_SUFFIXES,
  BAD_PATH_PATTERN,
  ENTRY_CANDIDATES,
  MAX_FILES,
  MAX_FILE_CHARS,
  MAX_TOTAL_CHARS,
  kb,
  suffixOf,
} from "./constraints.js";
import type { ProjectFile } from "../types.js";

export interface ValidateStats {
  files: number;
  totalChars: number;
  bySuffix: Record<string, number>;
}

export interface ValidateResult {
  ok: boolean;
  errors: string[];
  errorsText: string;
  normalized: ProjectFile[];
  entry: string | null;
  stats: ValidateStats;
}

export function validateFiles(input: unknown, opts: { entry?: string } = {}): ValidateResult {
  const errors: string[] = [];
  const normalized: ProjectFile[] = [];
  const stats: ValidateStats = { files: 0, totalChars: 0, bySuffix: {} };

  if (!Array.isArray(input) || input.length === 0) {
    return finish(["产物文件树为空"], normalized, null, stats);
  }
  if (input.length > MAX_FILES) {
    errors.push(`文件数 ${input.length} 个，超过上限 ${MAX_FILES} 个（必须合并或删除多余文件）`);
  }

  const seen = new Set<string>();
  let total = 0;

  input.forEach((raw: any, index: number) => {
    if (!raw || typeof raw !== "object") {
      errors.push(`files[${index}] 不是对象，应为 {"path": ..., "content": ...}`);
      return;
    }
    let path = raw.path;
    const content = raw.content;
    if (typeof path !== "string" || !path.trim()) {
      errors.push(`files[${index}] 缺少 path`);
      return;
    }
    if (typeof content !== "string") {
      errors.push(`文件 ${path} 的 content 不是字符串`);
      return;
    }
    path = path.trim().replace(/\\/g, "/");
    if (BAD_PATH_PATTERN.test(path)) {
      errors.push(`文件路径非法：${path}（不允许以 / 开头、不允许含 .. 、不允许含空字符）`);
      return;
    }
    while (path.startsWith("./")) path = path.slice(2);
    if (!path) {
      errors.push(`files[${index}] 路径去掉 ./ 后为空`);
      return;
    }
    const suffix = suffixOf(path);
    if (!ALLOWED_SUFFIXES.has(suffix)) {
      errors.push(
        `文件 ${path} 的后缀 ${suffix || "(无)"} 不被允许，只接受：${[...ALLOWED_SUFFIXES].sort().join(", ")}`,
      );
      return;
    }
    if (content.length > MAX_FILE_CHARS) {
      errors.push(
        `文件 ${path} 有 ${content.length} 字符，超过单文件上限 ${MAX_FILE_CHARS} 字符（约 ${kb(MAX_FILE_CHARS)}KB），实际超出 ${content.length - MAX_FILE_CHARS} 字符`,
      );
      return;
    }
    if (seen.has(path)) {
      errors.push(`文件路径重复：${path}（同一路径只能出现一次）`);
      return;
    }
    seen.add(path);
    total += content.length;
    if (total > MAX_TOTAL_CHARS) {
      errors.push(
        `源码总量已达 ${total} 字符，超过上限 ${MAX_TOTAL_CHARS} 字符（约 ${kb(MAX_TOTAL_CHARS)}KB），超出 ${total - MAX_TOTAL_CHARS} 字符`,
      );
      return;
    }
    normalized.push({ path, content });
    stats.bySuffix[suffix] = (stats.bySuffix[suffix] || 0) + 1;
  });

  let entry: string | null = null;
  if (errors.length === 0) {
    entry = pickEntry(normalized, opts.entry, errors);
  }

  stats.files = normalized.length;
  stats.totalChars = total;
  return finish(errors, normalized, entry, stats);
}

function finish(errors: string[], normalized: ProjectFile[], entry: string | null, stats: ValidateStats): ValidateResult {
  const head = errors.slice(0, 8);
  const more = errors.length - head.length;
  let errorsText = "";
  if (errors.length) {
    errorsText = `产物文件树不合规，共 ${errors.length} 处问题：\n${head.map((line, i) => `  ${i + 1}. ${line}`).join("\n")}`;
    if (more > 0) errorsText += `\n  …还有 ${more} 处同类问题未列出`;
  }
  return { ok: errors.length === 0, errors, errorsText, normalized, entry, stats };
}

/** 与后端 _pick_entry 同序：显式 entry → 候选表 → 正则兜底 → 报错。 */
export function pickEntry(files: ProjectFile[], declared: string | null | undefined, errors: string[]): string | null {
  const paths = files.map((f) => f.path);
  const set = new Set(paths);

  if (declared) {
    const d = String(declared).trim().replace(/\\/g, "/");
    if (!set.has(d)) {
      errors.push(`声明的入口 ${d} 不在文件树里。文件树实际包含：${paths.slice(0, 10).join(", ")}`);
      return null;
    }
    return d;
  }
  for (const candidate of ENTRY_CANDIDATES) {
    if (set.has(candidate)) return candidate;
  }
  for (const pattern of [/^src\/(main|index)\.(ts|tsx|js|jsx)$/, /(main|index)\.(ts|tsx|js|jsx)$/]) {
    const hit = files.find((f) => pattern.test(f.path));
    if (hit) return hit.path;
  }
  errors.push(
    `找不到打包入口：请提供 src/main.ts，或在请求里指定 entry。当前文件：${paths.slice(0, 8).join(", ")}`,
  );
  return null;
}

/** 只检查 import 是否只依赖 three（其余裸依赖会让后端 esbuild 报 Could not resolve）。 */
export function checkImports(files: ProjectFile[]): string[] {
  const problems: string[] = [];
  const specRe = /(?:^|\n)\s*import\s[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g;
  for (const f of files) {
    if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(f.path)) continue;
    let m: RegExpExecArray | null;
    specRe.lastIndex = 0;
    while ((m = specRe.exec(f.content))) {
      const spec = m[1] || m[2];
      if (spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("/")) continue;
      if (spec === "three" || spec.startsWith("three/")) continue;
      problems.push(`文件 ${f.path} 引入了外部包 "${spec}"：浏览器产物只外置 three，其它依赖会被打进产物或解析失败`);
    }
  }
  return problems;
}
