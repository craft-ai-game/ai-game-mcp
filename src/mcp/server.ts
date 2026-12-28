// MCP stdio server：通过 `maker mcp serve` 启动，注册标准套件的 6 个工具。
// 注意：stdout 只能输出 JSON-RPC 消息（stdout 是 MCP 传输通道），所有日志必须写 stderr。
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readPackageMeta } from "../meta.js";
import {
  toolListProjects,
  toolPullProject,
  toolGetDevkit,
  toolValidateArtifact,
  toolPublishProject,
  toolGetStatus,
} from "./tools.js";

export function buildServer(): McpServer {
  const pkg = readPackageMeta();
  const server = new McpServer(
    { name: "craft-ai-game-maker", version: pkg.version },
    {
      instructions:
        "Craft AI Game 本地开发 MCP：列出/拉取平台项目、获取 dev kit 与产物约束、校验本地工程、上传构建并提交发布、查询发布状态。未登录时先让用户在终端运行 maker login。",
    },
  );

  const targetDirSchema = z.string().optional().describe("本地工程目录（绝对路径）；缺省为 MCP 进程当前目录");
  const apiBaseSchema = z.string().optional().describe("平台网关地址，缺省读取凭证或 CRAFT_AI_GAME_API_BASE");

  server.registerTool(
    "list_projects",
    {
      title: "列出平台项目",
      description: "列出当前登录账号在 Craft AI Game 平台上的项目（含发布状态）。",
      inputSchema: { api_base: apiBaseSchema },
    },
    async (args) => toolListProjects(args) as any,
  );

  server.registerTool(
    "pull_project",
    {
      title: "拉取项目源码",
      description: "把平台上某项目最近一次产物的源码文件树拉取到本地工程目录，并写入 .craft-ai-game/project.json 绑定。",
      inputSchema: {
        project_id: z.number().int().positive().optional().describe("平台项目 ID；缺省读取本地绑定"),
        target_dir: targetDirSchema,
        api_base: apiBaseSchema,
      },
    },
    async (args) => toolPullProject(args) as any,
  );

  server.registerTool(
    "get_devkit",
    {
      title: "获取 dev kit",
      description:
        "返回 dev kit 模板工程（src/main.ts、three 示例玩法、README、tsconfig）与产物约束清单（文件数、体积、后缀、入口、外部依赖）。默认只读；install=true 时会写入 target_dir（不覆盖已存在文件，force=true 才覆盖）。",
      inputSchema: {
        target_dir: targetDirSchema,
        install: z.boolean().optional().describe("是否把 dev kit 写入 target_dir"),
        force: z.boolean().optional().describe("install=true 时是否覆盖已存在的同名文件"),
      },
    },
    async (args) => toolGetDevkit(args) as any,
  );

  server.registerTool(
    "validate_artifact",
    {
      title: "校验本地工程",
      description:
        "按平台编译器同一套规则校验本地工程：文件数 ≤60、单文件 ≤256KB、总量 ≤2MB、后缀白名单、路径安全、入口探测、仅允许 three 外部依赖，并本地 esbuild 预编译一次。",
      inputSchema: {
        target_dir: targetDirSchema,
        entry: z.string().optional().describe("显式指定打包入口（默认自动探测 src/main.ts）"),
        compile: z.boolean().optional().describe("是否本地预编译（默认 true）"),
      },
    },
    async (args) => toolValidateArtifact(args) as any,
  );

  server.registerTool(
    "publish_project",
    {
      title: "上传并发布项目",
      description:
        "校验本地工程 → 上传源码到平台编译 → 检查构建 SUCCESS → 以指定 category 提交发布审核。失败时返回失败步骤（validate/upload/build/category/publish）与原因。",
      inputSchema: {
        project_id: z.number().int().positive().optional().describe("平台项目 ID；缺省读取本地绑定"),
        target_dir: targetDirSchema,
        category: z.string().max(32).optional().describe("发布主标签（对应启用中的岛屿，如 pet）；缺省自动选唯一可选项"),
        title: z.string().max(120).optional().describe("产物标题，默认 maker-cli"),
        entry: z.string().optional().describe("显式打包入口"),
        api_base: apiBaseSchema,
      },
    },
    async (args) => toolPublishProject(args) as any,
  );

  server.registerTool(
    "get_status",
    {
      title: "查询本地开发状态",
      description: "检查登录令牌、网关连通性、目录绑定、本地工程约束、dev kit 版本，以及平台上的项目与发布状态。",
      inputSchema: {
        target_dir: targetDirSchema,
        project_id: z.number().int().positive().optional().describe("要查询的平台项目 ID；缺省读取本地绑定"),
        api_base: apiBaseSchema,
      },
    },
    async (args) => toolGetStatus(args) as any,
  );

  return server;
}

export async function serveStdio(): Promise<void> {
  const server = buildServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
