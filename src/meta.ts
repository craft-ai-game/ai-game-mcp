// 包元数据的唯一读取处：版本号、包名都从这里取，避免发版时多份硬编码版本漂移。
// 从本文件所在目录逐级向上找 package.json（src/ 与 dist/ 下的层级不同，写死相对层级会算错）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

interface PackageMeta {
  name: string;
  version: string;
}

const FALLBACK: PackageMeta = { name: "@craft-ai-game/maker", version: "0.0.0" };

/** 向上最多 2 级找包根 package.json（dist/meta.js → 包根 1 级，src/meta.ts → 包根 2 级）；
 *  再往上就可能读到他项目（被安装到 node_modules 时上层是用户工程）的 package.json，必须就此停住。
 *  读不到时退化为兜底值，不让 CLI 因此崩溃。 */
export function readPackageMeta(): PackageMeta {
  let dir = HERE;
  for (let i = 0; i <= 2; i++) {
    const file = path.join(dir, "package.json");
    if (fs.existsSync(file)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<PackageMeta>;
        if (pkg.name && pkg.version) return { name: pkg.name, version: pkg.version };
      } catch {
        /* 包根 package.json 坏了就走兜底 */
      }
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return { ...FALLBACK };
}
