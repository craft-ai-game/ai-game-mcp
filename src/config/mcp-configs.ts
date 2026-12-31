// MCP 配置生成：把「怎么启动 craft-ai-game 的 MCP 服务」写进各 AI 编辑器的配置文件。
// 配置里只写启动命令，不写任何令牌（令牌在 ~/.craft-ai-game/credentials.json，由 maker 自己读）。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const IDE_ALIASES: Record<string, string> = {
  cursor: "cursor",
  "claude-code": "claude",
  claude: "claude",
  "claude-code-cli": "claude",
  codex: "codex",
  vscode: "vscode",
  "vscode-insiders": "vscode",
  windsurf: "windsurf",
  trae: "trae",
  // 国产智能体
  kimi: "kimi",
  "kimi-code": "kimi",
  kimicode: "kimi",
  minimax: "minimax",
  "minimax-code": "minimax",
  mcode: "minimax",
  codebuddy: "codebuddy",
  "codebuddy-code": "codebuddy",
  qoder: "qoder",
  qodercli: "qoder",
  zcode: "zcode",
  "zai-code": "zcode",
  deepseek: "deepseek",
  dsh: "deepseek",
  "deepseek-harness": "deepseek",
  workbuddy: "workbuddy",
  // 国际主流 CLI
  gemini: "gemini",
  "gemini-cli": "gemini",
  opencode: "opencode",
  copilot: "copilot",
  "copilot-cli": "copilot",
};

// 国产：kimi(Kimi Code) / minimax(MiniMax Code) / codebuddy(CodeBuddy Code) / qoder(Qoder CLI) /
//       zcode(ZCode·智谱) / deepseek(DeepSeek Harness) / workbuddy(WorkBuddy)
// 国际：gemini(Gemini CLI) / opencode(OpenCode) / copilot(Copilot CLI)
export const SUPPORTED_IDES = [
  "cursor",
  "claude",
  "codex",
  "vscode",
  "windsurf",
  "trae",
  "kimi",
  "minimax",
  "codebuddy",
  "qoder",
  "zcode",
  "deepseek",
  "workbuddy",
  "gemini",
  "opencode",
  "copilot",
];

export const SERVER_NAME = "craft-ai-game";

export type IdeName = string;

export interface IdeTarget {
  file: string;
  format: "json-mcpServers" | "json-vscode" | "toml-codex" | "json-zcode" | "json-opencode" | "yaml-dsh";
}

export interface IdeTargetOptions {
  targetDir: string;
  home?: string;
  scope?: string;
}

