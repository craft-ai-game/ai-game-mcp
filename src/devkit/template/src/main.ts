import { startGame } from "./game/Game";

// 宿主预览页已经提供了 <canvas id="game-canvas"> 与 three 的 import map，
// 所以这里不做任何 DOM 创建，直接把 canvas 交给游戏入口即可。
const canvas = document.getElementById("game-canvas") as HTMLCanvasElement | null;

startGame(canvas);
