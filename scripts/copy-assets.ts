// 构建后把非 TS 资产（dev kit 模板工程）从 src/ 拷到 dist/，保证 dist/devkit/template 与源码树一致。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FROM = path.join(ROOT, "src", "devkit", "template");
const TO = path.join(ROOT, "dist", "devkit", "template");

fs.rmSync(TO, { recursive: true, force: true });
fs.mkdirSync(path.dirname(TO), { recursive: true });
fs.cpSync(FROM, TO, { recursive: true });

let count = 0;
const walk = (dir: string): void => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(path.join(dir, entry.name));
    else count++;
  }
};
walk(TO);
console.log(`[build] copied dev kit template (${count} files) -> ${path.relative(ROOT, TO)}`);
