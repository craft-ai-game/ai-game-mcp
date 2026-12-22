#!/usr/bin/env node
// Craft AI Game Maker 命令行入口：npx -y @craft-ai-game/maker <命令>
// 说明：`mcp serve` 时 stdout 是 JSON-RPC 通道，本文件与所有依赖都不得向 stdout 打日志。
// 源码是 TypeScript（src/），构建后产物在 dist/，这里只是入口壳。
import { run } from "../dist/cli/index.js";

const code = await run(process.argv.slice(2));
process.exitCode = typeof code === "number" ? code : 0;
