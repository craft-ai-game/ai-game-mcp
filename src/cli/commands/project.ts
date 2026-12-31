// 项目相关命令：projects / pull / dev-kit / validate / publish / preview
import fs from "node:fs";
import path from "node:path";
import { listProjects, pullProject, validateProject, publishProject, installDevkitTo, getStatus, authedClient } from "../../core/service.js";
import { loadBinding, resolveProjectId } from "../../core/binding.js";
import { readProjectFiles } from "../../devkit/project.js";
import { validateFiles } from "../../devkit/validate.js";
import { loadCredentials } from "../../config/credentials.js";
import { parseIdeList, writeIdeConfig, readServerEntry } from "../../config/mcp-configs.js";
import { writeAgentRules } from "../../devkit/agents.js";
import { emit, color, statusBadge, formatBytes, printLine } from "../output.js";
import type { CliOptions } from "../../types.js";

export async function cmdProjects(opts: CliOptions): Promise<number> {
  const list = await listProjects({ apiBase: opts.apiBase });
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  const binding = loadBinding(targetDir);
  emit({ ok: true, count: list.length, projects: list, boundProjectId: binding?.projectId ?? null }, {
    json: !!opts.json,
    lines: [
      list.length ? `共 ${list.length} 个项目：` : "还没有项目：用 maker init 创建第一个项目，或在平台网页工作台创建。",
      ...list.map((p) => {
        const tag = p.id === binding?.projectId ? color.ok(" ← 当前目录已绑定") : "";
        const pub = p.publishStatusLabel ? ` · ${p.publishStatusLabel}${p.category ? `（${p.category}）` : ""}` : " · 未发布";
        return `  #${p.id}  ${color.bold(p.name)}  [${p.status}]${pub}${tag}`;
      }),
    ],
  });
  return 0;
}

export async function cmdPull(opts: CliOptions): Promise<number> {
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  const projectId = resolveProjectId(targetDir, opts.projectId);
  if (!projectId) throw new Error("缺少项目 ID：maker pull --project-id <项目ID> [--target-dir <目录>]");
  const res = await pullProject({ projectId, targetDir, apiBase: opts.apiBase, bind: !opts.noBind });
  emit(res, {
    json: !!opts.json,
    lines: [
      `${statusBadge(true)} ${res.message}`,
      res.artifact
        ? `  产物 #${res.artifact.id} v${res.artifact.version}：${res.artifact.status}，${res.artifact.file_count} 个文件，${res.artifact.source_chars} 字符${res.artifact.error ? `，错误：${res.artifact.error}` : ""}`
        : color.dim("  该项目还没有产物，可运行 maker dev-kit install 开始开发"),
      ...res.written.map((w) => color.dim(`  写入 ${w}`)),
    ],
  });
  return 0;
}

export async function cmdDevkit(opts: CliOptions): Promise<number> {
  const action = opts._[1] || "info";
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  if (action === "install" || action === "update") {
    const res = installDevkitTo(targetDir, { force: !!opts.force, projectName: opts.name || undefined });
    emit(res, {
      json: !!opts.json,
      lines: [
        `${statusBadge(true)} ${res.message}`,
        ...res.installed.map((f) => color.dim(`  新建 ${f}`)),
        ...res.skipped.map((f) => color.dim(`  跳过（已存在）${f}`)),
        res.skipped.length ? color.warn("  已存在的文件未被覆盖；确需覆盖模板文件请加 --force（会覆盖你改过的同名文件）") : "",
      ].filter(Boolean) as string[],
    });
    return 0;
  }
  if (action === "info") {
    const metaFile = path.join(targetDir, ".craft-ai-game", "devkit.json");
    const installed = fs.existsSync(metaFile);
    const info: { ok: boolean; targetDir: string; installed: boolean; metaFile: string; devkitVersion: string | null; installedAt?: string } = {
      ok: true,
      targetDir,
      installed,
      metaFile,
      devkitVersion: null,
    };
    if (installed) {
      const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
      info.devkitVersion = meta.devkitVersion;
      info.installedAt = meta.installedAt;
    }
    emit(info, {
      json: !!opts.json,
      lines: [
        installed
          ? `${statusBadge(true)} dev kit ${info.devkitVersion} 已安装（${info.installedAt}）`
          : `${statusBadge(false)} 当前目录未安装 dev kit：运行 maker dev-kit install`,
      ],
    });
    return 0;
  }
  throw new Error(`未知的 dev-kit 子命令：${action}（可用：install / update / info）`);
}

