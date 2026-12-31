// CLI 入口：命令表 + 帮助 + 统一错误出口。
import { parseArgs } from "./args.js";
import { printLine, printJson, printErrorJson, color } from "./output.js";
import { PlatformError } from "../api/platform.js";
import { AuthRequiredError } from "../core/service.js";
import { readPackageMeta } from "../meta.js";
import type { CliOptions } from "../types.js";

const PKG = readPackageMeta();

/** 版本号直接取自包根 package.json，发版升版本后 `maker --version` 自动跟上。 */
export const VERSION = PKG.version;
export const PACKAGE_NAME = PKG.name;

const HELP = `Craft AI Game Maker · 本地开发 CLI / MCP

用法：
  maker <命令> [选项]

初始化与登录：
  login [--username u --password p] [--api-base url]   用户名密码换取 30 天设备令牌（存 ~/.craft-ai-game/credentials.json）
  logout                                                清除本地设备令牌
  whoami                                                查看当前登录账号与令牌有效期
  init [--ide cursor,claude,codex,kimi,codebuddy] [--new --name 名称] [--project-id id] [--target-dir 目录]
                                                        一条命令完成：登录 → 选/建项目 → 绑定目录 → 拉项目 → 装 dev kit → 写智能体规则 → 写 MCP 配置 → 基础验证
  agents [update] [--ide cursor,claude,codex] [--target-dir 目录]
                                                        写/更新智能体规则（AGENTS.md + Claude/Gemini/Cursor/Trae 等原生规则文件）
  doctor [--target-dir 目录]                            体检：令牌、网关、绑定、工程约束、dev kit、平台项目与发布状态

项目与开发：
  projects                                              列出平台项目（含发布状态）
  pull [--project-id id] [--target-dir 目录]            拉取最近产物源码并绑定目录
  dev-kit install|update|info [--target-dir 目录] [--force]
                                                        安装 / 更新 dev kit 模板工程
  validate [--target-dir 目录] [--entry 入口] [--no-compile]
                                                        按平台同一套规则校验工程并本地预编译
  preview [--project-id id] [--artifact-id id]          打印最近产物的预览地址（带令牌）

发布：
  publish [--project-id id] [--category pet] [--title 标题] [--target-dir 目录]
                                                        校验 → 上传源码触发平台编译 → 检查构建成功 → 提交发布审核

MCP：
  mcp serve                                             启动 MCP stdio server（供 Cursor / Claude Code / Codex 等启动）
  mcp install --ide cursor,claude,codex,kimi,codebuddy [--global]
                                                        写入各 IDE 的 MCP 配置（只写启动命令，不写令牌）
  mcp verify [--ide all]                                用真实 MCP 客户端做握手自检（tools/list + 一次只读调用）
  install --ide cursor,claude,codex,kimi,codebuddy       mcp install 的别名

通用选项：
  --json          输出机器可读 JSON（适合脚本 / AI 工具）
  --target-dir    指定本地工程目录（默认当前目录）
  --api-base      平台网关地址（默认 CRAFT_AI_GAME_API_BASE 或凭证里记录的地址或 http://127.0.0.1:8080）
  -h, --help      显示帮助
  -v, --version   显示版本

环境变量：
  CRAFT_AI_GAME_API_BASE    平台网关地址
  CRAFT_AI_GAME_HOME        凭证目录（默认 ~/.craft-ai-game）
  CRAFT_AI_GAME_MAKER_BIN   写 MCP 配置时指向本机 maker.js（开发态用；默认写 npx -y @craft-ai-game/maker）
  NO_COLOR                  关闭彩色输出
`;

export async function run(argv: string[] = process.argv.slice(2), { exit = true }: { exit?: boolean } = {}): Promise<number> {
  const opts = parseArgs(argv);
  const command = opts._[0];
  const json = !!opts.json;

  if (command === "version" || opts.version) {
    if (json) printJson({ ok: true, version: VERSION, name: PACKAGE_NAME });
    else printLine(`${PACKAGE_NAME} ${VERSION}`);
    return 0;
  }
  if (!command || command === "help" || opts.help) {
    printLine(HELP);
    return 0;
  }

  try {
    const code = await dispatch(command, opts);
    return code === null || code === undefined ? 0 : code;
  } catch (err: any) {
    if (json) {
      printErrorJson(err);
    } else if (err instanceof AuthRequiredError) {
      printLine(color.bad("✗") + " " + err.message);
    } else if (err instanceof PlatformError) {
      printLine(color.bad("✗ 平台返回错误") + `：${err.message}${err.status ? color.dim(`（HTTP ${err.status}${err.code ? ` / ${err.code}` : ""}）`) : ""}`);
      if (err.status === 401) printLine(color.warn("  令牌可能已过期：运行 maker login 重新登录"));
    } else {
      printLine(color.bad("✗") + " " + (err?.message || String(err)));
    }
    return 1;
  }
}

async function dispatch(command: string, opts: CliOptions): Promise<number | null | undefined> {
  switch (command) {
    case "login": {
      const { cmdLogin } = await import("./commands/auth.js");
      return cmdLogin(opts);
    }
    case "logout": {
      const { cmdLogout } = await import("./commands/auth.js");
      return cmdLogout(opts);
    }
    case "whoami": {
      const { cmdWhoami } = await import("./commands/auth.js");
      return cmdWhoami(opts);
    }
    case "init": {
      const { cmdInit } = await import("./commands/init.js");
      return cmdInit(opts);
    }
    case "projects":
    case "ls": {
      const { cmdProjects } = await import("./commands/project.js");
      return cmdProjects(opts);
    }
    case "pull": {
      const { cmdPull } = await import("./commands/project.js");
      return cmdPull(opts);
    }
    case "dev-kit":
    case "devkit": {
      const { cmdDevkit } = await import("./commands/project.js");
      return cmdDevkit(opts);
    }
    case "validate":
    case "check": {
      const { cmdValidate } = await import("./commands/project.js");
      return cmdValidate(opts);
    }
    case "publish": {
      const { cmdPublish } = await import("./commands/project.js");
      return cmdPublish(opts);
    }
    case "preview": {
      const { cmdPreview } = await import("./commands/project.js");
      return cmdPreview(opts);
    }
    case "install": {
      const { cmdInstall } = await import("./commands/project.js");
      return cmdInstall(opts);
    }
    case "agents": {
      const { cmdAgents } = await import("./commands/project.js");
      return cmdAgents(opts);
    }
    case "mcp": {
      const { cmdMcp } = await import("./commands/project.js");
      return cmdMcp(opts);
    }
    case "doctor": {
      const { cmdDoctor } = await import("./commands/project.js");
      return cmdDoctor(opts);
    }
    default:
      throw new Error(`未知命令：${command}。运行 maker --help 查看可用命令。`);
  }
}
