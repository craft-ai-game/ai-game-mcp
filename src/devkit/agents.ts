// 智能体规则文件生成：把平台约束与「生成 → 校验 → 发布」流程写进工程根的 AGENTS.md，
// 并按接入的智能体补写各自的原生规则文件（CLAUDE.md / GEMINI.md / .cursor/rules 等）。
// 参考 TapTap Maker 的 agents update：让编辑器里的 AI 一进来就读到平台规则，按规则生成与发布。
// 约束数值来自 CONSTRAINT_MANIFEST（与平台编译器逐条对齐），不要在这里写死第二份数字。
import path from "node:path";
import fs from "node:fs";
import { CONSTRAINT_MANIFEST, kb } from "./constraints.js";

const M = CONSTRAINT_MANIFEST;

export const AGENTS_FILE = "AGENTS.md";

/** 通用规则正文（AGENTS.md / 各原生规则文件共用）。 */
export function agentsRuleBody(projectName?: string): string {
  const suffixes = M.allowedSuffixes.join(" ");
  return `# Craft AI Game 开发规则${projectName ? `（${projectName}）` : ""}

你是在本机开发 Craft AI Game 平台 three.js 小游戏的 AI 助手。**生成、修改代码与发布前，必须遵守下面的规则**；规则与平台编译器逐条对齐，违反会导致发布失败。

## 1. 工程形态（平台编译器强制）

- 入口是 \`src/main.ts\`（或 \`src/main.tsx\` / \`src/index.ts\` 等）：宿主预览页已提供 \`<canvas id="${M.host.canvasId}">\` 与 three 的 import map，**禁止自建 index.html**、不要创建或替换宿主 DOM，直接拿 canvas 启动游戏。${M.host.note}
- 外部依赖**只允许 \`three\`**（\`import * as THREE from "three"\`，子路径 \`three/examples/jsm/...\` 可用）；其它 npm 包一律不装、不 import，需要的能力用 three / 原生 API 实现。
- 允许的文件后缀：\`${suffixes}\`；生成其它后缀的文件没有意义，还会被平台拒收。
- 体积上限：文件数 ≤ ${M.maxFiles}、单文件 ≤ ${kb(M.maxFileChars)}KB、源码总量 ≤ ${kb(M.maxTotalChars)}KB、编译后 bundle ≤ ${kb(M.maxBundleBytes)}KB；不要内嵌大体积资源，素材用程序生成（几何体 / Canvas 贴图 / shader）。
- 产物运行在沙箱 iframe 里：不要调用 Node API 与浏览器扩展能力；路径不允许以 \`/\` 开头或包含 \`..\`。
- 不要把任何凭证、令牌写进工程文件（maker 的凭证只存在 \`~/.craft-ai-game/credentials.json\`）。

## 2. 开发与发布流程（标准动作）

1. 玩法代码放 \`src/game/\`，入口通过 \`startGame(canvas)\` 启动；模板自带的示例 \`Game.ts\` 可以整体替换。
2. **每次改动后先本地校验**：\`maker validate\`（等价 MCP 工具 \`validate_artifact\`），按报错逐条修复到全部通过，才允许进入下一步。
3. 发布：\`maker publish --category <类目> --title <标题>\`（等价 MCP 工具 \`publish_project\`）；流程是 校验 → 上传源码触发平台编译 → 检查构建 SUCCESS → 提交审核（状态：待审核）。失败时按返回的 \`step\`（validate / upload / build / category / publish）与原因修复，不要盲目重试相同内容。
4. 预览：\`maker preview\` 打印带令牌的预览地址；令牌敏感，不要外传或写进代码、截图、日志。
5. 没改代码就不要重复提交发布；先改玩法再发布。

## 3. 可用的 MCP 工具（已写入编辑器 MCP 配置，服务名 craft-ai-game）

- \`list_projects\` 列平台项目 / \`pull_project\` 拉取最近产物 / \`get_devkit\` 读模板与约束 / \`validate_artifact\` 本地校验 / \`publish_project\` 发布 / \`get_status\` 查绑定与令牌状态。
- 约定：\`validate_artifact\` 未通过时**不要**调用 \`publish_project\`；发布失败先回到第 2 步修复校验；排查绑定 / 令牌问题用 \`get_status\`。

## 4. 其它约定

- 不要修改 \`.craft-ai-game/\` 目录（目录绑定与 dev kit 元信息，由 maker 维护）。
- 本文件由 \`maker agents\` 自动生成，请勿手工编辑；升级后运行 \`maker agents\` 可更新。
`;
}

/** 各智能体原生规则文件的额外落点（AGENTS.md 之外的）；不在表里的智能体读 AGENTS.md 即可。 */
export const NATIVE_RULE_FILES: Record<string, { file: string; wrap: (body: string) => string }> = {
  claude: { file: "CLAUDE.md", wrap: (body) => body },
  gemini: { file: "GEMINI.md", wrap: (body) => body },
  copilot: {
    file: path.join(".github", "copilot-instructions.md"),
    wrap: (body) => body,
  },
  cursor: {
    file: path.join(".cursor", "rules", "craft-ai-game.mdc"),
    wrap: (body) => `---\ndescription: Craft AI Game 平台规则（生成与发布约束）\nglobs:\nalwaysApply: true\n---\n\n${body}`,
  },
  trae: { file: path.join(".trae", "rules", "project_rules.md"), wrap: (body) => body },
  windsurf: { file: path.join(".windsurf", "rules", "craft-ai-game.md"), wrap: (body) => body },
  codebuddy: { file: path.join(".codebuddy", "rules", "craft-ai-game.md"), wrap: (body) => body },
};

export interface AgentRuleFile {
  ide: string;
  file: string;
  content: string;
}

/** 计算要写的规则文件清单：AGENTS.md 恒写；ides 里命中上表的智能体额外补原生规则文件。 */
export function agentRuleFiles({ ides = [], projectName }: { ides?: string[]; projectName?: string } = {}): AgentRuleFile[] {
  const body = agentsRuleBody(projectName);
  const out: AgentRuleFile[] = [{ ide: "*", file: AGENTS_FILE, content: body }];
  const list = ides.map((s) => String(s).toLowerCase());
  for (const [ide, spec] of Object.entries(NATIVE_RULE_FILES)) {
    if (list.includes(ide)) out.push({ ide, file: spec.file, content: spec.wrap(body) });
  }
  return out;
}

export interface WriteAgentRulesOptions {
  ides?: string[];
  projectName?: string;
}

export interface WriteAgentRulesEntry {
  ide: string;
  file: string;
  action: "created" | "updated" | "unchanged";
}

export interface WriteAgentRulesResult {
  targetDir: string;
  written: WriteAgentRulesEntry[];
}

/** 写/更新智能体规则文件（内容是生成物，始终覆盖；内容一致时不动，报 unchanged）。 */
export function writeAgentRules(targetDir: string, opts: WriteAgentRulesOptions = {}): WriteAgentRulesResult {
  const root = path.resolve(targetDir);
  const written: WriteAgentRulesEntry[] = [];
  for (const item of agentRuleFiles(opts)) {
    const abs = path.join(root, item.file);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const before = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
    fs.writeFileSync(abs, item.content, "utf8");
    written.push({ ide: item.ide, file: item.file, action: before === null ? "created" : before === item.content ? "unchanged" : "updated" });
  }
  return { targetDir: root, written };
}
