// 安装 / 更新 dev kit：把内置模板拷进目标工程目录。
// 原则：只写真空白工程（或显式 --force 覆盖模板文件），绝不覆盖用户已经改过的源码。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONSTRAINT_MANIFEST } from "./constraints.js";

// 源码在 src/devkit/、编译产物在 dist/devkit/，模板目录都是同级的 template/；
// 包根（含 package.json）则一律要向上两级：src/devkit → 包根 或 dist/devkit → 包根。
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATE_DIR = path.join(HERE, "template");

/** dev kit 版本：跟随包版本，写在 .craft-ai-game/devkit.json 里方便 `doctor` 核对。 */
export function devkitVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(HERE, "..", "..", "package.json"), "utf8"));
    return pkg.version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

/** 模板工程的源码文件（不含 package.json 之外的工程杂项），按相对路径返回。 */
export function templateFiles(): Array<{ path: string; content: string }> {
  const out: Array<{ path: string; content: string }> = [];
  const walk = (absDir: string, relDir: string): void => {
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      const abs = path.join(absDir, entry.name);
      if (entry.isDirectory()) walk(abs, rel);
      else if (entry.isFile()) out.push({ path: rel, content: fs.readFileSync(abs, "utf8") });
    }
  };
  walk(TEMPLATE_DIR, "");
  return out;
}

export interface InstallDevkitOptions {
  force?: boolean;
  projectName?: string;
}

export interface InstallDevkitResult {
  installed: string[];
  skipped: string[];
  targetDir: string;
}

export function installDevkit(targetDir: string, opts: InstallDevkitOptions = {}): InstallDevkitResult {
  const root = path.resolve(targetDir);
  fs.mkdirSync(root, { recursive: true });
  const projectName = opts.projectName || path.basename(root) || "craft-ai-game";
  const installed: string[] = [];
  const skipped: string[] = [];

  for (const file of templateFiles()) {
    if (file.path === "package.json" && fs.existsSync(path.join(root, file.path)) && !opts.force) {
      skipped.push(file.path);
      continue;
    }
    const abs = path.join(root, file.path);
    if (fs.existsSync(abs) && !opts.force) {
      skipped.push(file.path);
      continue;
    }
    const content = file.content
      .replaceAll("__PROJECT_NAME__", JSON.stringify(projectName).slice(1, -1))
      .replaceAll("__PROJECT_SLUG__", slug(projectName));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
    installed.push(file.path);
  }

  // 记录 dev kit 元信息与当前约束清单，便于 doctor 判断是否需要 `dev-kit update`
  const metaDir = path.join(root, ".craft-ai-game");
  fs.mkdirSync(metaDir, { recursive: true });
  fs.writeFileSync(
    path.join(metaDir, "devkit.json"),
    JSON.stringify(
      {
        devkitVersion: devkitVersion(),
        installedAt: new Date().toISOString(),
        constraints: CONSTRAINT_MANIFEST,
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  // 本地预览构建产物不进版本库
  const gitignore = path.join(root, ".gitignore");
  if (!fs.existsSync(gitignore)) {
    fs.writeFileSync(gitignore, "node_modules/\n.craft-ai-game/local-bundle.js\n", "utf8");
  }
  return { installed, skipped, targetDir: root };
}

function slug(name: string): string {
  return String(name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "") || "game";
}
