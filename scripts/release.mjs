// 一条命令发版：校验 → 升版本 → 提交 → 打 tag → 推送，剩下的交给 GitHub Actions 自动 npm publish。
// 用法：npm run release -- patch|minor|major|<版本号> [--notes 说明]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PKG = path.join(ROOT, "package.json");

const args = process.argv.slice(2).filter((a) => a !== "--");
const bump = args.find((a) => !a.startsWith("-")) || "";
const notes = args.includes("--notes") ? args[args.indexOf("--notes") + 1] || "" : "";
const dryRun = args.includes("--dry-run");
// --guard 由 package.json 的 preversion 调用（npm version 改版本前执行），只做拦截不改任何东西。
const guard = args.includes("--guard");

function fail(message) {
  console.error(`\n[release] ${message}`);
  process.exit(1);
}

function git(args_) {
  return execFileSync("git", args_, { cwd: ROOT, encoding: "utf8" }).trim();
}

function run(cmd, args_) {
  console.log(`[release] $ ${cmd} ${args_.join(" ")}`);
  if (dryRun) return;
  execFileSync(cmd, args_, { cwd: ROOT, stdio: "inherit" });
}

const VALID_BUMPS = ["patch", "minor", "major"];

function currentVersion() {
  return JSON.parse(fs.readFileSync(PKG, "utf8")).version;
}

function nextVersion(base, spec) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(base);
  if (!m) fail(`package.json 里的版本号不是合法的 semver：${base}`);
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (VALID_BUMPS.includes(spec)) {
    if (spec === "patch") return `${major}.${minor}.${patch + 1}`;
    if (spec === "minor") return `${major}.${minor + 1}.0`;
    return `${major + 1}.0.0`;
  }
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(spec)) fail(`无法识别的版本参数：${spec}`);
  const cmp = compare(base, spec);
  if (cmp >= 0) fail(`新版本 ${spec} 必须大于当前版本 ${base}`);
  return spec;
}

function compare(a, b) {
  const parse = (v) => {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(v);
    return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || "" };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] < pb.nums[i] ? -1 : 1;
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

// ---- 前置校验：任何一项不过就停，避免把半成品推到 npm ----
if (!bump && !guard) fail("用法：npm run release -- patch|minor|major|<版本号>（可加 --notes \"一句话说明\" 或 --dry-run）");

let branch = "";
try {
  branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
} catch {
  fail("当前目录不是 git 仓库，或 git 不可用");
}
if (branch !== "main") fail(`发版必须从 main 分支执行（当前在 ${branch}）`);

const dirty = git(["status", "--porcelain"]);
if (dirty) fail(`工作区不干净，请先提交或 stash：\n${dirty}`);

try {
  git(["fetch", "--quiet", "origin", "main"]);
} catch {
  fail("git fetch origin main 失败，请检查网络或远程权限");
}
const behind = git(["rev-list", "--count", "HEAD..origin/main"]);
if (behind !== "0") fail(`本地落后 origin/main ${behind} 个提交，请先 git pull`);
const ahead = git(["rev-list", "--count", "origin/main..HEAD"]);
if (ahead !== "0") {
  console.warn(`[release] 提示：有 ${ahead} 个本地提交尚未推送，发布 tag 会一并带上。`);
}

const current = currentVersion();

if (guard) {
  // npm version 已通过全部分支/工作区校验，这里不再做版本计算和 tag 检查。
  console.log(`[release] 前置校验通过（当前版本 ${current}）`);
  process.exit(0);
}

const next = nextVersion(current, bump);
const tag = `v${next}`;

if (git(["tag", "-l", tag])) fail(`tag ${tag} 已存在，换个版本号`);

console.log(`[release] ${current} -> ${next}（tag ${tag}）`);

// ---- 本地先把该跑的跑一遍，避免浪费一次 CI ----
run("npm", ["test"]);

// ---- 升版本、提交、打 tag、推送（npm version 会先触发 preversion 校验） ----
run("npm", ["version", next, "-m", `chore(release): ${tag}${notes ? ` ${notes}` : ""}`]);
run("git", ["push", "origin", "main"]);
run("git", ["push", "origin", tag]);

if (dryRun) {
  console.log("[release] --dry-run 结束，未做任何改动");
  process.exit(0);
}

console.log(`
[release] 已推送 ${tag}，GitHub Actions 会自动执行：
  1) npm ci + npm test（Node 18/20/22/24）
  2) npm publish（含 provenance 签名，来自 .github/workflows/release.yml）
  3) 创建 GitHub Release

查看进度：git log -1 && gh run watch   （或打开仓库 Actions 页）
手动兜底（本地直接发版，需先 npm login）：
  npm publish --access public
`);
