// 产物约束的唯一本地副本：与平台编译器规则逐条对齐。
// 后端 precheck 是最终裁决方；本地校验只是「提前把同样的错误说出来」，不改规则。
export interface ConstraintManifest {
  source: string;
  maxFiles: number;
  maxFileChars: number;
  maxTotalChars: number;
  maxBundleBytes: number;
  allowedSuffixes: string[];
  entryCandidates: string[];
  entryFallbackPatterns: string[];
  externalPackages: string[];
  importMap: { imports: Record<string, string> };
  host: { canvasId: string; note: string };
  esbuild: { format: string; platform: string; target: string; loaders: Record<string, string> };
}

export const CONSTRAINT_MANIFEST: ConstraintManifest = {
  source: "platform-compiler",
  maxFiles: 60,
  maxFileChars: 256 * 1024,
  maxTotalChars: 2 * 1024 * 1024,
  maxBundleBytes: 8 * 1024 * 1024,
  allowedSuffixes: [
    ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css",
    ".html", ".glsl", ".vert", ".frag", ".txt", ".md",
  ],
  entryCandidates: [
    "src/main.ts", "src/main.tsx", "src/index.ts", "src/index.tsx",
    "src/main.js", "src/main.jsx", "index.ts", "index.js", "main.ts",
  ],
  entryFallbackPatterns: ["^src/(main|index)\\.(ts|tsx|js|jsx)$", "(main|index)\\.(ts|tsx|js|jsx)$"],
  externalPackages: ["three", "three/*"],
  importMap: {
    imports: {
      three: "https://unpkg.com/three@0.170.0/build/three.module.js",
      "three/": "https://unpkg.com/three@0.170.0/",
    },
  },
  host: {
    canvasId: "game-canvas",
    note: "宿主预览页已提供 <canvas id=\"game-canvas\"> 与 three 的 import map，工程里不要自带 index.html 去替换宿主页面。",
  },
  esbuild: {
    format: "esm",
    platform: "browser",
    target: "es2020",
    loaders: { ".glsl": "text", ".vert": "text", ".frag": "text" },
  },
};

export const MAX_FILES: number = CONSTRAINT_MANIFEST.maxFiles;
export const MAX_FILE_CHARS: number = CONSTRAINT_MANIFEST.maxFileChars;
export const MAX_TOTAL_CHARS: number = CONSTRAINT_MANIFEST.maxTotalChars;
export const MAX_BUNDLE_BYTES: number = CONSTRAINT_MANIFEST.maxBundleBytes;
export const ALLOWED_SUFFIXES: Set<string> = new Set(CONSTRAINT_MANIFEST.allowedSuffixes);
export const ENTRY_CANDIDATES: string[] = CONSTRAINT_MANIFEST.entryCandidates;
export const EXTERNAL_PACKAGES: string[] = CONSTRAINT_MANIFEST.externalPackages;

/** 与后端一致：先统一 `\` 为 `/`，再拒绝以 / 开头、含 .. 、含空字符的路径。 */
export const BAD_PATH_PATTERN = /(^\/)|(^\\\\)|(\.\.)|(\0)/;

export function suffixOf(filePath: string): string {
  const base = filePath.slice(filePath.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

export function kb(chars: number): number {
  return Math.round(chars / 1024);
}
