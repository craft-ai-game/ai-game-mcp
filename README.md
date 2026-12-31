# Craft AI Game Maker · `@craft-ai-game/maker`

Craft AI Game 平台的**本地开发 CLI / MCP**：在你自己习惯的 AI 编辑器（Cursor / Claude Code / Codex / VS Code / Windsurf / Gemini CLI / OpenCode / Copilot CLI，以及 Trae、Kimi Code、MiniMax Code、CodeBuddy、Qoder、ZCode、DeepSeek Harness、WorkBuddy 等国产智能体）和本地模型里开发游戏，完成后一条命令校验、上传编译并提交发布。

- npm 包：`@craft-ai-game/maker`（bin 命令 `maker`，Node ≥ 18）
- 仓库：`craft-ai-game/ai-game-mcp`
- MCP 是**本地 stdio 服务**（`maker mcp serve`），由编辑器拉起；令牌只存在你本机 `~/.craft-ai-game/credentials.json`，不会写进任何 IDE 配置，也不会经平台服务端代理。

## 能力一览

| 能力 | 说明 |
|---|---|
| **本地开发 CLI / MCP** | `npx -y @craft-ai-game/maker init` 一条命令完成**登录、拉项目、装 dev kit、写 MCP 配置、基础验证** |
| **发布能力** | `maker publish`（或 MCP 工具 `publish_project`）：本地校验 → 上传源码触发平台编译 → 检查构建 `SUCCESS` → 提交发布审核（待审核） |
| **IDE 接入** | `maker mcp install --ide cursor,claude,codex,kimi,codebuddy`（或 `--ide all` 全部 16 个客户端），写入各编辑器 MCP 配置，只写启动命令不含令牌 |
| **MCP 标准套件** | `maker mcp serve` 注册 6 个工具：`list_projects` / `pull_project` / `get_devkit` / `validate_artifact` / `publish_project` / `get_status` |
| **自检与体检** | `maker mcp verify`（真实 MCP 握手 + tools/list + 一次只读调用）、`maker doctor`、`maker validate`（与平台编译器同一套规则） |
| **机器可读** | 所有命令支持 `--json`，输出统一 `{ ok, ... }`，退出码 `0` 成功 / `1` 失败 |

## 快速开始

不需要先安装，直接 npx：

```bash
# 在任意空目录里，一条命令完成初始化（交互式输入账号密码、选择/新建项目、选择 IDE）
npx -y @craft-ai-game/maker init --ide cursor,claude,codex

# 国产智能体一样一句话接入（Trae / Kimi Code / MiniMax Code / CodeBuddy / Qoder / ZCode / DeepSeek Harness / WorkBuddy）
npx -y @craft-ai-game/maker init --ide trae,kimi,codebuddy,qoder,zcode

# 改代码（src/main.ts 是入口），本地校验
npx -y @craft-ai-game/maker validate

# 发布：校验 → 上传编译 → 提交审核
npx -y @craft-ai-game/maker publish
```

也可以全局安装，之后直接用 `maker`：

```bash
npm i -g @craft-ai-game/maker
maker init --ide cursor,claude,codex
```

平台网关地址默认 `http://127.0.0.1:8080`，可用 `--api-base` 或环境变量 `CRAFT_AI_GAME_API_BASE` 指定（登录后再运行其他命令会沿用凭证里记录的地址）。

## `maker init` 做了什么

`maker init` 按顺序执行以下步骤，任何一步失败都会在该步标记 `✗` 并给出原因：

| 步骤（step） | 内容 | 跳过方式 |
|---|---|---|
| `login` | 已有凭证先校验（`GET /api/user/me`），无效或没有则用账号密码换 30 天设备令牌（`POST /api/user/auth/cli/token`），写入 `~/.craft-ai-game/credentials.json` | 已登录自动跳过 |
| `project` | `--project-id <id>` 选已有项目；`--new --name <名称>` 新建；都没有时交互选择，非交互默认取最近更新的项目（平台无项目则自动新建） | — |
| `bind` | 写 `<目录>/.craft-ai-game/project.json` 绑定项目；交互模式下目录已绑别的项目会先确认 | — |
| `pull` | 拉取该项目最近一次产物的源码写回目录；项目还没有产物则跳过（下一步装 dev kit 起新工程） | `--no-pull` |
| `devkit` | 目录没有源码时安装 dev kit 模板工程（`src/main.ts`、`src/game/Game.ts`、`package.json`、`tsconfig.json`、`README.md`）；已有源码时只补 `.craft-ai-game/devkit.json`，不覆盖已有文件 | `--no-install` |
| `mcp` | 按 `--ide` 写入各编辑器的 MCP 配置（`--global` 写用户级）；未指定 IDE 则跳过并提示 `maker mcp install` | 不传 `--ide` |
| `validate` | 本地按平台编译器规则校验并 esbuild 预编译一次 | `--no-verify` |
| `platform` | 只读检查平台可达与可发布标签（`GET /api/user/catalog/islands`） | `--no-verify` |
| `mcp-verify` | 用真实 MCP 客户端拉起 `maker mcp serve`，核对 tools/list 与一次只读调用（仅配置了 IDE 时） | `--no-verify` |

