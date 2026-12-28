// `maker mcp verify`：用真正的 MCP 客户端起一个子进程 server 做握手 + tools/list + 一次只读调用，
// 确认「IDE 将来启动的这条命令」确实能跑通，而不是只看配置文件写没写。
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseIdeList, readServerEntry } from "../../config/mcp-configs.js";
import { readPackageMeta } from "../../meta.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// 源码在 src/cli/commands/、产物在 dist/cli/commands/，向上三级都是包根，bin/maker.js 是同一个入口壳。
const MAKER_BIN = path.resolve(HERE, "..", "..", "..", "bin", "maker.js");

export const EXPECTED_TOOLS = [
  "list_projects",
  "pull_project",
  "get_devkit",
  "validate_artifact",
  "publish_project",
  "get_status",
];

export interface McpToolRow {
  name: string;
  title: string | null;
  description: string | null;
  hasInputSchema: boolean;
}

export interface McpSample {
  isError: boolean;
  devkitVersion: string | null;
  templateFiles: number;
  constraintKeys: number;
}

export interface StdioVerifyResult {
  ok: boolean;
  tools: McpToolRow[];
  sample: McpSample | null;
  errors: string[];
  stderr: string;
}

export interface IdeCheck {
  ide: string;
  exists: boolean;
  file?: string;
  entry: unknown;
}

export interface McpVerifyResult {
  ok: boolean;
  tools: McpToolRow[];
  sample: McpSample | null;
  checks: IdeCheck[];
  handshake: { ok: boolean; stderr: string | null };
  errors: string[];
}

export interface VerifyStdioOptions {
  entry?: string;
  env?: Record<string, string | undefined>;
  cwd?: string;
  timeoutMs?: number;
}

export interface VerifyMcpOptions {
  ides?: string | string[];
  targetDir?: string;
  scope?: string;
  global?: boolean;
  cwd?: string;
}

/** 起 stdio server 做一次真实握手，返回工具清单与（可选的）一次调用结果。 */
export async function verifyStdioServer({ entry = MAKER_BIN, env = {}, cwd, timeoutMs = 15_000 }: VerifyStdioOptions = {}): Promise<StdioVerifyResult> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry, "mcp", "serve"],
    cwd,
    env: { ...(process.env as Record<string, string>), ...env } as Record<string, string>,
    stderr: "pipe",
  });
  const client = new Client({ name: "maker-verify", version: readPackageMeta().version });
  const errors: string[] = [];
  let stderrText = "";
  try {
    transport.stderr?.on?.("data", (chunk: unknown) => {
      stderrText += String(chunk);
    });
  } catch {
    /* ignore */
  }

  try {
    await withTimeout(client.connect(transport), timeoutMs, "MCP 握手超时");
    const listed = await withTimeout(client.listTools(), timeoutMs, "tools/list 超时");
    const tools: McpToolRow[] = (listed.tools || []).map((t) => ({
      name: t.name,
      title: t.title || null,
      description: t.description || null,
      hasInputSchema: !!t.inputSchema?.properties,
    }));
    const names = new Set(tools.map((t) => t.name));
    for (const expected of EXPECTED_TOOLS) {
      if (!names.has(expected)) errors.push(`缺少工具：${expected}`);
    }

    // 只读调用一次 get_devkit，确认工具真的能执行并返回结构化结果
    let sample: McpSample | null = null;
    try {
      const called: any = await withTimeout(client.callTool({ name: "get_devkit", arguments: {} }), timeoutMs, "callTool(get_devkit) 超时");
      const text = called?.content?.[0]?.text || "";
      const parsed = text ? JSON.parse(text) : null;
      sample = {
        isError: !!called?.isError,
        devkitVersion: parsed?.devkitVersion ?? null,
        templateFiles: Array.isArray(parsed?.template) ? parsed.template.length : 0,
        constraintKeys: Object.keys(parsed?.constraints || {}).length,
      };
      if (called?.isError) errors.push(`get_devkit 返回错误：${text.slice(0, 200)}`);
    } catch (err: any) {
      errors.push(`调用 get_devkit 失败：${err.message}`);
    }
    return { ok: errors.length === 0, tools, sample, errors, stderr: stderrText.slice(0, 800) };
  } catch (err: any) {
    errors.push(`${err.message}${stderrText ? `（server stderr：${stderrText.slice(0, 300)}）` : ""}`);
    return { ok: false, tools: [], sample: null, errors, stderr: stderrText.slice(0, 800) };
  } finally {
    try {
      await client.close();
    } catch {
      /* ignore */
    }
  }
}

/** 检查 IDE 配置里写的命令是否与预期一致，然后做一次握手自检。 */
export async function verifyMcp({ ides = "all", targetDir, scope, global = false, cwd }: VerifyMcpOptions = {}): Promise<McpVerifyResult> {
  const ideList = parseIdeList(ides);
  const checks: IdeCheck[] = ideList.map((ide) => ({ ide, ...(readServerEntry(ide, { targetDir: targetDir || "", scope: global ? "global" : scope || "project" }) as Omit<IdeCheck, "ide">) }));
  const handshake = await verifyStdioServer({ cwd: cwd || targetDir || undefined });
  const errors = [...handshake.errors];
  const missing = checks.filter((c) => !c.exists);
  for (const m of missing) errors.push(`${m.ide} 未找到 craft-ai-game 的 MCP 配置：${m.file}`);
  return {
    ok: errors.length === 0,
    tools: handshake.tools,
    sample: handshake.sample,
    checks,
    handshake: { ok: handshake.ok, stderr: handshake.stderr || null },
    errors,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
