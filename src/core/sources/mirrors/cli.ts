import { execFile } from "node:child_process";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import { isFile } from "./shared";

const execFileAsync = promisify(execFile);

export interface CliRunOptions {
  home: string;
  env?: Record<string, string | undefined>;
  extraCandidates?: string[];
  timeoutMs?: number;
}

function defaultBinDirs(home: string): string[] {
  if (process.platform === "win32") {
    return [
      join(home, ".local", "bin"),
      join(home, ".grok", "bin"),
      join(home, ".minimax-code"),
      join(home, "AppData", "Roaming", "npm"),
    ];
  }
  return [
    join(home, ".local", "bin"),
    join(home, ".grok", "bin"),
    join(home, ".minimax-code", "bin"),
    join(home, ".npm-global", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
}

function augmentedPath(home: string): string {
  const existing = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const seen = new Set(existing);
  const merged = [...existing];
  for (const dir of defaultBinDirs(home)) {
    if (!seen.has(dir)) {
      seen.add(dir);
      merged.push(dir);
    }
  }
  return merged.join(delimiter);
}

/**
 * 解析官方 CLI 可执行文件。
 * GUI 进程（Finder / Dock 启动的 Electron）常常继承不到 shell 里的 PATH，
 * 因此优先检查明确的候选路径与常见安装目录，再回退到 PATH。
 */
export async function resolveCli(tool: string, home: string, extraCandidates: string[] = []): Promise<string> {
  const ext = process.platform === "win32" ? ".cmd" : "";
  const candidates = [
    ...extraCandidates,
    ...defaultBinDirs(home).map((dir) => join(dir, `${tool}${ext}`)),
    ...(process.platform === "win32" ? defaultBinDirs(home).map((dir) => join(dir, `${tool}.exe`)) : []),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (await isFile(candidate)) return candidate;
  }
  return tool;
}

/**
 * 从 CLI stdout 中提取 JSON：
 * 1) 整段就是 JSON；
 * 2) 某一行（逆序）是 JSON（部分 CLI 会在前面输出日志或警告）；
 * 3) 从第一个 `{` 或 `[` 开始尝试解析。
 */
export function parseJsonPayload(stdout: string): unknown | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    // ignore
  }
  const lines = trimmed.split(/\r?\n/).reverse();
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith("{") && !line.startsWith("[")) continue;
    try {
      return JSON.parse(line);
    } catch {
      // ignore
    }
  }
  const objAt = trimmed.indexOf("{");
  const arrAt = trimmed.indexOf("[");
  const starts = [objAt, arrAt].filter((i) => i >= 0);
  if (!starts.length) return null;
  const start = Math.min(...starts);
  try {
    return JSON.parse(trimmed.slice(start));
  } catch {
    return null;
  }
}

export async function runCli(tool: string, args: string[], opts: CliRunOptions): Promise<string | null> {
  try {
    const bin = await resolveCli(tool, opts.home, opts.extraCandidates);
    const { stdout } = await execFileAsync(bin, args, {
      env: {
        ...process.env,
        HOME: opts.home,
        USERPROFILE: opts.home,
        PATH: augmentedPath(opts.home),
        RUST_BACKTRACE: "0",
        RUST_LIB_BACKTRACE: "0",
        ...opts.env,
      },
      timeout: opts.timeoutMs ?? 20_000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  } catch {
    return null;
  }
}

export async function runJson<T = unknown>(tool: string, args: string[], opts: CliRunOptions): Promise<T | null> {
  const stdout = await runCli(tool, args, opts);
  if (stdout == null) return null;
  return parseJsonPayload(stdout) as T | null;
}