常用选项：

```bash
maker init --ide cursor,claude,codex          # 写工程级 MCP 配置
maker init --ide all --global                 # 写用户级配置（全部客户端；仅 vscode/trae/opencode 工程级生效）
maker init --new --name 我的小游戏             # 新建项目并绑定当前目录
maker init --project-id 154 --target-dir ./my-game
maker init --username alice --password '***' --json   # 非交互（CI / 脚本），输出结构化 JSON
```

`--json` 输出形状：

```json
{
  "ok": true,
  "steps": [{ "name": "login", "ok": true, "detail": "已登录 alice（DEVELOPER），令牌剩余 30 天" }],
  "targetDir": "/abs/path/my-game",
  "projectId": 154,
  "projectName": "我的小游戏",
  "baseUrl": "http://127.0.0.1:8080"
}
```

> 非交互（`--json` 且未登录）时必须传 `--username` / `--password`，否则报「尚未登录」并退出码 1。交互模式下若目录已绑定其他项目，会询问「该目录已绑定项目 #X，改为绑定 #Y？[y/N]」，回答否会中止并返回 `aborted: true`。

## 命令速查

```
maker login [--username u --password p] [--api-base url]   用户名密码换 30 天设备令牌
maker logout                                               清除本地设备令牌
maker whoami                                               查看当前登录账号与令牌有效期

maker init [--ide cursor,claude,codex,kimi,codebuddy] [--new --name 名称] [--project-id id] [--target-dir 目录]
maker doctor [--target-dir 目录]                            体检：令牌、网关、绑定、工程约束、dev kit、平台项目与发布状态

maker projects | ls                                        列出平台项目（含发布状态、当前目录绑定标记）
maker pull [--project-id id] [--target-dir 目录]           拉取最近产物源码并绑定目录
maker dev-kit install|update|info [--target-dir 目录] [--force]
maker validate | check [--target-dir 目录] [--entry 入口] [--no-compile]
maker preview [--project-id id] [--artifact-id id]         打印最近产物的预览地址（带令牌）

maker publish [--project-id id] [--category pet] [--title 标题] [--target-dir 目录]

maker mcp serve                                           启动 MCP stdio server
maker mcp install --ide cursor,claude,codex,kimi,codebuddy [--global]
                                                           写入 IDE MCP 配置（只写启动命令，不写令牌）
maker mcp verify [--ide all]                               MCP 握手自检（tools/list + 一次只读调用）
maker install --ide cursor,claude,codex,kimi,codebuddy     mcp install 的别名（默认 cursor,claude）
```

通用选项：`--json`、`--target-dir <目录>`（默认当前目录）、`--api-base <url>`、`-h, --help`、`-v, --version`。
`--flag value` 与 `--flag=value` 均可；`dev-kit` 可简写 `devkit`，`validate` 可简写 `check`，`projects` 可简写 `ls`。

几个常用组合：

```bash
maker login --username alice --password '***'
maker whoami
maker projects
maker pull --project-id 154
maker dev-kit install --target-dir ./my-game
maker validate --json
maker publish --category pet --title 我的小游戏
maker preview
maker doctor
```

说明：

- `maker login` 交互式会提示输入账号与密码；`--json` 或非 TTY 环境必须显式传 `--username` / `--password`。ADMIN 账号不允许签发 CLI 令牌（平台返回 403 `ADMIN_NOT_ALLOWED`），被禁用账号返回 403 `USER_DISABLED`。
- `maker preview` 优先取已发布产物，其次取最近一次产物；文本输出会带真实令牌的预览地址，并提示「token 参数是你的设备令牌，勿外传」。`--json` 里 `authUrl` 用 `<token>` 占位、`previewUrl` 不带令牌。
- `maker dev-kit install` 不覆盖已存在文件；`--force` 才会覆盖模板同名文件，已改过的源码需谨慎。安装会写 `.craft-ai-game/devkit.json`（dev kit 版本 + 约束清单）与 `.gitignore`。

## MCP 接入

### 1. 写配置

```bash
maker mcp install --ide cursor,claude,codex           # 工程级（默认），写进当前目录
maker mcp install --ide kimi,codebuddy,qoder,zcode    # 国产智能体：Kimi Code / CodeBuddy / Qoder / ZCode
maker mcp install --ide cursor,claude,codex --global  # 用户级，本机所有工程生效
maker mcp install --ide all                           # 全部 16 个客户端写入
```

服务名固定为 `craft-ai-game`。命令是幂等的：重复执行结果为 `unchanged`；写入已有 JSON 配置时只合并 `mcpServers.craft-ai-game`，不会动其他 server；已有文件不是合法 JSON 会拒绝覆盖并报错。Codex 的 `config.toml` 只维护 `[mcp_servers.craft-ai-game]` 段，DeepSeek Harness 的 `cordis.patch.yml` 只替换 `serverName: craft-ai-game` 的补丁块，其余内容原样保留。