export interface ServerCommand {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface ServerEntry {
  type?: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export interface WriteIdeOptions {
  targetDir: string;
  home?: string;
  scope?: string;
  apiBase?: string;
  binPath?: string;
  serverName?: string;
}

export interface WriteIdeResult {
  ide: string;
  file: string;
  action: "created" | "updated" | "unchanged";
  serverName: string;
  entry: ServerEntry;
}

/** 解析 `--ide codex,cursor,claude` / `--ide all`。 */
export function parseIdeList(input: string | string[] | null | undefined): string[] {
  const raw = Array.isArray(input) ? input.join(",") : String(input ?? "").trim();
  if (!raw) return [];
  const parts = raw.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    if (part === "all") {
      for (const ide of SUPPORTED_IDES) if (!out.includes(ide)) out.push(ide);
      continue;
    }
    const mapped = IDE_ALIASES[part];
    if (!mapped) {
      throw new Error(`不支持的 IDE/客户端：${part}（可选：${SUPPORTED_IDES.join(", ")}，或 all）`);
    }
    if (!out.includes(mapped)) out.push(mapped);
  }
  return out;
}

/**
 * 每个 IDE 的配置位置与格式。
 * scope=project 写进工程目录（可提交/可共享），scope=global 写进用户主目录（对本机所有工程生效）。
 */
export function ideTargets(ide: string, { targetDir, home = os.homedir(), scope = "project" }: IdeTargetOptions): IdeTarget[] {
  switch (ide) {
    case "cursor":
      return scope === "global"
        ? [{ file: path.join(home, ".cursor", "mcp.json"), format: "json-mcpServers" }]
        : [{ file: path.join(targetDir, ".cursor", "mcp.json"), format: "json-mcpServers" }];
    case "claude":
      // Claude Code：工程级 .mcp.json + 用户级 ~/.claude.json 的 mcpServers 都是合法位置；
      // 这里统一写工程级 .mcp.json（--scope global 时写 ~/.claude.json）
      return scope === "global"
        ? [{ file: path.join(home, ".claude.json"), format: "json-mcpServers" }]
        : [{ file: path.join(targetDir, ".mcp.json"), format: "json-mcpServers" }];
    case "codex":
      // Codex CLI：TOML，[mcp_servers.<name>]
      return scope === "global"
        ? [{ file: path.join(home, ".codex", "config.toml"), format: "toml-codex" }]
        : [{ file: path.join(targetDir, ".codex", "config.toml"), format: "toml-codex" }];
    case "vscode":
      return [{ file: path.join(targetDir, ".vscode", "mcp.json"), format: "json-vscode" }];
    case "windsurf":
      return [{ file: path.join(home, ".codeium", "windsurf", "mcp_config.json"), format: "json-mcpServers" }];
    case "trae":
      return [{ file: path.join(targetDir, ".trae", "mcp.json"), format: "json-mcpServers" }];
    case "kimi":
      // Kimi Code CLI（月之暗面）：用户级 ~/.kimi/mcp.json（kimi mcp add 的落点），工程级 .kimi/mcp.json
      return scope === "global"
        ? [{ file: path.join(home, ".kimi", "mcp.json"), format: "json-mcpServers" }]
        : [{ file: path.join(targetDir, ".kimi", "mcp.json"), format: "json-mcpServers" }];
    case "minimax":
      // MiniMax Code：用户级 ~/.minimax/mcp.json，工程级沿用通用 .mcp.json（官方支持工作区 .mcp.json）
      return scope === "global"
        ? [{ file: path.join(home, ".minimax", "mcp.json"), format: "json-mcpServers" }]
        : [{ file: path.join(targetDir, ".mcp.json"), format: "json-mcpServers" }];
    case "codebuddy":
      // CodeBuddy Code（腾讯）：工程级 .mcp.json（官方推荐位置），用户级 ~/.codebuddy/.mcp.json
      return scope === "global"
        ? [{ file: path.join(home, ".codebuddy", ".mcp.json"), format: "json-mcpServers" }]
        : [{ file: path.join(targetDir, ".mcp.json"), format: "json-mcpServers" }];
    case "qoder":
      // Qoder CLI（阿里）：工程级 .mcp.json，用户级 ~/.qoder/settings.json（写 mcpServers 键）
      return scope === "global"
        ? [{ file: path.join(home, ".qoder", "settings.json"), format: "json-mcpServers" }]
        : [{ file: path.join(targetDir, ".mcp.json"), format: "json-mcpServers" }];
    case "zcode":
      // ZCode（智谱 z.ai）：原生配置 mcp.servers 嵌套键；工程级 .zcode/config.json，用户级 ~/.zcode/cli/config.json
      return scope === "global"
        ? [{ file: path.join(home, ".zcode", "cli", "config.json"), format: "json-zcode" }]
        : [{ file: path.join(targetDir, ".zcode", "config.json"), format: "json-zcode" }];
    case "deepseek":
      // DeepSeek Harness（DSH）：MCP 以 cordis.patch.yml 的 insert 补丁行配置
      return scope === "global"
        ? [{ file: path.join(home, ".dsh", "cordis.patch.yml"), format: "yaml-dsh" }]
        : [{ file: path.join(targetDir, ".dsh", "cordis.patch.yml"), format: "yaml-dsh" }];
    case "workbuddy":
      // WorkBuddy：统一用户级 ~/.workbuddy/mcp.json
      return [{ file: path.join(home, ".workbuddy", "mcp.json"), format: "json-mcpServers" }];
    case "gemini":
      // Gemini CLI：settings.json 里的 mcpServers 键；工程级 .gemini/settings.json，用户级 ~/.gemini/settings.json
      return scope === "global"
        ? [{ file: path.join(home, ".gemini", "settings.json"), format: "json-mcpServers" }]
        : [{ file: path.join(targetDir, ".gemini", "settings.json"), format: "json-mcpServers" }];
    case "opencode":
      // OpenCode：mcp 键（type/command 数组/environment）；工程级 opencode.json，用户级 ~/.config/opencode/opencode.json
      return scope === "global"
        ? [{ file: path.join(home, ".config", "opencode", "opencode.json"), format: "json-opencode" }]
        : [{ file: path.join(targetDir, "opencode.json"), format: "json-opencode" }];
    case "copilot":
      // GitHub Copilot CLI：工程级 .copilot/mcp-config.json，用户级 ~/.copilot/mcp-config.json
      return scope === "global"
        ? [{ file: path.join(home, ".copilot", "mcp-config.json"), format: "json-mcpServers" }]
        : [{ file: path.join(targetDir, ".copilot", "mcp-config.json"), format: "json-mcpServers" }];
    default:
      throw new Error(`不支持的 IDE/客户端：${ide}`);
  }
}

/** 启动命令：优先 npx 已发布的包；本机开发（CRAFT_AI_GAME_MAKER_BIN）可指向本地 bin。 */
export function serverCommand({ binPath, apiBase }: { binPath?: string; apiBase?: string } = {}): ServerCommand {
  const env: Record<string, string> = {};
  if (apiBase) env.CRAFT_AI_GAME_API_BASE = apiBase;
  if (binPath) {
    return { command: process.execPath, args: [binPath, "mcp", "serve"], env };
  }
  return { command: "npx", args: ["-y", "@craft-ai-game/maker", "mcp", "serve"], env };
}

function jsonEntry(ide: string, cmd: ServerCommand): ServerEntry {
  if (ide === "vscode") {
    return { type: "stdio", command: cmd.command, args: cmd.args, env: cmd.env };
  }
  // Cursor / Claude Code / Windsurf / Trae 通用 stdio 形状
  const entry: ServerEntry = { command: cmd.command, args: cmd.args };
  if (Object.keys(cmd.env).length) entry.env = cmd.env;
  return entry;
}

/** 把一个 IDE 目标写/合并配置，返回 { ide, file, action: "created"|"updated"|"unchanged", entry }。 */
export function writeIdeConfig(ide: string, { targetDir, home, scope, apiBase, binPath, serverName = SERVER_NAME }: WriteIdeOptions): WriteIdeResult[] {
  const targets = ideTargets(ide, { targetDir, home, scope });
  const results: WriteIdeResult[] = [];
  const cmd = serverCommand({ binPath, apiBase });
  for (const target of targets) {
    const before = fs.existsSync(target.file) ? fs.readFileSync(target.file, "utf8") : null;
    let after: string;
    if (target.format === "json-mcpServers" || target.format === "json-vscode") {
      after = mergeJson(before, serverName, jsonEntry(ide, cmd), target.format === "json-vscode");
    } else if (target.format === "json-zcode") {
      after = mergeZcodeJson(before, serverName, jsonEntry(ide, cmd));
    } else if (target.format === "json-opencode") {
      after = mergeOpenCodeJson(before, serverName, cmd);
    } else if (target.format === "yaml-dsh") {
      after = mergeDshYaml(before, serverName, cmd);
    } else {
      after = mergeCodexToml(before, serverName, cmd);
    }
    fs.mkdirSync(path.dirname(target.file), { recursive: true });
    fs.writeFileSync(target.file, after, "utf8");
    const action = before === null ? "created" : before === after ? "unchanged" : "updated";
    results.push({ ide, file: target.file, action, serverName, entry: jsonEntry(ide, cmd) });
  }
  return results;
}

export function mergeJson(before: string | null, serverName: string, entry: ServerEntry, vscodeShape = false): string {
  let doc: Record<string, any> = {};
  if (before && before.trim()) {
    try {
      doc = JSON.parse(before);
    } catch (err: any) {
      throw new Error(`现有配置不是合法 JSON，拒绝覆盖：${err.message}`);
    }
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
      throw new Error("现有配置顶层不是 JSON 对象，拒绝覆盖");
    }
  }
  const key = "mcpServers";
  if (!doc[key] || typeof doc[key] !== "object") doc[key] = {};
  const next: ServerEntry = vscodeShape ? { ...entry } : { ...entry };
  const existing = doc[key][serverName];
  if (JSON.stringify(existing) === JSON.stringify(next)) {
    return JSON.stringify(doc, null, 2) + "\n";
  }
  doc[key][serverName] = next;
  return JSON.stringify(doc, null, 2) + "\n";
}

