// 输出：默认人读文本，--json 输出机器可读 JSON。所有命令共用同一出口，退出码由调用方决定。
const GREEN = (s: string): string => `\x1b[32m${s}\x1b[0m`;
const RED = (s: string): string => `\x1b[31m${s}\x1b[0m`;
const YELLOW = (s: string): string => `\x1b[33m${s}\x1b[0m`;
const DIM = (s: string): string => `\x1b[2m${s}\x1b[0m`;
const BOLD = (s: string): string => `\x1b[1m${s}\x1b[0m`;

const useColor = !!process.stdout.isTTY && !process.env.NO_COLOR;

function paint(fn: (s: string) => string, text: string): string {
  return useColor ? fn(text) : text;
}

export const color = {
  ok: (t: string): string => paint(GREEN, t),
  bad: (t: string): string => paint(RED, t),
  warn: (t: string): string => paint(YELLOW, t),
  dim: (t: string): string => paint(DIM, t),
  bold: (t: string): string => paint(BOLD, t),
};

export type OutputSink = (text: string) => void;

// 输出终点：默认写 stdout；单测可以临时换成内存收集器，避免劫持 process.stdout 影响测试报告器。
let sink: OutputSink = (text) => {
  process.stdout.write(text);
};

/** 替换输出终点，返回上一个终点（传空恢复默认 stdout）。 */
export function setOutputSink(fn?: OutputSink | null): OutputSink {
  const prev = sink;
  sink = typeof fn === "function" ? fn : (text) => {
    process.stdout.write(text);
  };
  return prev;
}

export function printJson(data: unknown): void {
  sink(JSON.stringify(data, null, 2) + "\n");
}

export function printLine(text = ""): void {
  sink(text + "\n");
}

export function printErrorJson(err: any): void {
  printJson({ ok: false, error: err?.message || String(err), code: err?.code || err?.name || "ERROR" });
}

export type LineFn<T> = string | ((result: T) => string);

/** 统一的命令结果出口：json 模式原样打印，文本模式打印 summary 行。 */
export function emit<T>(result: T, { json = false, lines = [] }: { json?: boolean; lines?: Array<LineFn<T>> } = {}): void {
  if (json) {
    printJson(result);
    return;
  }
  for (const line of lines) printLine(typeof line === "function" ? line(result) : line);
}

export function statusBadge(ok: boolean): string {
  return ok ? color.ok("✓") : color.bad("✗");
}

export function formatBytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return "-";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
