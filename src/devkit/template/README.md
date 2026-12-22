# __PROJECT_NAME__

由 Craft AI Game Maker 生成的本地开发工程（dev kit）。用你习惯的 AI 工具 / 编辑器改代码，然后用 `maker` 校验、构建、发布。

## 目录

```
src/main.ts          入口：拿到宿主提供的 #game-canvas 并启动游戏
src/game/Game.ts     示例玩法（three.js 浮岛小宠物），替换成你自己的即可
package.json         仅供本地编辑器 / 类型提示，不会上传到平台
```

## 本地开发

```bash
npm install            # 首次安装依赖（仅供本地类型检查，three 由宿主 import map 提供）
npm run typecheck      # 可选：本地 TypeScript 检查
npm run build          # 可选：本地 esbuild 预览构建（产物写到 .craft-ai-game/local-bundle.js）
maker validate         # 用平台同一套规则校验工程（文件数 / 体积 / 后缀 / 入口 / 依赖）
maker publish          # 上传源码到平台编译，并提交审核
```

也可以让接入的 MCP 客户端直接调用：`validate_artifact` → `publish_project`。

## 必须遵守的约束（由平台编译器强制）

- 入口：`src/main.ts`（或 `src/main.tsx` / `src/index.ts` 等，见 `maker validate` 提示）
- 文件数 ≤ 60，单文件 ≤ 256KB，源码总量 ≤ 2MB，编译后 bundle ≤ 8MB
- 只允许 `three` 作为外部依赖（`import * as THREE from "three"`，子路径 `three/examples/jsm/...` 可用）
- 允许的文件后缀：`.ts .tsx .js .jsx .mjs .cjs .json .css .html .glsl .vert .frag .txt .md`
- 不要写 `index.html`：预览页由宿主生成，已提供 `<canvas id="game-canvas">`、import map 与运行时探针
- 不要调用 Node / 浏览器扩展 API；产物运行在沙箱 iframe 里
- 不要把任何凭证、令牌写进工程文件（`maker` 的凭证只存在 `~/.craft-ai-game/credentials.json`）

## 预览与发布

平台会为每次上传生成一个 `artifactId`，预览地址形如：

```
<API_BASE>/api/agent/artifacts/<artifactId>/preview.html?token=<你的令牌>
```

`maker publish` 成功后返回发布记录（状态 `待审核`），审核通过后以 `category` 对应的岛屿上架。
