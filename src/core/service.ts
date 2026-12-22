// 业务动作层：CLI 与 MCP 工具调的是同一批函数，保证两边行为完全一致。
import fs from "node:fs";
import path from "node:path";
import { PlatformClient, PlatformError } from "../api/platform.js";
import { loadCredentials, clearCredentials, saveCredentials, daysLeft, maskToken } from "../config/credentials.js";
import { homeDir, resolveApiBase } from "../config/paths.js";
import { loadBinding, saveBinding } from "./binding.js";
import { validateFiles, checkImports } from "../devkit/validate.js";
import { readProjectFiles, writeProjectFiles } from "../devkit/project.js";
import { compileLocal } from "../devkit/local-build.js";
import { installDevkit, templateFiles, devkitVersion } from "../devkit/install.js";
import { CONSTRAINT_MANIFEST } from "../devkit/constraints.js";
import type { Artifact, Island, PlatformUser, Project, ProjectFile, PublishedItem } from "../types.js";

export class AuthRequiredError extends Error {
  constructor(message = "尚未登录：请先运行 maker login（或 maker init）") {
    super(message);
    this.name = "AuthRequiredError";
  }
}

/** 组装带令牌的客户端；没登录直接抛 AuthRequiredError。 */
export function authedClient({ apiBase, requireAuth = true }: { apiBase?: string; requireAuth?: boolean } = {}): {
  client: PlatformClient;
  cred: ReturnType<typeof loadCredentials>;
  baseUrl: string;
} {
  const cred = loadCredentials();
  const baseUrl = resolveApiBase({ flag: apiBase, stored: cred?.baseUrl });
  if (!cred?.accessToken) {
    if (requireAuth) throw new AuthRequiredError();
    return { client: new PlatformClient({ baseUrl }), cred: null, baseUrl };
  }
  return { client: new PlatformClient({ baseUrl, token: cred.accessToken }), cred, baseUrl };
}

/** 登录：用户名密码换设备令牌并落到 ~/.craft-ai-game/credentials.json（0600）。 */
export async function login({ username, password, apiBase }: { username: string; password: string; apiBase?: string }) {
  const baseUrl = resolveApiBase({ flag: apiBase });
  const client = new PlatformClient({ baseUrl });
  const data = await client.login(username, password);
  const expiresAt = new Date(Date.now() + Number(data.expiresIn || 0) * 1000).toISOString();
  const file = saveCredentials({
    accessToken: data.accessToken,
    tokenType: data.tokenType || "Bearer",
    expiresIn: data.expiresIn,
    expiresAt,
    baseUrl,
    user: data.user,
  });
  return {
    ok: true,
    file,
    user: data.user,
    expiresIn: data.expiresIn,
    expiresAt,
    daysLeft: daysLeft({ expiresAt }),
    apiBase: baseUrl,
    tokenPreview: maskToken(data.accessToken),
  };
}

export function logout() {
  const file = clearCredentials();
  return { ok: true, file, message: "已清除本地保存的设备令牌" };
}

export async function whoami({ apiBase }: { apiBase?: string } = {}) {
  const { client, cred, baseUrl } = authedClient({ apiBase });
  const user = await client.me();
  return {
    ok: true,
    user,
    apiBase: baseUrl,
    credentialsFile: path.join(homeDir(), "credentials.json"),
    tokenPreview: maskToken(cred!.accessToken),
    daysLeft: daysLeft(cred!),
    expiresAt: cred!.expiresAt || null,
  };
}

export interface StatusCheck {
  name: string;
  ok: boolean;
  detail: string;
}