export async function cmdValidate(opts: CliOptions): Promise<number> {
  const res = await validateProject({
    targetDir: opts.targetDir || process.cwd(),
    entry: typeof opts.entry === "string" ? opts.entry : undefined,
    compile: opts.noCompile ? false : opts.compile !== false,
  });
  emit(res, {
    json: !!opts.json,
    lines: res.ok
      ? [
          `${statusBadge(true)} 校验通过：${res.files} 个文件 / ${res.totalChars} 字符，入口 ${color.bold(String(res.entry))}`,
          res.build ? `  本地预编译成功：bundle ${formatBytes(res.build.bundleBytes)}（${res.build.buildMs}ms）` : "  已跳过本地编译",
          res.ignored.length ? color.dim(`  忽略 ${res.ignored.length} 个无关文件（node_modules/.git/dist 等）`) : "",
        ].filter(Boolean) as string[]
      : [`${statusBadge(false)} ${color.bad("校验未通过")}`, ...res.errors.map((e, i) => `  ${i + 1}. ${e}`)],
  });
  return res.ok ? 0 : 1;
}

export async function cmdPublish(opts: CliOptions): Promise<number> {
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  const binding = loadBinding(targetDir);
  const projectId = opts.projectId !== undefined ? opts.projectId : binding?.projectId;
  if (!projectId) throw new Error("缺少项目 ID：先 maker init / maker pull 绑定项目，或传 --project-id");
  const res = await publishProject({
    projectId,
    targetDir,
    apiBase: opts.apiBase,
    category: opts.category,
    title: opts.title,
    entry: typeof opts.entry === "string" ? opts.entry : undefined,
  });
  emit(res, {
    json: !!opts.json,
    lines: res.ok
      ? [
          `${statusBadge(true)} 发布成功：${res.message}`,
          `  产物 #${res.artifact.id}（v${res.artifact.version}）：${res.artifact.file_count} 个文件，bundle ${formatBytes(res.artifact.bundle_bytes)}，编译 ${res.artifact.build_ms}ms`,
          `  发布记录 #${res.publish.id}：${res.publish.statusLabel}${res.publish.islandName ? `，目标岛屿 ${res.publish.islandName}` : ""}`,
          `  预览：${color.dim(String(res.previewUrl))}?token=<你的设备令牌>`,
          res.publish.sharePath ? `  分享路径：${color.dim(res.publish.sharePath)}` : "",
        ].filter(Boolean) as string[]
      : [
          `${statusBadge(false)} 发布失败（步骤：${res.step}）`,
          `  ${res.error || res.errorsText}`,
        ],
  });
  return res.ok ? 0 : 1;
}

