// 版本号唯一来源：CLI / MCP / dev kit 都应跟包根 package.json 对齐，避免发版后出现多份硬编码版本。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPackageMeta } from "../dist/meta.js";
import { VERSION, PACKAGE_NAME } from "../dist/cli/index.js";
import { devkitVersion } from "../dist/devkit/install.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

test("readPackageMeta 读到的是本包 package.json", () => {
  const meta = readPackageMeta();
  assert.equal(meta.name, pkg.name);
  assert.equal(meta.version, pkg.version);
});

test("CLI 版本号与包版本一致（发版升版本后自动跟上）", () => {
  assert.equal(VERSION, pkg.version);
  assert.equal(PACKAGE_NAME, pkg.name);
});

test("dev kit 版本号与包版本一致", () => {
  assert.equal(devkitVersion(), pkg.version);
});