| 客户端 | `--global` 不传（工程级） | `--global`（用户级） |
|---|---|---|
| `cursor` | `<工程>/.cursor/mcp.json` | `~/.cursor/mcp.json` |
| `claude`（别名 `claude-code`、`claude-code-cli`） | `<工程>/.mcp.json` | `~/.claude.json` |
| `codex` | `<工程>/.codex/config.toml` | `~/.codex/config.toml` |
| `vscode`（别名 `vscode-insiders`） | `<工程>/.vscode/mcp.json` | 仅工程级 |
| `windsurf` | `~/.codeium/windsurf/mcp_config.json`（始终用户级） | 同左 |
| `trae` | `<工程>/.trae/mcp.json` | 仅工程级 |
| `kimi`（别名 `kimi-code`、`kimicode`） | `<工程>/.kimi/mcp.json` | `~/.kimi/mcp.json` |
| `minimax`（别名 `minimax-code`、`mcode`） | `<工程>/.mcp.json` | `~/.minimax/mcp.json` |
| `codebuddy`（别名 `codebuddy-code`） | `<工程>/.mcp.json` | `~/.codebuddy/.mcp.json` |
| `qoder`（别名 `qodercli`） | `<工程>/.mcp.json` | `~/.qoder/settings.json`（合并 `mcpServers` 键） |
| `zcode`（别名 `zai-code`） | `<工程>/.zcode/config.json` | `~/.zcode/cli/config.json`（嵌套 `mcp.servers`） |
| `deepseek`（别名 `dsh`、`deepseek-harness`） | `<工程>/.dsh/cordis.patch.yml` | `~/.dsh/cordis.patch.yml` |
| `workbuddy` | `~/.workbuddy/mcp.json`（始终用户级） | 同左 |
| `gemini`（别名 `gemini-cli`） | `<工程>/.gemini/settings.json` | `~/.gemini/settings.json`（合并 `mcpServers` 键） |
| `opencode` | `<工程>/opencode.json` | `~/.config/opencode/opencode.json`（`mcp` 键 + `command` 数组） |
| `copilot`（别名 `copilot-cli`） | `<工程>/.copilot/mcp-config.json` | `~/.copilot/mcp-config.json` |

### 2. 写入的内容

JSON 客户端（Cursor / Claude / Kimi Code / MiniMax Code / CodeBuddy / Qoder / Gemini CLI / Copilot CLI / WorkBuddy / Windsurf / Trae）：

```json
{
  "mcpServers": {
    "craft-ai-game": {
      "command": "npx",
      "args": ["-y", "@craft-ai-game/maker", "mcp", "serve"],
      "env": { "CRAFT_AI_GAME_API_BASE": "http://127.0.0.1:8080" }
    }
  }
}
```

- VS Code 的条目会多一个 `"type": "stdio"`。
- `env.CRAFT_AI_GAME_API_BASE` 取 `--api-base` > 环境变量 > 已登录凭证记录的地址，都没有时省略 `env`。
- Codex 的 TOML 形状：

```toml
[mcp_servers.craft-ai-game]
command = "npx"
args = ["-y", "@craft-ai-game/maker", "mcp", "serve"]

[mcp_servers.craft-ai-game.env]
CRAFT_AI_GAME_API_BASE = "http://127.0.0.1:8080"
```

- ZCode（嵌套 `mcp.servers`）与 OpenCode（`mcp` 键 + `command` 数组）的形状：

```jsonc
// ZCode：.zcode/config.json / ~/.zcode/cli/config.json
{ "mcp": { "servers": { "craft-ai-game": { "command": "npx", "args": ["-y", "@craft-ai-game/maker", "mcp", "serve"] } } } }

// OpenCode：opencode.json / ~/.config/opencode/opencode.json
{ "mcp": { "craft-ai-game": { "type": "local", "command": ["npx", "-y", "@craft-ai-game/maker", "mcp", "serve"] } } }
```

- DeepSeek Harness（DSH）的 `cordis.patch.yml` 形状（stdio 一条补丁块）：

```yaml
- insert:
  - id: mcp-craft-ai-game
    name: '@deepseek-ai/dsh-mcp-client'
    config:
      serverName: craft-ai-game
      transport: stdio
      command: npx
      args:
        - '-y'
        - '@craft-ai-game/maker'
        - mcp
        - serve
```

- **本机开发态**：先 `npm run build`，再设置 `CRAFT_AI_GAME_MAKER_BIN=<仓库>/bin/maker.js` 后执行 `mcp install`，写入的条目是 `{"command":"<node 可执行文件>","args":["<bin/maker.js>","mcp","serve"]}`，指向本机正在改的代码而不是 npm 上的包。

### 3. MCP 工具（标准套件 6 个）