export async function cmdPreview(opts: CliOptions): Promise<number> {
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  const binding = loadBinding(targetDir);
  const projectId = opts.projectId !== undefined ? opts.projectId : binding?.projectId;
  if (!projectId) throw new Error("缺少项目 ID：先绑定项目或传 --project-id");
  const { client, cred, baseUrl } = authedClient({ apiBase: opts.apiBase });
  const list = await client.listMyPublished();
  const pub = list.find((p) => p.projectId === Number(projectId));
  let artifactId: number | null = opts.artifactId ? Number(opts.artifactId) : null;
  if (!artifactId && pub?.artifactId) artifactId = pub.artifactId;
  if (!artifactId) {
    try {
      const latest = await client.latestArtifact(Number(projectId));
      artifactId = latest?.id ?? null;
    } catch {
      artifactId = null;
    }
  }
  if (!artifactId) throw new Error(`项目 #${projectId} 还没有产物可预览：先 maker publish 或 maker validate`);
  const base = baseUrl || "";
  const previewPath = `/api/agent/artifacts/${artifactId}/preview.html`;
  const url = `${base}${previewPath}?token=${encodeURIComponent(cred?.accessToken || "")}`;
  const res = {
    ok: true,
    projectId: Number(projectId),
    artifactId,
    previewPath,
    previewUrl: `${base}${previewPath}`,
    authUrl: url.replace(encodeURIComponent(cred?.accessToken || ""), "<token>"),
    publishStatus: pub ? pub.statusLabel || pub.status : null,
  };
  emit(res, {
    json: !!opts.json,
    lines: [
      `预览地址（在浏览器打开，token 参数是你的设备令牌，勿外传）：`,
      `  ${url}`,
      pub ? `  当前发布状态：${pub.statusLabel || pub.status}` : color.dim("  尚未发布（预览的是最近一次产物）"),
    ],
  });
  return 0;
}

export interface InstallMcpOptions {
  targetDir: string;
  apiBase?: string;
  scope?: string;
  binPath?: string;
  global?: boolean;
  json?: boolean;
}

/** `maker mcp install/verify` 与 `maker install` 共用：写各 IDE 的 MCP 配置。 */
export function installMcpConfigs(ides: string | string[], { targetDir, apiBase, scope, binPath, global = false, json = false }: InstallMcpOptions) {
  const list = Array.isArray(ides) ? ides : parseIdeList(ides);
  if (!list.length) throw new Error("没有指定 IDE：用 --ide all，或 --ide cursor,claude,codex,kimi,codebuddy 等（全部可选见 README）");
  const results = [];
  for (const ide of list) {
    results.push(...writeIdeConfig(ide, { targetDir, scope: global ? "global" : scope || "project", apiBase, binPath }));
  }
  const payload = { ok: true, targetDir, configs: results };
  emit(payload, {
    json,
    lines: [
      `${statusBadge(true)} 已写入 MCP 配置（服务名 craft-ai-game）：`,
      ...results.map((r) => `  ${r.ide.padEnd(8)} ${r.action.padEnd(9)} ${r.file}`),
      color.dim("  配置里只含启动命令，不含任何令牌；令牌由 maker 从 ~/.craft-ai-game/credentials.json 读取"),
    ],
  });
  return payload;
}

export function verifyMcpConfigs(ides: string | string[], { targetDir, scope, global = false }: { targetDir: string; scope?: string; global?: boolean }) {
  const list = Array.isArray(ides) ? ides : parseIdeList(ides);
  const checks: Array<{ ide: string; exists: boolean; file?: string; entry: unknown }> = [];
  for (const ide of list) {
    const found = readServerEntry(ide, { targetDir, scope: global ? "global" : scope || "project" });
    checks.push({ ide, ...found });
  }
  return { ok: checks.every((c) => c.exists), checks };
}

export async function cmdInstall(opts: CliOptions): Promise<number> {
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  const ides = opts.ide ? parseIdeList(opts.ide) : ["cursor", "claude"];
  installMcpConfigs(ides, { targetDir, apiBase: resolveApiFlag(opts), scope: opts.scope, binPath: resolveBinPath(), global: !!opts.global, json: !!opts.json });
  return 0;
}

