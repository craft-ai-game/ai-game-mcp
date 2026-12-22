// 交互输入：只在 TTY 下提问；非交互环境（CI / 管道）直接报错并提示用参数。
import readline from "node:readline";

export function isInteractive(): boolean {
  return !!(process.stdin.isTTY && process.stdout.isTTY);
}

export async function ask(question: string, { defaultValue = "" }: { defaultValue?: string } = {}): Promise<string> {
  if (!isInteractive()) {
    throw new Error(`需要交互输入「${question}」，但当前不是终端：请用命令行参数（如 --username / --password / --project-id）传入`);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await new Promise<string>((resolve) => rl.question(defaultValue ? `${question}（${defaultValue}）` : question, resolve));
    const text = String(answer || "").trim();
    return text || defaultValue || "";
  } finally {
    rl.close();
  }
}

/** 读取密码：TTY 下用原始模式逐字符读，回显 *，不把明文打到屏幕上。 */
export async function askPassword(question: string): Promise<string> {
  if (!isInteractive()) {
    throw new Error(`需要交互输入「${question}」，但当前不是终端：请用 --password 传入`);
  }
  process.stdout.write(question);
  const stdin = process.stdin;
  return new Promise<string>((resolve, reject) => {
    const wasRaw = stdin.isRaw;
    if (stdin.setRawMode) stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let buf = "";
    let done = false;
    const finish = (err: Error | null, value?: string): void => {
      if (done) return;
      done = true;
      stdin.removeListener("data", onData);
      if (stdin.setRawMode) stdin.setRawMode(!!wasRaw);
      stdin.pause();
      if (err) reject(err);
      else resolve(value as string);
    };
    const onData = (chunk: string | Buffer): void => {
      for (const c of String(chunk)) {
        if (c === "\u0003") {
          process.stdout.write("\n");
          finish(new Error("已取消"));
          return;
        }
        if (c === "\r" || c === "\n") {
          process.stdout.write("\n");
          finish(null, buf);
          return;
        }
        if (c === "\u007f" || c === "\b") {
          if (buf.length) {
            buf = buf.slice(0, -1);
            process.stdout.write("\b \b");
          }
          continue;
        }
        buf += c;
        process.stdout.write("*");
      }
    };
    stdin.on("data", onData);
  });
}

/** 单选：列表 + 序号，回车取默认值。 */
export async function selectOne<T>(title: string, items: T[], { labelOf = (x: T) => String(x), defaultIndex = 0 }: { labelOf?: (item: T) => string; defaultIndex?: number } = {}): Promise<T> {
  if (!isInteractive()) {
    throw new Error(`需要交互选择「${title}」，但当前不是终端：请用命令行参数指定`);
  }
  process.stdout.write(`\n${title}\n`);
  items.forEach((item, i) => {
    process.stdout.write(`  ${i + 1}) ${labelOf(item)}${i === defaultIndex ? "  ← 默认" : ""}\n`);
  });
  const answer = await ask(`选择序号 [1-${items.length}]：`, { defaultValue: String(defaultIndex + 1) });
  const index = Number(answer) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= items.length) throw new Error(`无效的选择：${answer}`);
  return items[index];
}

export async function confirm(question: string, { defaultValue = true }: { defaultValue?: boolean } = {}): Promise<boolean> {
  if (!isInteractive()) return defaultValue;
  const answer = await ask(`${question} [${defaultValue ? "Y/n" : "y/N"}]：`, { defaultValue: defaultValue ? "y" : "n" });
  return /^y(es)?$/i.test(answer);
}