/** ZCode 的 config.json：MCP 在嵌套键 mcp.servers 下，其余内容（providers 等）原样保留。 */
export function mergeZcodeJson(before: string | null, serverName: string, entry: ServerEntry): string {
  let doc: Record<string, any> = {};
  if (before && before.trim()) {
    try {
      doc = JSON.parse(before);
    } catch (err: any) {
      throw new Error(`现有配置不是合法 JSON，拒绝覆盖：${err.message}`);
    }
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
      throw new Error("现有配置顶层不是 JSON 对象，拒绝覆盖");
    }
  }
  if (!doc.mcp || typeof doc.mcp !== "object") doc.mcp = {};
  if (!doc.mcp.servers || typeof doc.mcp.servers !== "object") doc.mcp.servers = {};
  const existing = doc.mcp.servers[serverName];
  if (JSON.stringify(existing) === JSON.stringify(entry)) {
    return JSON.stringify(doc, null, 2) + "\n";
  }
  doc.mcp.servers[serverName] = entry;
  return JSON.stringify(doc, null, 2) + "\n";
}

/** OpenCode 的 opencode.json：mcp 键下是 { type: "local", command: [命令, ...参数], environment }。 */
export function mergeOpenCodeJson(before: string | null, serverName: string, cmd: ServerCommand): string {
  const entry: Record<string, unknown> = { type: "local", command: [cmd.command, ...cmd.args] };
  if (Object.keys(cmd.env || {}).length) entry.environment = { ...cmd.env };
  let doc: Record<string, any> = {};
  if (before && before.trim()) {
    try {
      doc = JSON.parse(before);
    } catch (err: any) {
      throw new Error(`现有配置不是合法 JSON，拒绝覆盖：${err.message}`);
    }
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
      throw new Error("现有配置顶层不是 JSON 对象，拒绝覆盖");
    }
  }
  if (!doc.mcp || typeof doc.mcp !== "object") doc.mcp = {};
  const existing = doc.mcp[serverName];
  if (JSON.stringify(existing) === JSON.stringify(entry)) {
    return JSON.stringify(doc, null, 2) + "\n";
  }
  doc.mcp[serverName] = entry;
  return JSON.stringify(doc, null, 2) + "\n";
}