| 工具 | 标题 | 作用 | 参数 |
|---|---|---|---|
| `list_projects` | 列出平台项目 | 列出当前登录账号的项目（含发布状态） | `api_base?` |
| `pull_project` | 拉取项目源码 | 把某项目最近一次产物的源码拉回本地目录并写 `.craft-ai-game/project.json` 绑定 | `project_id?`（缺省读绑定）、`target_dir?`、`api_base?` |
| `get_devkit` | 获取 dev kit | 返回模板工程（5 个文件）与约束清单（12 项）；**默认只读**，`install=true` 才写入 `target_dir`（`force=true` 才覆盖） | `target_dir?`、`install?`、`force?` |
| `validate_artifact` | 校验本地工程 | 按平台编译器同一套规则校验本地工程并 esbuild 预编译一次 | `target_dir?`、`entry?`、`compile?`（默认 true） |
| `publish_project` | 上传并发布项目 | 校验 → 上传源码触发平台编译 → 检查 `status === "SUCCESS"` → 指定 `category` 提交审核；失败返回 `step`（`validate` / `upload` / `build` / `category` / `publish`）与原因 | `project_id?`、`target_dir?`、`category?`、`title?`、`entry?`、`api_base?` |
| `get_status` | 查询本地开发状态 | 检查令牌、网关连通性、目录绑定、本地工程约束、dev kit 版本、平台项目与发布状态 | `target_dir?`、`project_id?`、`api_base?` |

- 所有工具返回 `content[0].text`（格式化 JSON）与 `structuredContent`；失败时 `isError: true` 且 JSON 里 `ok: false` + `error`。
- `target_dir` 缺省为 MCP 进程当前目录（编辑器拉起时通常是工程根目录）。
- `maker` 的 stdio server **stdout 只输出 JSON-RPC**，日志一律走 stderr，不影响协议通道。

### 4. 自检

```bash
maker mcp verify                 # 起真实 MCP 客户端：握手 → tools/list（须为 6 个）→ 调一次 get_devkit
maker mcp verify --ide all       # 额外核对各 IDE 的配置文件里是否有 craft-ai-game 条目
```

通过时输出「MCP 握手自检通过：tools/list 返回 6 个工具（示例调用 get_devkit 返回 5 个模板文件）」；失败退出码 1 并列出 errors。

## 产物约束（dev kit 规则）

本地常量在 `src/devkit/constraints.ts`，与平台编译器规则逐条对齐；本地校验只是提前把同样的错误说出来，**平台 precheck 是最终裁决方**。

| 约束 | 值 |
|---|---|
| 文件数 | ≤ 60 |
| 单文件 | ≤ 256KB（256 × 1024 字符） |
| 源码总量 | ≤ 2MB |
| 编译后 bundle | ≤ 8MB |
| 文件后缀白名单 | `.ts .tsx .js .jsx .mjs .cjs .json .css .html .glsl .vert .frag .txt .md` |
| 入口 | 依次探测 `src/main.ts`、`src/main.tsx`、`src/index.ts`、`src/index.tsx`、`src/main.js`、`src/main.jsx`、`index.ts`、`index.js`、`main.ts`（也可 `--entry` 显式指定） |
| 外部依赖 | 只允许 `three` 与 `three/*`（`import * as THREE from "three"`、`three/examples/jsm/...`） |
| 构建 | esbuild，ESM、browser、target es2020；`.glsl/.vert/.frag` 按 text 加载 |
| 宿主 | 预览页由宿主生成：提供 `<canvas id="game-canvas">` 与 three 0.170.0 的 import map，**不要自带 `index.html`**，也不要用 Node / 浏览器扩展 API |

本地扫描与上传时的忽略规则：

- **整目录忽略**：`node_modules/`、`.git/`、`dist/`、`build/`、`coverage/`、`.craft-ai-game/`、`.idea/`、`.vscode/`、`.cursor/`、`.trae/`、`.codex/`、`.turbo/`、`.next/`——所以 `.craft-ai-game/`、IDE 的 MCP 配置目录与 `node_modules` 都不会进源码包。
- **文件忽略**：锁文件（`package-lock.json`、`pnpm-lock.yaml`、`yarn.lock`、`bun.lockb`）、`.DS_Store`、`Thumbs.db`、所有 `.` 开头的隐藏文件（如 `.gitignore`）以及后缀不在白名单内的文件（如 `.png`）。
- 因此在模板工程里实际会被上传的是 `src/main.ts`、`src/game/Game.ts`、`package.json`、`tsconfig.json`、`README.md` 这 5 个白名单文件（`package.json` 只有本地开发用的 `devDependencies` / `scripts`，`private: true`，无运行时代码）。

## 发布流程

`maker publish` 与 MCP `publish_project` 走同一个函数，按 `step` 逐步推进，任何一步失败就停下并返回该步原因（文本输出「发布失败（步骤：xxx）」，`--json` 返回 `{ ok: false, step, error, ... }`，退出码 1）：