/** 状态体检：连通性、令牌、绑定、工程约束、dev kit 版本。用于 `maker doctor` 与 MCP get_status。 */
export async function getStatus({ targetDir, apiBase, projectId }: { targetDir?: string; apiBase?: string; projectId?: number | string | null } = {}) {
  const dir = path.resolve(targetDir || process.cwd());
  const checks: StatusCheck[] = [];
  const cred = loadCredentials();
  const baseUrl = resolveApiBase({ flag: apiBase, stored: cred?.baseUrl });
  const client = new PlatformClient({ baseUrl, token: cred?.accessToken || "" });

  let user: PlatformUser | null = null;
  let authOk = false;
  if (!cred?.accessToken) {
    checks.push({ name: "auth", ok: false, detail: "未登录：没有找到设备令牌，请运行 maker login" });
  } else {
    try {
      user = await client.me();
      authOk = true;
      const left = daysLeft(cred);
      checks.push({
        name: "auth",
        ok: true,
        detail: `已登录 ${user.username}（${user.role || "USER"}），令牌剩余 ${left ?? 0} 天`,
      });
    } catch (err: any) {
      checks.push({ name: "auth", ok: false, detail: `令牌无效或平台不可达：${err.message}` });
    }
  }

  checks.push({ name: "api", ok: authOk, detail: authOk ? `网关可达：${baseUrl}` : `网关：${baseUrl}` });

  const binding = loadBinding(dir);
  const boundId = projectId !== undefined && projectId !== null ? Number(projectId) : binding?.projectId ?? null;
  checks.push({
    name: "binding",
    ok: !!boundId,
    detail: boundId
      ? `已绑定项目 #${boundId}${binding?.projectName ? `（${binding.projectName}）` : ""}`
      : "目录尚未绑定项目：运行 maker init 或 maker pull --project-id <id>",
  });

  // 工程约束（目录里没有源码时不报错，只提示）
  let project: { dir: string; fileCount: number; totalChars: number; entry: string | null; ok: boolean } | null = null;
  try {
    const { files, ignored } = readProjectFiles(dir);
    if (files.length === 0) {
      checks.push({ name: "project", ok: true, detail: "当前目录没有可上传的源码文件（空目录或仅含被忽略文件）" });
    } else {
      const v = validateFiles(files);
      const importProblems = checkImports(v.normalized);
      const ok = v.ok && importProblems.length === 0;
      checks.push({
        name: "project",
        ok,
        detail: ok
          ? `源码 ${v.stats.files} 个文件 / ${v.stats.totalChars} 字符，入口 ${v.entry}（忽略 ${ignored.length} 个无关文件）`
          : [v.errorsText, ...importProblems].filter(Boolean).join("；"),
      });
      project = { dir, fileCount: v.stats.files, totalChars: v.stats.totalChars, entry: v.entry, ok };
    }
  } catch (err: any) {
    checks.push({ name: "project", ok: false, detail: `读取工程失败：${err.message}` });
  }

  // dev kit
  const metaFile = path.join(dir, ".craft-ai-game", "devkit.json");
  let devkit: any = null;
  if (fs.existsSync(metaFile)) {
    try {
      devkit = JSON.parse(fs.readFileSync(metaFile, "utf8"));
    } catch {
      devkit = null;
    }
  }
  checks.push({
    name: "devkit",
    ok: true,
    detail: devkit
      ? `dev kit ${devkit.devkitVersion}（内置 ${devkitVersion()}）`
      : "未安装 dev kit（可运行 maker dev-kit install）",
  });

  // 平台侧项目与发布状态（需要登录 + 绑定）
  let platform: { project: Project | null; publish: PublishedItem | null } | null = null;
  if (authOk && boundId) {
    try {
      const projects = await client.listProjects();
      const hit = projects.find((p) => p.id === boundId) || null;
      const published = (await client.listMyPublished()) || [];
      const pub = published.find((p) => p.projectId === boundId) || null;
      platform = {
        project: hit,
        publish: pub,
      };
      checks.push({
        name: "platform",
        ok: !!hit,
        detail: hit
          ? `平台项目 #${hit.id} ${hit.name}（状态 ${hit.status}${pub ? `，发布状态 ${pub.statusLabel || pub.status}` : "，未发布"}）`
          : `平台上找不到项目 #${boundId}（可能不属于当前账号或已删除）`,
      });
    } catch (err: any) {
      checks.push({ name: "platform", ok: false, detail: `查询平台项目失败：${err.message}` });
    }
  }

  return {
    ok: checks.every((c) => c.ok),
    apiBase: baseUrl,
    user,
    targetDir: dir,
    projectId: boundId,
    project,
    platform,
    devkit: { installed: !!devkit, version: devkit?.devkitVersion || null, bundledVersion: devkitVersion() },
    checks,
  };
}