/** `maker agents`：写/更新工程里的智能体规则（AGENTS.md + 各编辑器原生规则文件）。 */
export async function cmdAgents(opts: CliOptions): Promise<number> {
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  const action = opts._[1] && opts._[1] !== "update" ? null : "update";
  if (!action) throw new Error(`未知的 agents 子命令：${opts._[1]}（可用：update）`);
  const ides = opts.ide ? parseIdeList(opts.ide) : [];
  const res = writeAgentRules(targetDir, { ides, projectName: path.basename(targetDir) });
  emit(res, {
    json: !!opts.json,
    lines: [
      `${statusBadge(true)} 已写入智能体规则（内容按平台编译器规则生成，AI 助手会据此生成与发布）：`,
      ...res.written.map((w) => `  ${w.ide.padEnd(10)} ${w.action.padEnd(9)} ${path.join(res.targetDir, w.file)}`),
      color.dim("  首次创建后建议在编辑器里重开一次会话，让智能体读到规则；之后 maker agents 可随时更新"),
    ],
  });
  return 0;
}

export function resolveApiFlag(opts: CliOptions): string | undefined {
  const cred = loadCredentials();
  return opts.apiBase || process.env.CRAFT_AI_GAME_API_BASE || cred?.baseUrl || undefined;
}

/** MCP 配置里指向本机正在运行的 maker（开发态 / 全局安装）；默认走 npx 已发布包。 */
export function resolveBinPath(): string | undefined {
  return process.env.CRAFT_AI_GAME_MAKER_BIN || undefined;
}

export async function cmdMcp(opts: CliOptions): Promise<number | null> {
  const action = opts._[1] || "serve";
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  if (action === "serve") {
    const { serveStdio } = await import("../../mcp/server.js");
    await serveStdio();
    return null; // 不退出：stdio 传输保持到客户端关闭
  }
  if (action === "install") {
    const ides = opts.ide ? parseIdeList(opts.ide) : ["cursor", "claude"];
    installMcpConfigs(ides, { targetDir, apiBase: resolveApiFlag(opts), scope: opts.scope, binPath: resolveBinPath(), global: !!opts.global, json: !!opts.json });
    return 0;
  }
  if (action === "verify") {
    const { verifyMcp, verifyStdioServer } = await import("./verify.js");
    // 默认只做握手自检；显式传了 --ide 才额外核对对应 IDE 的配置文件
    const row = opts.ide
      ? await verifyMcp({ ides: opts.ide, targetDir, scope: opts.scope, global: !!opts.global })
      : await verifyStdioServer({});
    const checks = (row as any).checks || [];
    emit(row, {
      json: !!opts.json,
      lines: [
        `${statusBadge(row.ok)} MCP 握手自检${row.ok ? color.ok("通过") : color.bad("未通过")}：tools/list 返回 ${row.tools?.length ?? 0} 个工具${row.sample ? `（示例调用 get_devkit 返回 ${row.sample.templateFiles} 个模板文件）` : ""}`,
        ...(row.tools || []).map((t: any) => `  - ${t.name}${t.title ? `  ${color.dim(t.title)}` : ""}`),
        ...checks.map((c: any) => `  ${c.exists ? statusBadge(true) : statusBadge(false)} ${c.ide}: ${c.file}`),
        ...(row.errors || []).map((e: string) => color.bad(`  ${e}`)),
      ],
    });
    return row.ok ? 0 : 1;
  }
  throw new Error(`未知的 mcp 子命令：${action}（可用：serve / install / verify）`);
}

export async function cmdDoctor(opts: CliOptions): Promise<number> {
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  const res = await getStatus({ targetDir, apiBase: opts.apiBase, projectId: opts.projectId ? Number(opts.projectId) : undefined });
  emit(res, {
    json: !!opts.json,
    lines: [
      `${statusBadge(res.ok)} 体检${res.ok ? "全部通过" : "存在问题"}（目录 ${res.targetDir}，网关 ${res.apiBase}）`,
      ...res.checks.map((c) => `  ${statusBadge(c.ok)} ${c.name.padEnd(8)} ${c.detail}`),
    ],
  });
  return res.ok ? 0 : 1;
}

/** 当前目录待发布时的快速摘要（给 init 的收尾提示用）。 */
export function summarizeLocal(targetDir: string) {
  const { files } = readProjectFiles(targetDir);
  const v = validateFiles(files);
  return { files: v.stats.files, ok: v.ok, entry: v.entry };
}