| step | 做什么 | 失败原因示例 |
|---|---|---|
| `validate` | 本地校验（文件数 / 体积 / 后缀 / 入口 / 依赖 / 预编译），不通过就不上传 | 校验错误清单见 `errors` / `errorsText` |
| `upload` | `POST /api/agent/artifacts` 上传源码并触发平台编译 | 平台返回 4xx/5xx，带 `status`、`code` |
| `build` | 平台编译结果检查：`status` 必须为 `SUCCESS`（编译失败平台仍返回 201，不能只看状态码） | `artifact.error` |
| `category` | 选发布标签：显式 `--category` > 启用中岛屿唯一可选项自动选 > 多个时要求 `--category` / 没有可发布岛屿报错 | 「存在多个可发布标签…」「平台没有启用中的发布岛屿…」 |
| `publish` | `POST /api/user/projects/{projectId}/publish {artifactId, category}` 提交审核 | 平台返回错误信息 |
| `done` | 成功：返回产物摘要、发布记录（状态 `待审核`）、`previewUrl`；目录尚未绑定时自动补绑定 | — |

`--title` 默认 `maker-cli`；`--category` 是对应启用中岛屿的分类键（如 `pet`）。发布审核通过后以该 `category` 上架到对应岛屿。

## 凭证与安全

- **设备令牌只存在本机** `~/.craft-ai-game/credentials.json`（目录 0700、文件 0600；Windows 上 mode 位不生效时仍尝试 `chmod`）。内容含 `accessToken`、`expiresAt`、`baseUrl`、`user`。
- 令牌有效期 **30 天**（平台 `POST /api/user/auth/cli/token` 签发，默认 2592000 秒 = 30 天）。过期或被吊销时命令提示「令牌可能已过期：运行 maker login 重新登录」，退出码 1。
- **IDE 的 MCP 配置文件里只有启动命令，没有任何令牌**；MCP server 进程启动后自己从凭证文件读取。
- 工程目录里只写非敏感的 `<工程>/.craft-ai-game/project.json`（projectId / projectName / apiBase / category / boundAt）与 `devkit.json`（版本 / 安装时间 / 约束清单）。
- `.craft-ai-game/`、`.cursor/`、`.trae/`、`.codex/` 等目录在上传扫描时被忽略，不会进源码包。
- 不要把凭证文件、令牌明文或带 `token=` 的预览地址提交到仓库或发到外部。
- 可用 `maker logout` 随时清除本地令牌；`CRAFT_AI_GAME_HOME` 可把凭证目录改到别处（测试隔离用）。

## 环境变量

| 变量 | 作用 | 默认 |
|---|---|---|
| `CRAFT_AI_GAME_API_BASE` | 平台网关地址（优先级：`--api-base` > 本变量 > 凭证记录地址 > 默认值） | `http://127.0.0.1:8080` |
| `CRAFT_AI_GAME_HOME` | 凭证 / 配置目录 | `~/.craft-ai-game` |
| `CRAFT_AI_GAME_MAKER_BIN` | 写 MCP 配置时指向本机 `bin/maker.js`（开发态；写成 `node <bin> mcp serve`） | 不设置，写 `npx -y @craft-ai-game/maker mcp serve` |
| `NO_COLOR` | 非 TTY 或设置该变量时关闭彩色输出 | 未设置 |

## 平台侧接口

CLI 与 MCP 全部经平台网关调用既有接口，没有新增私有通道：

| 用途 | 接口 |
|---|---|
| 换 CLI 设备令牌 | `POST /api/user/auth/cli/token`（`{username, password}` → `{accessToken, tokenType, expiresIn, user}`） |
| 当前用户 | `GET /api/user/me` |
| 项目 | `GET /api/user/projects`、`POST /api/user/projects` |
| 岛屿（发布标签） | `GET /api/user/catalog/islands` |
| 已发布记录 | `GET /api/user/me/published` |
| 提交发布 | `POST /api/user/projects/{projectId}/publish`（`{artifactId, category}`） |
| 上传并编译 | `POST /api/agent/artifacts`、`GET /api/agent/artifacts/latest?project_id=` |
| 预览 | `GET /api/agent/artifacts/{artifactId}/preview.html?token=<设备令牌>` |
| 平台 MCP 能力描述 | `GET /api/agent/mcp/status`（`ai-agent` 返回 `platform` 能力描述 + 可选自建 `MCP_SERVERS` 探测；不代理 MCP 协议） |

> CLI 当前没有独立的注册子命令：需要开发者账号时先通过平台网页注册（开发者渠道，`POST /api/user/auth/register?channel=developer` + `X-Register-Channel: developer`），再 `maker login`。

## 本地开发与测试

源码全部是 TypeScript（`src/**/*.ts`），`npm run build` 用 `tsc` 编译到 `dist/`，再由 `scripts/copy-assets.ts` 把 `src/devkit/template/`（非 TS 资产）拷到 `dist/devkit/template/`；`bin/maker.js` 只是入口壳，实际加载 `dist/cli/index.js`。`dist/` 是构建产物（已 gitignore），发布前由 `prepack` 自动重新构建。

