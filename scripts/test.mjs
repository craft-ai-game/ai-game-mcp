// 跨平台、跨 Node 版本的测试入口：Node 18 的 `node --test` 不支持 glob 通配符，
// 由本脚本先枚举 test/*.test.mjs 再把文件列表显式交给 node --test。
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_DIR = path.join(ROOT, "test");

const files = fs
  .readdirSync(TEST_DIR, { withFileTypes: true })
  .filter((e) => e.isFile() && e.name.endsWith(".test.mjs"))
  .map((e) => path.join("test", e.name))
  .sort();

if (files.length === 0) {
  console.error("[test] test/ 下没有找到 *.test.mjs");
  process.exit(1);
}

console.log(`[test] node --test（${files.length} 个文件）`);

const result = spawnSync(process.execPath, ["--test", ...files], { cwd: ROOT, stdio: "inherit" });
process.exit(result.status === null ? 1 : result.status);