export async function listProjects({ apiBase }: { apiBase?: string } = {}) {
  const { client } = authedClient({ apiBase });
  const projects = await client.listProjects();
  let published: PublishedItem[] = [];
  try {
    published = await client.listMyPublished();
  } catch {
    published = [];
  }
  const pubByProject = new Map(published.map((p) => [p.projectId, p]));
  return projects.map((p) => {
    const pub = pubByProject.get(p.id) || null;
    return {
      id: p.id,
      name: p.name,
      genre: p.genre || null,
      engine: p.engine || null,
      status: p.status,
      updated: p.updated,
      publishStatus: pub ? pub.status : null,
      publishStatusLabel: pub ? pub.statusLabel : null,
      category: pub ? pub.category : null,
      islandKey: pub ? pub.islandKey : null,
    };
  });
}

/** 项目里已有的源码（用于 pull_project）：优先最新成功产物详情，其次最新产物。 */
export async function fetchProjectSource(client: PlatformClient, projectId: number): Promise<{ artifact: ReturnType<typeof summarizeArtifact>; files: ProjectFile[] }> {
  let detail: Artifact | null = null;
  try {
    detail = await client.latestArtifact(projectId);
  } catch (err: any) {
    if (err instanceof PlatformError && err.status === 404) {
      return { artifact: null, files: [] };
    }
    throw err;
  }
  if (!detail) return { artifact: null, files: [] };
  const files: ProjectFile[] = Array.isArray(detail.files) ? detail.files.map((f) => ({ path: f.path, content: f.content })) : [];
  return { artifact: summarizeArtifact(detail), files };
}

export function summarizeArtifact(a: Artifact | null | undefined) {
  if (!a) return null;
  return {
    id: a.id,
    project_id: a.project_id ?? a.projectId ?? null,
    version: a.version ?? null,
    status: a.status,
    file_count: a.file_count ?? (Array.isArray(a.files) ? a.files.length : null),
    source_chars: a.source_chars ?? null,
    bundle_bytes: a.bundle_bytes ?? null,
    build_ms: a.build_ms ?? null,
    error: a.error ?? null,
    entry: a.entry ?? null,
    previewPath: a.id ? `/api/agent/artifacts/${a.id}/preview.html` : null,
  };
}

/** 拉取线上最近一次产物源码写回本地目录。 */
export async function pullProject({ projectId, targetDir, apiBase, bind = true }: { projectId?: number | string | null; targetDir?: string; apiBase?: string; bind?: boolean } = {}) {
  const dir = path.resolve(targetDir || process.cwd());
  const { client, baseUrl } = authedClient({ apiBase });
  if (!projectId) throw new Error("缺少项目 ID：请传 --project-id，或在已绑定的工程目录内执行");

  const projects = await client.listProjects();
  const project = projects.find((p) => p.id === Number(projectId));
  if (!project) throw new Error(`平台上找不到项目 #${projectId}（或不属于当前账号）`);

  const { artifact, files } = await fetchProjectSource(client, Number(projectId));
  const { written } = files.length ? writeProjectFiles(dir, files) : { written: [] as string[] };
  if (bind) {
    saveBinding(dir, {
      projectId: Number(projectId),
      projectName: project.name,
      apiBase: baseUrl,
    });
  }
  return {
    ok: true,
    projectId: Number(projectId),
    projectName: project.name,
    targetDir: dir,
    artifact,
    written,
    message: files.length
      ? `已拉取项目 #${projectId} 的最近产物（${files.length} 个文件）到 ${dir}`
      : `项目 #${projectId} 还没有产物：已写入绑定，目录保持为空，请先安装 dev kit 开发`,
  };
}