```bash
npm install
npm run build            # tsc -p tsconfig.json && tsx scripts/copy-assets.ts
npm test                 # 先 build，再 node scripts/test.mjs（枚举 test/*.test.mjs 交给 node --test），共 114 个用例
node bin/maker.js --help
node bin/maker.js mcp verify   # 真实拉起 stdio server 做握手自检
```

> 改了 `src/` 下的代码后要重新 `npm run build`；测试直接 import `dist/` 下的编译产物，所以 `npm test` 会先自动 build 一次。`npm run validate` / `npm run mcp:serve` 同样走 `bin/maker.js`，也需要先 build。

测试覆盖：产物校验（22）、本地构建（12）、凭证存取（7）、MCP 配置生成（12）、工程读写（8）、服务层（25）、CLI 命令（11）、MCP 工具（7）、MCP 握手（4）、`init` 全流程（3）、版本号对齐（3）。测试用临时 `CRAFT_AI_GAME_HOME` 隔离凭证，用 `fetch` 桩模拟平台接口，不访问真实网关；输出通过 `setOutputSink` 捕获，不劫持 `process.stdout`。

```bash
npm run validate         # = node bin/maker.js validate（对当前目录）
npm run mcp:serve        # = node bin/maker.js mcp serve
```

## 发布到 npm（自动化）

发版全部交给 GitHub Actions：**本地只负责打 tag 并推送，CI 负责测试、`npm publish` 和创建 GitHub Release**。不要在本地直接 `npm publish`，否则会缺 provenance 签名，也容易漏测。

| 工作流 | 触发 | 做什么 |
|---|---|---|
| `.github/workflows/ci.yml` | push / PR 到 `main`、手动 | Node 18/20/22/24 矩阵：类型检查 + `npm test` + CLI 冒烟（`--version` / `mcp verify`）+ `npm pack` 装到干净目录试跑 |
| `.github/workflows/release.yml` | 推送 `v*` tag、手动（可 `dry_run`） | 校验 tag 与 `package.json` 版本一致 → 类型检查 + 测试 → `npm publish --access public --provenance` → 创建 GitHub Release |

### 首次发布（0.0.1，只做一次）

**为什么首发必须用令牌**：npm 的 Trusted Publisher 只能配置在**已存在**的包上，`@craft-ai-game/maker` 目前在 registry 上是 404（全新包），所以 0.0.1 用一次性令牌发布；发完之后才切到 OIDC，令牌即可删除。

当前状态（2026-12-28 实测，已推进到"只差令牌"）：

| 检查项 | 结果 |
|---|---|
| 包名占用 | `npm view @craft-ai-game/maker` → **404，未被占用**（全新包） |
| 仓库 Secret `NPM_TOKEN` | 已配置，**但令牌权限不对**（见下） |
| 令牌身份 | `npm whoami` → `hujinbin` |
| 组织权限 | `npm org ls craft-ai-game` → `hujinbin - owner` ✅ |
| 令牌实际作用域 | ❌ `permissions: [{"name":"org","action":"write"}]`、`scopes: [{"name":"craft-ai-game","type":"org"}]`、**`bypass_2fa: false`** |
| 发布结果 | ❌ `E404 Not Found - PUT https://registry.npmjs.org/@craft-ai-game%2fmaker` |
| `package.json` 版本 | `0.0.1`（尚未发布，registry 仍 404） |

**当前令牌为什么发不出去**：`npm token list --json` 显示这枚令牌只有**组织管理权限**（`org:write`），没有包的写权限；npm 对"无权访问的资源"统一返回 **404 而非 403**，所以报错看起来像"包不存在"，实际是令牌作用域不覆盖这个包。另外 `bypass_2fa: false`，即使有包权限也会被 2FA 拦截。

**操作顺序（务必按序）**：

1. **删掉旧令牌并重新生成**：https://www.npmjs.com/settings/~/tokens → 删掉 `cli` 那枚 → **Generate New Token** → **Granular Access Token**：
   - **Permissions**：`Read and write`（要含 publish，不要选 stage only）
   - **Select packages**：**All packages**（新包还不在列表里，选具体包必然 404）
   - **Bypass two-factor authentication**：**必须勾选**（CI 无法交互输入验证码）
   - **Organizations**：填 `craft-ai-game` 并选 **Read and write**（或留空；不要只给 org 权限而不给包权限）
   - 有效期默认最长 90 天，够用即可
   > 生成后可以自查：`npm token list --json` 应能看到 `permissions` 里有包相关的 write 项、且 `bypass_2fa: true`。
2. **更新仓库 Secret**：GitHub 仓库 → **Settings → Secrets and variables → Actions** → 编辑现有 `NPM_TOKEN`，把它换成新令牌（Repository secret，不是 Environment secret）。
3. **重新触发发布**（tag 已指向最新提交，无需改代码）：
   ```bash
   git tag -d v0.0.1 && git push origin :refs/tags/v0.0.1
   git tag v0.0.1 -m "0.0.1: 首次公开发布" && git push origin v0.0.1
   ```
   也可以在 **Actions → Release → Run workflow** 手动触发。
