// `maker init`：一条命令完成「登录 → 选/建项目 → 绑定本地目录 → 拉项目 → 装 dev kit → 写智能体规则 → 写 MCP 配置 → 基础验证」。
// 每一步都可单独跳过（--no-install / --no-pull / --no-verify / --no-agents / --skip-mcp），也可以非交互地用参数传齐。
import fs from "node:fs";
import path from "node:path";
import {
  login,
  pullProject,
  authedClient,
  installDevkitTo,
  validateProject,
  fetchProjectSource,
  resolveCategory,
  whoami,
} from "../../core/service.js";
import { loadBinding, saveBinding } from "../../core/binding.js";
import { loadCredentials } from "../../config/credentials.js";
import { parseIdeList, writeIdeConfig } from "../../config/mcp-configs.js";
import { writeAgentRules } from "../../devkit/agents.js";
import { ask, askPassword, isInteractive, selectOne } from "../prompt.js";
import { printLine, printJson, color, statusBadge, formatBytes } from "../output.js";
import { resolveBinPath } from "./project.js";
import type { CliOptions, Project } from "../../types.js";

interface InitStep {
  name: string;
  ok: boolean;
  detail: string;
  data?: unknown;
}

type StepRecorder = (name: string, ok: boolean, detail: string, data?: unknown) => boolean;

interface InitExtra {
  targetDir: string;
  projectId: number;
  projectName?: string | null;
  baseUrl?: string;
  aborted?: boolean;
}

