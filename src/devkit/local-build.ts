// 本地编译预检：用与后端相同的 esbuild 版本与参数在内存里打一次包，
// 只验证「能不能编过 + 产物多大」，不产出可发布产物（真正的产物由平台构建并入库）。
import { build } from "esbuild";
import type { Plugin } from "esbuild";
import {
  EXTERNAL_PACKAGES,
  MAX_BUNDLE_BYTES,
  MAX_FILE_CHARS,
  MAX_FILES,
  MAX_TOTAL_CHARS,
} from "./constraints.js";
import type { ProjectFile } from "../types.js";

const LOADERS: Record<string, "text" | "css" | "json"> = { ".glsl": "text", ".vert": "text", ".frag": "text", ".css": "css", ".json": "json" };

export interface CompileResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  bundleBytes: number;
  buildMs: number;
}

export async function compileLocal(files: ProjectFile[], entry: string | null | undefined, opts: { timeoutMs?: number } = {}): Promise<CompileResult> {
  const started = Date.now();
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!entry) return { ok: false, errors: ["缺少打包入口，无法编译"], warnings, bundleBytes: 0, buildMs: 0 };

  const virtual = new Map(files.map((f) => [f.path, f.content]));
  // esbuild 会把「相对 cwd 的入口」规范成 ./src/main.ts 这种带 ./ 前缀的路径（当 cwd 正好是工程目录时），
  // 所以查虚拟文件表前必须先归一化，否则拿不到源码、打出 0 字节的空包。
  const normPath = (p: string): string => String(p).replace(/\\/g, "/").replace(/^\.\//, "");
  const lookup = (p: string): string | null => {
    const key = normPath(p);
    return virtual.has(key) ? key : null;
  };
  const plugin: Plugin = {
    name: "maker-virtual",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === "entry-point") return { path: normPath(args.path), namespace: "maker" };
        if (args.path === "three" || args.path.startsWith("three/")) {
          return { path: args.path, external: true };
        }
        if (!args.path.startsWith(".") && !args.path.startsWith("/")) {
          return { errors: [{ text: `Could not resolve "${args.path}"（只允许 three 作为外部包）` }] };
        }
        // 相对路径：相对当前文件所在目录解析，再回退到工程根
        const baseDir = args.importer.includes("/") ? args.importer.slice(0, args.importer.lastIndexOf("/")) : "";
        const stack = [args.path];
        const candidates: string[] = [];
        while (stack.length) {
          const p = stack.shift() as string;
          const joined = normalizePosix(baseDir && !p.startsWith("/") ? `${baseDir}/${p}` : p);
          candidates.push(joined);
          if (/\.(mjs|cjs|js|jsx|ts|tsx)$/.test(joined)) continue; // 已是完整文件名
          for (const cand of resolveCandidates(joined)) candidates.push(cand);
        }
        const hit = candidates.find((c) => lookup(c));
        if (hit) return { path: lookup(hit) as string, namespace: "maker" };
        return { errors: [{ text: `Could not resolve "${args.path}"（来自 ${args.importer}）：工程里找不到对应文件` }] };
      });
      b.onLoad({ filter: /.*/, namespace: "maker" }, (args) => {
        const key = lookup(args.path);
        // 拿不到源码时直接报错，绝不用空内容继续打包（否则会打出 0 字节的假成功包）
        if (!key) return { errors: [{ text: `内部错误：虚拟文件表里没有 ${args.path}` }] };
        return { contents: virtual.get(key), loader: loaderFor(key) };
      });
    },
  };

  try {
    const result = await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: "es2020",
      outdir: "out",
      logLevel: "silent",
      external: EXTERNAL_PACKAGES,
      loader: LOADERS,
      plugins: [plugin],
      // 全部文件都通过虚拟插件提供，工作目录只需是一个合法的绝对路径
      absWorkingDir: process.cwd(),
      logLimit: 30,
    });
    const out = (result.outputFiles || [])[0];
    const bundleBytes = out ? out.contents.byteLength : 0;
    if (bundleBytes > MAX_BUNDLE_BYTES) {
      errors.push(
        `编译产物 ${bundleBytes} 字节，超过上限 ${MAX_BUNDLE_BYTES} 字节（约 8MB）；请减少内联资源或拆分逻辑`,
      );
    }
    return { ok: errors.length === 0, errors, warnings, bundleBytes, buildMs: Date.now() - started };
  } catch (err: any) {
    const list: any[] = Array.isArray(err?.errors) ? err.errors : [];
    for (const item of list.slice(0, 8)) {
      const loc = item.location ? `${item.location.file}:${item.location.line}:${item.location.column}` : "";
      errors.push(`${loc ? loc + " — " : ""}${item.text}`);
    }
    if (!errors.length) errors.push(String(err?.message || err));
    return { ok: false, errors, warnings, bundleBytes: 0, buildMs: Date.now() - started };
  }
}

function normalizePosix(p: string): string {
  const parts: string[] = [];
  for (const seg of p.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

function resolveCandidates(p: string): string[] {
  const out: string[] = [];
  const exts = [".ts", ".tsx", ".js", ".jsx", ".mjs"];
  for (const e of exts) out.push(p + e);
  for (const e of exts) out.push(`${p}/index${e}`);
  return out;
}

function loaderFor(file: string): "ts" | "tsx" | "jsx" | "js" | "text" | "css" | "json" | "js" {
  const dot = file.lastIndexOf(".");
  const ext = dot >= 0 ? file.slice(dot).toLowerCase() : "";
  if (ext === ".ts") return "ts";
  if (ext === ".tsx") return "tsx";
  if (ext === ".jsx") return "jsx";
  if (ext === ".mjs" || ext === ".cjs") return "js";
  return LOADERS[ext] || "js";
}

/** 本地预检：约束 + 编译一次跑完，返回统一结构。 */
export function limitSummary(files: ProjectFile[]): {
  limits: { files: number; fileChars: number; totalChars: number; bundleBytes: number };
  actual: { files: number; fileChars: number; totalChars: number };
} {
  const total = files.reduce((n, f) => n + f.content.length, 0);
  const largest = files.reduce((m, f) => Math.max(m, f.content.length), 0);
  return {
    limits: { files: MAX_FILES, fileChars: MAX_FILE_CHARS, totalChars: MAX_TOTAL_CHARS, bundleBytes: MAX_BUNDLE_BYTES },
    actual: { files: files.length, fileChars: largest, totalChars: total },
  };
}