4. **验证**：
   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" https://registry.npmjs.org/@craft-ai-game%2Fmaker   # 200 = 已发布
   npm view @craft-ai-game/maker version
   npx -y @craft-ai-game/maker --version
   ```
5. **立即切到 OIDC**（首发成功后马上做）：
   - npmjs.com 打开包的 **Settings → Trusted publishing → GitHub Actions**：Org/user `craft-ai-game`、Repository `ai-game-mcp`、Workflow filename `release.yml`、勾选 **Allow npm publish**。
     > 新建的 Trusted Publisher 配置必须在 **2 天内**完成一次成功发布才会绑定生效，否则配置过期需删除重建。
   - 然后删掉仓库 Secret `NPM_TOKEN`，并把包的 **Publishing access** 改成 *Require two-factor authentication and disallow tokens*。

### 已修复的两个首发坑（排查记录）

| 现象 | 根因 | 修复 |
|---|---|---|
| `EUSAGE Provenance generation in GitHub Actions requires "write" access to the "id-token" permission` | `package.json` 的 `publishConfig.provenance: true` 会对**包括令牌发布在内**的所有发布强制生成 provenance | 移除 `publishConfig.provenance`；只在 OIDC 分支显式传 `--provenance`，令牌分支失败后自动降级为普通发布 |
| `E404 Not Found - PUT .../@craft-ai-game%2fmaker` | Granular token 只有 `org:write`，没有包写权限；且 `bypass_2fa: false` | 重新生成令牌：All packages + Bypass 2FA + Read and write |

> 提示：这两个报错都很有误导性。`E404` 在 npm 里既表示"资源不存在"，也表示"你无权访问"——令牌作用域不对时同样返回 404。`EUSAGE ... provenance` 则是因为 `publishConfig` 里的 `provenance: true` 是**全局生效**的，会覆盖掉"这次用令牌发布、不需要签名"的意图。

> 如果暂时不想配 CI，也可以在本地 `npm login` 后 `npm publish --access public` 发 0.0.1；但本地发布同样需要上面的令牌权限（All packages + Bypass 2FA），且与后续 CI 产物不是同一条构建链路，之后仍需按第 5 步配置 Trusted Publisher。推荐走 CI 路径。

> 你截图里 npm 顶部那条警告（*tokens that bypass 2FA are being restricted — account changes (Aug 2026) and direct publishing (Jan 2027)*）指的是：bypass-2FA 令牌从 2026-08 起**不能做账号/组织/包管理操作**，**直接发布能力要到 2027-01 才取消**。所以现在（2026-12）用 token 发 0.0.1 仍然可行，但 2027 年 1 月前必须完成到 OIDC 的迁移，第 5 步就是这件事。

### 一次性配置（正式版走 OIDC）

0.0.1 发布成功后，后续版本全部走 **npm Trusted Publishing（OIDC）**，仓库里不再放长期令牌：

1. npmjs.com 包页面 → **Settings → Trusted publishing**，添加 GitHub Actions：Org/user `craft-ai-game`、Repository `ai-game-mcp`、Workflow `release.yml`、勾选 *Allow npm publish*。
2. 删除仓库 Secret `NPM_TOKEN`，把 **Publishing access** 设为 *Require two-factor authentication and disallow tokens*。
3. `package.json` 的 `publishConfig` 已声明 `access: public` + `provenance: true`，无需手工加 `--access public`。

`release.yml` 的发布步骤会自动判断：**包不存在且没有令牌 → 明确报错并提示加 `NPM_TOKEN`**；**有令牌 → 用令牌发**；**包已存在且无令牌 → 走 OIDC**。所以首发之后即使忘了删 Secret 也能发，但建议按第 2 步删掉。

### 发版步骤

```bash
git checkout main && git pull