export async function cmdInit(opts: CliOptions): Promise<number> {
  const json = !!opts.json;
  const targetDir = path.resolve(opts.targetDir || process.cwd());
  const interactive = isInteractive() && !json;
  const steps: InitStep[] = [];
  const record: StepRecorder = (name, ok, detail, data) => {
    steps.push({ name, ok, detail, ...(data !== undefined ? { data } : {}) });
    if (!json) printLine(`${ok ? statusBadge(true) : statusBadge(false)} ${name.padEnd(10)} ${detail}`);
    return ok;
  };

  if (!json) {
    printLine(color.bold(`Craft AI Game Maker · 初始化 ${targetDir}`));
    printLine(color.dim("  登录 → 选/建项目 → 绑定目录 → 拉项目 → 装 dev kit → 写智能体规则 → 写 MCP 配置 → 基础验证"));
    printLine("");
  }

  // ---------- 1. 登录 ----------
  let cred = loadCredentials();
  let needLogin = !cred?.accessToken;
  if (!needLogin && opts.checkLogin !== false) {
    try {
      const who = await whoami({ apiBase: opts.apiBase });
      record("login", true, `已登录 ${who.user.username}（${who.user.role || "USER"}），令牌剩余 ${who.daysLeft ?? 0} 天`);
      cred = loadCredentials();
    } catch {
      needLogin = true;
    }
  }
  if (needLogin) {
    let username = opts.username;
    let password = opts.password;
    if ((!username || !password) && interactive) {
      username = username || (await ask("平台账号（用户名）："));
      password = password || (await askPassword("密码："));
    }
    if (!username || !password) {
      throw new Error("尚未登录：请传 --username 与 --password，或去掉 --json 在终端里交互输入");
    }
    const res = await login({ username, password, apiBase: opts.apiBase });
    cred = loadCredentials();
    record("login", true, `已登录 ${res.user.username}（${res.user.role || "USER"}），设备令牌 ${res.daysLeft} 天有效`);
  }
  if (!cred?.accessToken) throw new Error("登录状态丢失，请重新运行 maker login");
  if (opts.username === undefined && opts.password === undefined && json) {
    // --json 模式下不打印任何交互噪音
  }

  const { client, baseUrl } = authedClient({ apiBase: opts.apiBase });

  // ---------- 2. 选 / 建项目 ----------
  let projects = await client.listProjects();
  let project: Project | null = null;
  const wantNew = opts.new === true || opts.create === true;
  if (opts.projectId) {
    project = projects.find((p) => p.id === Number(opts.projectId)) || null;
    if (!project) throw new Error(`平台上找不到项目 #${opts.projectId}（或不属于当前账号）`);
  } else if (wantNew || projects.length === 0) {
    const name =
      (typeof opts.name === "string" && opts.name) ||
      (interactive ? await ask("新项目名称：", { defaultValue: path.basename(targetDir) || "my-game" }) : path.basename(targetDir) || "my-game");
    const genre = (typeof opts.genre === "string" && opts.genre) || undefined;
    project = await client.createProject({ name, engine: "three.js", genre });
    record("project", true, `已创建项目 #${project.id} ${project.name}（engine=three.js${genre ? `，genre=${genre}` : ""}）`);
    projects = await client.listProjects();
  } else if (interactive) {
    const choice = await selectOne<{ type: "existing"; p: Project } | { type: "new" }>(
      "选择要绑定的项目：",
      [...projects.map((p) => ({ type: "existing" as const, p })), { type: "new" as const }],
      {
        labelOf: (item) => (item.type === "new" ? "＋ 新建项目" : `#${item.p.id}  ${item.p.name}  [${item.p.status}]`),
      },
    );
    if (choice.type === "new") {
      const name = await ask("新项目名称：", { defaultValue: path.basename(targetDir) || "my-game" });
      project = await client.createProject({ name, engine: "three.js" });
      record("project", true, `已创建项目 #${project.id} ${project.name}`);
    } else {
      project = choice.p;
      record("project", true, `已选择项目 #${project.id} ${project.name}`);
    }
  } else {
    project = projects[0];
    record("project", true, `已使用最近更新的项目 #${project.id} ${project.name}（要选别的请传 --project-id，新建用 --new --name）`);
  }
  if (!project) throw new Error("未能确定要绑定的项目");

  // ---------- 3. 绑定本地目录 ----------
  const binding = loadBinding(targetDir);
  if (binding && binding.projectId !== project.id && binding.projectId !== Number(opts.projectId)) {
    // 目录已绑定别的项目：交互时确认，非交互时直接覆盖（用户显式 --project-id 或 --new 意图明确）
    if (interactive) {
      const answer = await ask(`该目录已绑定项目 #${binding.projectId}，改为绑定 #${project.id}？[y/N]`, { defaultValue: "n" });
      if (!/^y(es)?$/i.test(answer)) {
        record("bind", false, `保持原绑定 #${binding.projectId}，已中止`);
        return finishInit(steps, json, { targetDir, projectId: binding.projectId, aborted: true });
      }
    }
  }
  saveBinding(targetDir, {
    projectId: project.id,
    projectName: project.name,
    apiBase: baseUrl,
    category: opts.category || binding?.category || null,
  });
  record("bind", true, `已绑定 ${targetDir} → 项目 #${project.id}（${path.join(targetDir, ".craft-ai-game", "project.json")}）`);

  // ---------- 4. 拉项目（已有产物才拉）----------
  let pulled: Awaited<ReturnType<typeof pullProject>> | null = null;
  if (!opts.noPull) {
    const src = await fetchProjectSource(client, project.id);
    if (src.files.length) {
      pulled = await pullProject({ projectId: project.id, targetDir, apiBase: opts.apiBase, bind: true });
      record("pull", true, `已拉取最近产物 #${pulled.artifact?.id}（${pulled.written.length} 个文件）到本地`);
    } else {
      record("pull", true, `项目 #${project.id} 还没有产物，跳过拉取（下一步装 dev kit 起一个新工程）`);
    }
  } else {
    record("pull", true, "已按 --no-pull 跳过");
  }

  // ---------- 5. 装 dev kit（目录里没有源码时）----------
  const hasSource = fs.existsSync(path.join(targetDir, "src"));
  if (!opts.noInstall) {
    if (pulled && pulled.written.length) {
      record("devkit", true, "目录里已有项目源码（来自平台产物），只补齐 dev kit 元信息，不覆盖已有文件");
      installDevkitTo(targetDir, { force: false, projectName: project.name });
    } else if (hasSource) {
      record("devkit", true, "目录里已有 src 源码，只补齐 dev kit 元信息，不覆盖已有文件");
      installDevkitTo(targetDir, { force: false, projectName: project.name });
    } else {
      const res = installDevkitTo(targetDir, { force: false, projectName: project.name });
      record("devkit", true, `已安装 dev kit ${res.devkitVersion}：新建 ${res.installed.length} 个文件（${res.installed.join(", ")}）`);
    }
  } else {
    record("devkit", true, "已按 --no-install 跳过");
  }

  // ---------- 5.5 智能体规则（AGENTS.md + 接入智能体的原生规则文件） ----------
  const ides: string[] = opts.ide ? parseIdeList(opts.ide) : interactive ? ["cursor", "claude"] : [];
  if (!opts.noAgents) {
    const agentsRes = writeAgentRules(targetDir, { ides, projectName: project.name });
    record(
      "agents",
      true,
      `已写入智能体规则（平台约束 + 开发发布流程）：${agentsRes.written.map((w) => w.file).join("、")}`,
    );
  } else {
    record("agents", true, "已按 --no-agents 跳过");
  }

  // ---------- 6. 写 MCP 配置 ----------
  if (ides.length) {
    const written = [];
    for (const ide of ides) {
      written.push(...writeIdeConfig(ide, { targetDir, scope: opts.global ? "global" : "project", apiBase: opts.apiBase, binPath: resolveBinPath() }));
    }
    record("mcp", true, `已写入 MCP 配置：${written.map((w) => `${w.ide}→${w.file}`).join("；")}`);
  } else {
    record("mcp", true, "未指定 IDE，跳过 MCP 配置（之后可运行 maker mcp install --ide cursor,claude,codex,kimi,codebuddy）");
  }

  // ---------- 7. 基础验证 ----------
  let verification: unknown = null;
  if (!opts.noVerify) {
    // 7a. 本地工程校验 + 预编译
    const local = await validateProject({ targetDir, compile: true });
    if (local.ok) {
      record(
        "validate",
        true,
        `本地校验通过：${local.files} 个文件 / ${local.totalChars} 字符，入口 ${local.entry}${local.build ? `，预编译 ${formatBytes(local.build.bundleBytes)}` : ""}`,
      );
    } else {
      record("validate", false, `本地校验未通过（见下方错误）`);
      if (!json) for (const e of local.errors) printLine(color.bad(`    - ${e}`));
      verification = { local };
    }
    // 7b. 平台可达 + 可发布标签检查（只读）
    try {
      const cat = await resolveCategory(client, opts.category || undefined);
      record("platform", true, `平台可达；可发布标签：${cat}`);
    } catch (err: any) {
      record("platform", false, `平台检查失败：${err.message}`);
    }
    // 7c. MCP 握手自检（配置了 IDE 才跑）
    if (ides.length) {
      try {
        const { verifyMcp } = await import("./verify.js");
        const v = await verifyMcp({ ides, targetDir });
        record("mcp-verify", v.ok, v.ok ? `MCP 握手通过，tools/list 返回 ${v.tools.length} 个工具` : `MCP 自检失败：${v.errors.join("；")}`);
      } catch (err: any) {
        record("mcp-verify", false, `MCP 自检异常：${err.message}`);
      }
    }
  } else {
    record("validate", true, "已按 --no-verify 跳过基础验证");
  }
  void verification;

  return finishInit(steps, json, { targetDir, projectId: project.id, projectName: project.name, baseUrl });
}

function finishInit(steps: InitStep[], json: boolean, extra: InitExtra): number {
  const ok = steps.every((s) => s.ok);
  const result = { ok, steps, ...extra };
  if (json) {
    printJson(result);
    return ok ? 0 : 1;
  }
  printLine("");
  if (ok) {
    printLine(`${statusBadge(true)} 初始化完成。下一步：`);
    printLine(`  1. 用编辑器的 AI 助手（已接入 MCP）或直接改 ${path.join(extra.targetDir || "", "src")} 下的代码`);
    printLine(`  2. ${color.bold("maker validate")} 本地校验，${color.bold("maker publish")} 上传构建并提交审核`);
    printLine(`  3. ${color.bold("maker preview")} 打印预览地址，${color.bold("maker doctor")} 随时体检`);
  } else {
    printLine(`${statusBadge(false)} 初始化完成但有待处理项（见上方 ✗ 行）。修正后运行 maker doctor 复查。`);
  }
  if (extra.aborted) printLine(color.warn("  已按你的选择中止，本地绑定保持原样。"));
  return ok ? 0 : 1;
}