/** 校验本地工程（规则 + 裸依赖 + 可选本地编译）。 */
export async function validateProject({ targetDir, entry, compile = true }: { targetDir?: string; entry?: string; compile?: boolean } = {}) {
  const dir = path.resolve(targetDir || process.cwd());
  const { files, ignored, skippedLarge } = readProjectFiles(dir);
  const v = validateFiles(files, { entry });
  const importProblems = v.ok ? checkImports(v.normalized) : [];
  const errors = [...v.errors, ...importProblems];
  let build: { bundleBytes: number; buildMs: number } | null = null;

  if (errors.length === 0 && compile) {
    const compiled = await compileLocal(v.normalized, v.entry);
    build = { bundleBytes: compiled.bundleBytes, buildMs: compiled.buildMs };
    errors.push(...compiled.errors);
  }
  return {
    ok: errors.length === 0,
    dir,
    entry: v.entry,
    files: v.stats.files,
    totalChars: v.stats.totalChars,
    ignored,
    skippedLarge,
    errors,
    errorsText: errors.length
      ? `工程校验未通过（${errors.length} 处）：\n${errors.map((e, i) => `  ${i + 1}. ${e}`).join("\n")}`
      : "",
    build,
    limits: {
      files: CONSTRAINT_MANIFEST.maxFiles,
      fileChars: CONSTRAINT_MANIFEST.maxFileChars,
      totalChars: CONSTRAINT_MANIFEST.maxTotalChars,
      bundleBytes: CONSTRAINT_MANIFEST.maxBundleBytes,
    },
  };
}

/** 自动选发布标签：目录里唯一可选的启用岛屿（排除 hub）。 */
export async function resolveCategory(client: PlatformClient, explicit?: string | null): Promise<string> {
  if (explicit) return explicit;
  const islands = await client.listIslands();
  const candidates = (islands || []).filter((i) => i.enabled && i.category && i.category !== "hub");
  const unique = [...new Map(candidates.map((i) => [i.category, i])).values()];
  if (unique.length === 1) return unique[0].category as string;
  if (unique.length === 0) throw new Error("平台没有启用中的发布岛屿，无法自动选择发布标签，请先在后台上架岛屿");
  throw new Error(
    `存在多个可发布标签（${unique.map((i) => i.category).join(", ")}），请用 --category 显式指定`,
  );
}

export interface PublishResult {
  ok: boolean;
  step: string;
  projectId: number;
  category?: string;
  artifact?: any;
  publish?: any;
  previewUrl?: string;
  message?: string;
  error?: string;
  errorsText?: string;
  status?: number | null;
  code?: string | null;
  [key: string]: any;
}

export interface PublishOptions {
  projectId?: number | string | null;
  targetDir?: string;
  apiBase?: string;
  category?: string;
  title?: string;
  entry?: string;
  bind?: boolean;
}

/**
 * 发布：本地校验 → 上传源码触发平台编译 → 检查构建成功 → 提交审核。
 * 任何一步失败都会在对应的 step 上停下并返回明确原因。
 */