npm run release -- patch          # 修 bug / 小改动：0.0.1 -> 0.0.2
npm run release -- minor          # 新增命令或能力：0.0.1 -> 0.1.0
npm run release -- major          # 破坏性变更：0.0.1 -> 1.0.0
npm run release -- 0.2.0 --notes "支持 xxx"   # 指定版本号，notes 进提交信息
npm run release -- patch --dry-run           # 只跑校验和测试，不改任何东西
```

脚本（`scripts/release.mjs`）会依次：校验在 `main` 分支 → 工作区干净 → 已同步 `origin/main` → tag 未被占用 → 本地跑 `npm test` → `npm version` 改版本并提交 → 打 `v<版本>` tag → 推送分支与 tag。`npm version` 会先触发 `preversion` 里的 `--guard` 再校验一次，所以手滑在错误分支上 `npm version` 也会被拦住。

推送 tag 后到仓库 **Actions** 页看 `Release` 工作流；成功后可验证：

```bash
npx -y @craft-ai-game/maker@latest --version
```

### 手动兜底

CI 不可用时（例如 Actions 故障），本地直接发版：

```bash
npm login                        # 需要 @craft-ai-game 组织写权限
npm publish --access public      # prepack 会先自动 build
```

这种情况下没有 provenance 签名。另外 **不要手打 tag**：`release.yml` 会因 `tag 与 package.json 版本不一致` 直接失败，这正是防止发错版本的保护。

### 版本号唯一来源

`package.json` 的 `version` 是唯一真源：`src/meta.ts` 里的 `readPackageMeta()` 读它，`maker --version`、MCP server 的 `serverInfo` 都跟着走，**不要再在源码里硬编码版本号**。

### 目录结构

```
bin/maker.js                  CLI 入口壳（npx 可执行，加载 dist/cli/index.js）
scripts/copy-assets.ts        构建后拷贝非 TS 资产（dev kit 模板 → dist/devkit/template）
scripts/test.mjs              测试入口：枚举 test/*.test.mjs 交给 node --test（兼容 Node 18 无 glob）
scripts/release.mjs           一条命令发版：校验 → npm version → 打 tag → 推送（CI 接管 npm publish）
.github/workflows/ci.yml      push / PR：多 Node 版本测试 + 打包冒烟
.github/workflows/release.yml tag 触发：校验版本 → 测试 → npm publish（provenance）→ GitHub Release
tsconfig.json                 TypeScript 配置（NodeNext ESM、strict、rootDir=src、outDir=dist）
src/meta.ts                   读包根 package.json 的 name/version（版本号唯一来源）
src/cli/index.ts              命令表、帮助、统一错误出口
src/cli/args.ts               参数解析（--flag value / --flag=value / 短选项）
src/cli/prompt.ts             交互输入（账号、密码、单选）
src/cli/output.ts             文本 / JSON 输出、setOutputSink
src/cli/commands/             auth（login/logout/whoami）、init、project（projects/pull/dev-kit/validate/publish/preview/mcp/install/doctor）、verify（mcp verify）
src/api/platform.ts           PlatformClient（fetch + 超时 + PlatformError）
src/core/service.ts           业务动作层（CLI 与 MCP 共用同一批函数）
src/core/binding.ts           目录绑定 .craft-ai-game/project.json
src/config/paths.ts           ~/.craft-ai-game、API 地址解析、忽略目录
src/config/credentials.ts     凭证读写（0600）、daysLeft、令牌脱敏
src/config/mcp-configs.ts     6 个 IDE 的 MCP 配置位置 / 合并 / TOML
src/devkit/constraints.ts     产物约束清单（与平台编译器对齐）
src/devkit/validate.ts        约束校验 + 裸依赖检查
src/devkit/local-build.ts     本地 esbuild 预编译（虚拟文件系统插件）
src/devkit/project.ts         工程目录扫描 / 产物写回
src/devkit/install.ts         dev kit 安装与版本
src/devkit/template/          模板工程（src/main.ts、src/game/Game.ts、package.json、tsconfig.json、README.md）
src/mcp/server.ts             MCP stdio server，注册 6 工具
src/mcp/tools.ts              6 个工具的纯函数实现
src/types.ts                  公共类型（Project / Artifact / CliOptions 等）
test/                         单测（node --test，import dist/ 编译产物）
```

## 常见问题

| 现象 | 处理 |
|---|---|
| `尚未登录：请先运行 maker login（或 maker init）` | 运行 `maker login`，或 `maker init`（会先登录） |
| 平台返回 401 / 提示令牌可能已过期 | 令牌 30 天到期或已失效：`maker login` 重新签发 |
| 平台返回 403 `ADMIN_NOT_ALLOWED` | ADMIN 账号不能签发 CLI 令牌，请用 DEVELOPER 账号 |
| `未知命令：xxx` | `maker --help` 查看可用命令（没有 `register` 子命令，注册走平台网页） |
| `缺少项目 ID：请先 maker init / maker pull 绑定项目，或传 --project-id` | 在当前目录执行 `maker init` / `maker pull --project-id <id>`，或命令行显式传 `--project-id` |
| `没有指定 IDE` / `不支持的 IDE/客户端` | `--ide` 可选：`cursor,claude,codex,vscode,windsurf,trae,kimi,minimax,codebuddy,qoder,zcode,deepseek,workbuddy,gemini,opencode,copilot` 或 `all`（落点见「MCP 接入」表格） |
| `存在多个可发布标签（a, b），请用 --category 显式指定` | 加 `--category <分类键>` |
| MCP 客户端里工具调用报未登录 | 先在终端完成 `maker login`；IDE 拉起的是同一个本机凭证 |
| 改了代码但 MCP 客户端仍跑旧版 | `mcp install` 默认写 `npx -y @craft-ai-game/maker`，npx 会缓存包；本机开发可设 `CRAFT_AI_GAME_MAKER_BIN` 重新 `mcp install` 直连本地 `bin/maker.js` |