/** DeepSeek Harness 的 cordis.patch.yml：每个 MCP 是一个 `- insert:` 补丁块，替换同名 serverName 的旧块，其余内容原样保留。 */
export function mergeDshYaml(before: string | null, serverName: string, cmd: ServerCommand): string {
  const block = [
    "- insert:",
    `  - id: mcp-${serverName}`,
    `    name: '@deepseek-ai/dsh-mcp-client'`,
    `    config:`,
    `      serverName: ${yamlScalar(serverName)}`,
    `      transport: stdio`,
    `      command: ${yamlScalar(cmd.command)}`,
    ...(cmd.args.length ? [`      args:`, ...cmd.args.map((a) => `        - ${yamlScalar(a)}`)] : [`      args: []`]),
    ...(Object.keys(cmd.env || {}).length
      ? [`      env:`, ...Object.entries(cmd.env).map(([k, v]) => `        ${yamlScalar(k)}: ${yamlScalar(v)}`)]
      : []),
  ].join("\n");

  const text = before || "";
  const lines = text.split(/\r?\n/);
  const marker = `serverName: ${serverName}`;
  const hit = lines.findIndex((l) => {
    const t = l.trim();
    return t === marker || t === `serverName: '${serverName}'` || t === `serverName: "${serverName}"`;
  });
  if (hit >= 0) {
    // 找到旧块边界：向上到最近的 `- insert:` 行，向下到下一个 `- insert:` 行或文件尾
    let start = hit;
    while (start > 0 && !/^\s*-\s+insert:\s*$/.test(lines[start])) start--;
    if (!/^\s*-\s+insert:\s*$/.test(lines[start])) start = hit;
    let end = start + 1;
    while (end < lines.length && !/^\s*-\s+insert:\s*$/.test(lines[end])) end++;
    while (end > start + 1 && lines[end - 1].trim() === "") end--;
    const next = [...lines.slice(0, start), ...block.split("\n"), ...lines.slice(end)].join("\n");
    return next.endsWith("\n") ? next : next + "\n";
  }
  const trimmed = text.replace(/\s+$/, "");
  return (trimmed ? trimmed + "\n\n" : "") + block + "\n";
}