export async function publishProject({ projectId, targetDir, apiBase, category, title, entry, bind = true }: PublishOptions = {}): Promise<PublishResult> {
  const dir = path.resolve(targetDir || process.cwd());
  const { client, baseUrl } = authedClient({ apiBase });
  const binding = loadBinding(dir);
  const pid = Number(projectId ?? binding?.projectId);
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new Error("缺少项目 ID：请先 maker init / maker pull 绑定项目，或传 --project-id");
  }

  // 1. 本地校验（不通过就不上传，省一次往返）
  const local = await validateProject({ targetDir: dir, entry, compile: true });
  if (!local.ok) {
    return { ...local, ok: false, step: "validate", projectId: pid };
  }
  const { files } = readProjectFiles(dir);
  const v = validateFiles(files, { entry });

  // 2. 上传并编译
  let artifact: Artifact;
  try {
    artifact = await client.createArtifact({ projectId: pid, files: v.normalized, title: title || undefined, entry });
  } catch (err: any) {
    return {
      ok: false,
      step: "upload",
      projectId: pid,
      error: err.message,
      status: err.status ?? null,
      code: err.code ?? null,
      errorsText: err.message,
    };
  }

  const summary = summarizeArtifact(artifact);
  if (!artifact || artifact.status !== "SUCCESS") {
    return {
      ok: false,
      step: "build",
      projectId: pid,
      artifact: summary,
      error: artifact?.error || "平台编译未成功（status=" + (artifact?.status ?? "unknown") + "）",
      errorsText: `平台编译失败：${artifact?.error || "未知原因"}`,
    };
  }

  // 3. 选标签
  let chosenCategory: string;
  try {
    chosenCategory = await resolveCategory(client, category);
  } catch (err: any) {
    return { ok: false, step: "category", projectId: pid, artifact: summary, error: err.message, errorsText: err.message };
  }

  // 4. 提交发布（进入待审核）
  let pub: PublishedItem;
  try {
    pub = await client.publish(pid, { artifactId: artifact.id, category: chosenCategory });
  } catch (err: any) {
    return {
      ok: false,
      step: "publish",
      projectId: pid,
      artifact: summary,
      category: chosenCategory,
      error: err.message,
      status: err.status ?? null,
      errorsText: err.message,
    };
  }

  if (bind && !binding) {
    try {
      const projects = await client.listProjects();
      const hit = projects.find((p) => p.id === pid);
      saveBinding(dir, { projectId: pid, projectName: hit?.name, apiBase: baseUrl, category: chosenCategory });
    } catch {
      /* 绑定失败不影响发布结果 */
    }
  }

  const previewUrl = `${baseUrl}/api/agent/artifacts/${artifact.id}/preview.html`;
  return {
    ok: true,
    step: "done",
    projectId: pid,
    category: chosenCategory,
    artifact: summary,
    publish: {
      id: pub?.id ?? null,
      status: pub?.status ?? null,
      statusLabel: pub?.statusLabel ?? null,
      islandKey: pub?.islandKey ?? null,
      islandName: pub?.islandName ?? null,
      sharePath: pub?.sharePath ?? null,
      reviewNote: pub?.reviewNote ?? null,
      updatedAt: pub?.updatedAt ?? null,
    },
    previewUrl,
    message: `产物 #${artifact.id} 构建成功并已提交发布（${pub?.statusLabel || pub?.status || "已提交"}，标签 ${chosenCategory}）`,
  };
}

/** dev kit 安装/更新。 */
export function installDevkitTo(targetDir: string, { force = false, projectName }: { force?: boolean; projectName?: string } = {}) {
  const dir = path.resolve(targetDir || process.cwd());
  const res = installDevkit(dir, { force, projectName });
  return {
    ok: true,
    targetDir: res.targetDir,
    installed: res.installed,
    skipped: res.skipped,
    devkitVersion: devkitVersion(),
    message: `dev kit ${devkitVersion()} 已安装到 ${res.targetDir}（新建 ${res.installed.length} 个文件，跳过 ${res.skipped.length} 个已存在文件）`,
  };
}

/** 读取 dev kit 模板与约束（供 MCP get_devkit 返回）。 */
export function getDevkitInfo({ targetDir }: { targetDir?: string | null } = {}) {
  const dir = targetDir ? path.resolve(targetDir) : null;
  const metaFile = dir ? path.join(dir, ".craft-ai-game", "devkit.json") : null;
  let installedVersion: string | null = null;
  if (metaFile && fs.existsSync(metaFile)) {
    try {
      installedVersion = JSON.parse(fs.readFileSync(metaFile, "utf8")).devkitVersion ?? null;
    } catch {
      installedVersion = null;
    }
  }
  return {
    devkitVersion: devkitVersion(),
    installed: installedVersion !== null,
    installedVersion,
    constraints: CONSTRAINT_MANIFEST,
    template: templateFiles().map((f) => ({ path: f.path, content: f.content })),
  };
}

export type { Island };
