// 轻量参数解析：支持 `--flag value`、`--flag=value`、布尔 flag、短横线别名，位置参数进 `_`。
// 不引第三方依赖：CLI 启动要快，且参数面很小。
import type { CliOptions } from "../types.js";

const BOOLEAN_FLAGS: Set<string> = new Set([
  "json",
  "help",
  "version",
  "force",
  "compile",
  "no-compile",
  "no-install",
  "no-pull",
  "no-verify",
  "no-agents",
  "interactive",
  "register",
  "global",
  "open",
]);

export function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--") {
      opts._.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith("--")) {
      const body = token.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        opts[camel(body.slice(0, eq))] = body.slice(eq + 1);
      } else if (BOOLEAN_FLAGS.has(body)) {
        opts[camel(body)] = true;
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith("-")) {
        opts[camel(body)] = argv[++i];
      } else {
        opts[camel(body)] = true;
      }
      continue;
    }
    if (token.startsWith("-") && token.length > 1) {
      // 短选项：-j / -h / -y
      const map: Record<string, string> = { j: "json", h: "help", v: "version", y: "yes" };
      const key = map[token.slice(1)] || token.slice(1);
      opts[key] = true;
      continue;
    }
    opts._.push(token);
  }
  return opts;
}

function camel(s: string): string {
  return s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

export function hasFlag(opts: CliOptions, name: string): boolean {
  return opts[name] === true;
}