/** YAML 标量：安全字面量原样输出，其余（含 - 开头、冒号、反斜杠路径等）单引号转义。 */
function yamlScalar(v: string): string {
  if (/^[A-Za-z0-9_][A-Za-z0-9_@./-]*$/.test(v)) return v;
  return `'${v.replace(/'/g, "''")}'`;
}

/** Codex 的 config.toml：只维护 [mcp_servers.<name>] 这一段，其余内容原样保留。 */
export function mergeCodexToml(before: string | null, serverName: string, cmd: ServerCommand): string {
  const text = before || "";
  const header = `[mcp_servers.${serverName}]`;
  const argsToml = `[${cmd.args.map((a) => JSON.stringify(a)).join(", ")}]`;
  const envLines = Object.entries(cmd.env || {})
    .map(([k, v]) => `${k} = ${JSON.stringify(v)}`)
    .join("\n");
  const block = [
    header,
    `command = ${JSON.stringify(cmd.command)}`,
    `args = ${argsToml}`,
    ...(envLines ? [`[mcp_servers.${serverName}.env]`, envLines] : []),
  ].join("\n");

  // 找到同名段并替换：一直吞到下一个「不属于本 server」的段头。
  // 本 server 自己的子表（如旧的 [mcp_servers.<name>.env]）要一起替换掉，否则旧 env 会残留，也和新的 env 段冲突。
  const lines = text.split(/\r?\n/);
  const ownSubTable = `[mcp_servers.${serverName}.`;
  const start = lines.findIndex((l) => l.trim() === header);
  if (start >= 0) {
    let end = start + 1;
    while (end < lines.length) {
      const trimmed = lines[end].trim();
      if (/^\s*\[/.test(lines[end]) && !trimmed.startsWith(ownSubTable)) break;
      end++;
    }
    // 去掉尾随空行，避免替换后留下多余空白
    while (end > start + 1 && lines[end - 1].trim() === "") end--;
    const next = [...lines.slice(0, start), ...block.split("\n"), ...lines.slice(end)].join("\n");
    return next.endsWith("\n") ? next : next + "\n";
  }
  const trimmed = text.replace(/\s+$/, "");
  return (trimmed ? trimmed + "\n\n" : "") + block + "\n";
}

export function readServerEntry(ide: string, { targetDir, home, scope }: IdeTargetOptions): { exists: boolean; file?: string; entry: unknown } {
  const target = ideTargets(ide, { targetDir, home, scope })[0];
  if (!target || !fs.existsSync(target.file)) return { exists: false, file: target?.file, entry: null };
  const raw = fs.readFileSync(target.file, "utf8");
  if (target.format === "toml-codex") {
    const ok = new RegExp(`^\\[mcp_servers\\.${SERVER_NAME}\\]`, "m").test(raw);
    return { exists: ok, file: target.file, entry: ok ? raw : null };
  }
  if (target.format === "yaml-dsh") {
    const ok = new RegExp(`serverName:\\s*['"]?${SERVER_NAME}['"]?\\s*$`, "m").test(raw);
    return { exists: ok, file: target.file, entry: ok ? raw : null };
  }
  try {
    const doc = JSON.parse(raw);
    const entry =
      target.format === "json-zcode"
        ? doc?.mcp?.servers?.[SERVER_NAME] ?? null
        : target.format === "json-opencode"
          ? doc?.mcp?.[SERVER_NAME] ?? null
          : doc?.mcpServers?.[SERVER_NAME] ?? null;
    return { exists: !!entry, file: target.file, entry };
  } catch {
    return { exists: false, file: target.file, entry: null };
  }
}
