import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { delimiter, extname, join, resolve, sep } from "node:path";
import {
  PLUGIN_AUTH_REQUIRED,
  PLUGIN_CLI_NAME,
  PLUGIN_CLI_NOT_INSTALLED,
  PLUGIN_IN_USE,
  PLUGIN_NEEDS_TERMINAL_CONFIRM,
  type PluginActionOutcome,
  type PluginApp,
  type PluginEntry,
} from "../../shared/plugins";
import { onCoreConfigured } from "../context";
import { homePath, managerHomePath } from "../paths";
import { parseJsonPayload } from "../sources/mirrors/cli";
import { isFile, readJsonc } from "../sources/mirrors/shared";

export const LIST_TIMEOUT = 90_000;
export const TOGGLE_TIMEOUT = 60_000;
export const NETWORK_TIMEOUT = 300_000;
export const MAX_SOURCE_LEN = 512;

export function pluginError(code: string, message: string): never {
  throw Object.assign(new Error(message), { code: `error.plugin.${code}`, params: { pluginCode: code } });
}

export function cliFailure(code: string, message: string): never {
  throw Object.assign(new Error(message), { code: `error.plugin`, params: { pluginCode: code }, pluginCode: code });
}

export function isNameSegment(segment: string): boolean {
  return (
    segment.length > 0 &&
    !segment.startsWith("-") &&
    !segment.includes("..") &&
    /^[a-zA-Z0-9._-]+$/.test(segment)
  );
}

export function validatePluginId(id: string): void {
  const at = id.indexOf("@");
  if (at <= 0 || id.indexOf("@", at + 1) !== -1) {
    throw Object.assign(new Error(`Invalid plugin id: ${id}`), { code: "error.plugin.invalidId" });
  }
  const name = id.slice(0, at);
  const market = id.slice(at + 1);
  if (!isNameSegment(name) || !isNameSegment(market)) {
    throw Object.assign(new Error(`Invalid plugin id: ${id}`), { code: "error.plugin.invalidId" });
  }
}

export function validateMarketplaceName(name: string): void {
  if (!isNameSegment(name)) {
    throw Object.assign(new Error(`Invalid marketplace name: ${name}`), { code: "error.plugin.invalidMarketplace" });
  }
}

export function validateMarketplaceSource(raw: string): string {
  const source = raw.trim();
  if (!source || source.length > MAX_SOURCE_LEN || source.startsWith("-") || /[\r\n\0]/.test(source)) {
    throw Object.assign(new Error("Invalid marketplace source"), { code: "error.plugin.invalidSource" });
  }
  return source;
}

export function splitId(id: string): [string, string] {
  const at = id.indexOf("@");
  if (at < 0) return [id, ""];
  return [id.slice(0, at), id.slice(at + 1)];
}

export function strField(obj: unknown, key: string): string | null {
  if (!obj || typeof obj !== "object") return null;
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === "string" && val.length > 0 ? val : null;
}

export function boolField(obj: unknown, key: string, fallback = false): boolean {
  if (!obj || typeof obj !== "object") return fallback;
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === "boolean" ? val : fallback;
}

export function makeEntry(partial: Partial<PluginEntry> & { id: string; name: string }): PluginEntry {
  return {
    marketplace: "",
    displayName: null,
    version: null,
    latestVersion: null,
    updateAvailable: false,
    description: null,
    category: null,
    installed: false,
    enabled: false,
    scope: null,
    projectPath: null,
    manageable: true,
    removable: true,
    installable: true,
    installedId: null,
    catalogId: null,
    installPath: null,
    icon: null,
    updatedAt: null,
    ...partial,
  };
}

interface ParsedSemver {
  core: number[];
  prerelease: string[];
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^[vV]/, "").split("+")[0];
  if (!cleaned) return null;
  const dash = cleaned.indexOf("-");
  const coreStr = dash >= 0 ? cleaned.slice(0, dash) : cleaned;
  const preStr = dash >= 0 ? cleaned.slice(dash + 1) : "";
  if (!/^\d+(?:\.\d+){1,3}$/.test(coreStr)) return null;
  const core = coreStr.split(".").map((n) => Number(n));
  if (core.some((n) => !Number.isSafeInteger(n))) return null;
  const prerelease = preStr ? preStr.split(".").filter(Boolean) : [];
  return { core, prerelease };
}

/**
 * 判断 `latest` 是否严格新于 `installed`（标准数值版本比较，含 `v` 前缀与 prerelease）。
 * 无法确定新旧关系（如一方为空或为非数值版本串）时保守返回 false，避免误报可更新。
 */
export function hasNewerVersion(installed: string | null | undefined, latest: string | null | undefined): boolean {
  if (!installed || !latest) return false;
  const a = installed.trim().replace(/^[vV]/, "");
  const b = latest.trim().replace(/^[vV]/, "");
  if (!a || !b || a === b) return false;

  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return false;

  const len = Math.max(pa.core.length, pb.core.length);
  for (let i = 0; i < len; i += 1) {
    const va = pa.core[i] ?? 0;
    const vb = pb.core[i] ?? 0;
    if (vb !== va) return vb > va;
  }

  // 主版本号相同：正式版高于预发布版
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return false;
  if (pa.prerelease.length > 0 && pb.prerelease.length === 0) return true;
  if (pa.prerelease.length === 0 && pb.prerelease.length > 0) return false;

  const preLen = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < preLen; i += 1) {
    const ia = pa.prerelease[i];
    const ib = pb.prerelease[i];
    if (ia === undefined) return true;
    if (ib === undefined) return false;
    if (ia === ib) continue;
    const na = /^\d+$/.test(ia) ? Number(ia) : null;
    const nb = /^\d+$/.test(ib) ? Number(ib) : null;
    if (na !== null && nb !== null) return nb > na;
    if (na !== null && nb === null) return true;
    if (na === null && nb !== null) return false;
    return ib > ia;
  }
  return false;
}

const HEX_SHA_RE = /^[0-9a-f]{7,40}$/i;

/**
 * 比较两个 git commit SHA（支持短 SHA 与完整 SHA 前缀匹配）；
 * 仅在双方都是合法 hex SHA 且彼此不互为前缀时返回 true。
 */
export function hasDifferentCommitSha(installedSha: string | null | undefined, latestSha: string | null | undefined): boolean {
  const a = installedSha?.trim().toLowerCase() ?? "";
  const b = latestSha?.trim().toLowerCase() ?? "";
  if (!HEX_SHA_RE.test(a) || !HEX_SHA_RE.test(b)) return false;
  return !a.startsWith(b) && !b.startsWith(a);
}

export interface ManifestInfo {
  name?: string | null;
  displayName?: string | null;
  version?: string | null;
  description?: string | null;
  category?: string | null;
  icon?: string | null;
}

export async function readManifestAny(dir: string, manifestDirs: string[]): Promise<ManifestInfo> {
  for (const sub of manifestDirs) {
    const file = sub ? join(dir, sub, "plugin.json") : join(dir, "plugin.json");
    const doc = await readJsonc(file);
    if (!doc) continue;
    const iface = doc.interface && typeof doc.interface === "object" ? doc.interface : null;
    return {
      name: strField(doc, "name"),
      displayName: strField(doc, "displayName") ?? strField(iface, "displayName"),
      version: strField(doc, "version"),
      description: strField(doc, "description") ?? strField(iface, "shortDescription"),
      category: strField(doc, "category") ?? strField(iface, "category"),
      icon:
        strField(iface, "logo") ??
        strField(doc, "logo") ??
        strField(doc, "icon") ??
        strField(iface, "composerIcon") ??
        strField(doc, "composerIcon"),
    };
  }
  return {};
}

const ICON_MIME: Record<string, string> = {
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
};

const ICON_FALLBACKS = [
  "assets/logo.png",
  "assets/logo.svg",
  "assets/logo.webp",
  "assets/app-icon.png",
  "assets/app-icon.svg",
  "assets/icon.png",
  "assets/icon.svg",
  "assets/icon.webp",
  "logo.png",
  "logo.svg",
  "logo.webp",
  "icon.png",
  "icon.svg",
  "icon.webp",
];

const MIME_TO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
  "image/jpeg": ".jpg",
  "image/x-icon": ".ico",
  "image/vnd.microsoft.icon": ".ico",
};

const MAX_ICON_BYTES = 2 * 1024 * 1024;
const iconDataCache = new Map<string, { mtimeMs: number; dataUrl: string | null }>();
const remoteIconMemCache = new Map<string, string | null>();
const remoteIconInflight = new Map<string, Promise<string | null>>();
onCoreConfigured(() => {
  iconDataCache.clear();
  remoteIconMemCache.clear();
  remoteIconInflight.clear();
});

function isUnsafeOrPlaceholderSvg(text: string): boolean {
  if (/<script\b|javascript:/i.test(text)) return true;
  // 过滤仅含纯白底 + 文字的占位图 SVG（缩小后看起来是一块白板）
  const hasText = /<text\b/i.test(text);
  const hasGraphic = /<(path|circle|ellipse|polygon|polyline|line|image)\b/i.test(text);
  return hasText && !hasGraphic;
}

export async function readLocalIconFile(baseDir: string, relPath: string): Promise<string | null> {
  const cleaned = relPath.trim();
  if (!cleaned || /^(https?:|data:|file:)/i.test(cleaned) || cleaned.includes("\0")) return null;
  const root = resolve(baseDir);
  const abs = resolve(root, cleaned);
  if (abs !== root && !abs.startsWith(root + sep)) return null;

  const mime = ICON_MIME[extname(abs).toLowerCase()];
  if (!mime) return null;

  const info = await stat(abs).catch(() => null);
  if (!info || !info.isFile() || info.size === 0 || info.size > MAX_ICON_BYTES) return null;

  const cached = iconDataCache.get(abs);
  if (cached && cached.mtimeMs === info.mtimeMs) return cached.dataUrl;

  try {
    const buf = await readFile(abs);
    if (mime === "image/svg+xml" && isUnsafeOrPlaceholderSvg(buf.toString("utf8"))) {
      iconDataCache.set(abs, { mtimeMs: info.mtimeMs, dataUrl: null });
      return null;
    }
    const dataUrl = `data:${mime};base64,${buf.toString("base64")}`;
    iconDataCache.set(abs, { mtimeMs: info.mtimeMs, dataUrl });
    return dataUrl;
  } catch {
    return null;
  }
}

/**
 * 从插件安装目录读取本地图标文件并转为 Data URL（严格限制在目录内、不发起外网请求）。
 */
export async function resolvePluginIcon(
  installPath: string | null | undefined,
  manifestIcon?: string | null,
): Promise<string | null> {
  if (!installPath) return null;
  const candidates = [
    ...(manifestIcon ? [manifestIcon] : []),
    ...ICON_FALLBACKS,
  ];
  for (const rel of candidates) {
    const url = await readLocalIconFile(installPath, rel);
    if (url) return url;
  }
  return null;
}

/**
 * 拉取 HTTPS 插件图标并持久化缓存到管理器数据目录的 `plugin-icons/` 下，转为 Data URL。
 * 首次拉取后本地命中，后续零网络请求。
 */
export async function resolveRemotePluginIcon(url: string | null | undefined): Promise<string | null> {
  const trimmed = url?.trim();
  if (!trimmed || !/^https:\/\//i.test(trimmed)) return null;
  if (remoteIconMemCache.has(trimmed)) return remoteIconMemCache.get(trimmed) ?? null;

  const inflight = remoteIconInflight.get(trimmed);
  if (inflight) return inflight;

  const task = (async (): Promise<string | null> => {
    const cacheDir = join(managerHomePath(), "plugin-icons");
    const hash = createHash("sha256").update(trimmed).digest("hex").slice(0, 24);

    // 先检查本地磁盘缓存
    for (const [ext, mime] of Object.entries(ICON_MIME)) {
      const file = join(cacheDir, `${hash}${ext}`);
      const info = await stat(file).catch(() => null);
      if (info?.isFile() && info.size > 0 && info.size <= MAX_ICON_BYTES) {
        try {
          const buf = await readFile(file);
          const dataUrl = `data:${mime};base64,${buf.toString("base64")}`;
          remoteIconMemCache.set(trimmed, dataUrl);
          return dataUrl;
        } catch {
          // continue
        }
      }
    }

    try {
      const resp = await fetch(trimmed, { signal: AbortSignal.timeout(8000) });
      if (!resp.ok) {
        remoteIconMemCache.set(trimmed, null);
        return null;
      }
      const rawType = (resp.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      const urlExt = extname(new URL(trimmed).pathname).toLowerCase();
      const mime = MIME_TO_EXT[rawType] ? rawType : ICON_MIME[urlExt];
      const ext = mime ? MIME_TO_EXT[mime] ?? urlExt : "";
      if (!mime || !ext) {
        remoteIconMemCache.set(trimmed, null);
        return null;
      }
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length === 0 || buf.length > MAX_ICON_BYTES) {
        remoteIconMemCache.set(trimmed, null);
        return null;
      }
      if (mime === "image/svg+xml" && isUnsafeOrPlaceholderSvg(buf.toString("utf8"))) {
        remoteIconMemCache.set(trimmed, null);
        return null;
      }
      await mkdir(cacheDir, { recursive: true });
      await writeFile(join(cacheDir, `${hash}${ext}`), buf).catch(() => undefined);
      const dataUrl = `data:${mime};base64,${buf.toString("base64")}`;
      remoteIconMemCache.set(trimmed, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  })().finally(() => {
    remoteIconInflight.delete(trimmed);
  });

  remoteIconInflight.set(trimmed, task);
  return task;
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

export async function resolveAppCli(app: PluginApp, home: string): Promise<string> {
  const tool = PLUGIN_CLI_NAME[app];
  const extra: string[] = [];
  if (app === "mcode") {
    const install = process.env.MCODE_INSTALL_DIR?.trim();
    if (install) extra.push(process.platform === "win32" ? join(install, "mcode.cmd") : join(install, "bin", "mcode"));
  }
  const ext = process.platform === "win32" ? ".cmd" : "";
  const candidates = [
    ...extra,
    ...defaultBinDirs(home).map((dir) => join(dir, `${tool}${ext}`)),
    ...(process.platform === "win32" ? defaultBinDirs(home).map((dir) => join(dir, `${tool}.exe`)) : []),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (await isFile(candidate)) return candidate;
  }
  return tool;
}

export function appCliEnv(app: PluginApp, home: string): Record<string, string> {
  const base: Record<string, string> = {
    HOME: home,
    USERPROFILE: home,
    PATH: augmentedPath(home),
    RUST_BACKTRACE: "0",
    RUST_LIB_BACKTRACE: "0",
  };
  if (app === "claude") base.CLAUDE_CONFIG_DIR = join(home, ".claude");
  else if (app === "codex") base.CODEX_HOME = join(home, ".codex");
  else if (app === "grokbuild") base.GROK_HOME = join(home, ".grok");
  else if (app === "pi") base.PI_CODING_AGENT_DIR = join(home, ".pi", "agent");
  else if (app === "openclaw") {
    base.OPENCLAW_STATE_DIR = join(home, ".openclaw");
    base.OPENCLAW_CONFIG_PATH = join(home, ".openclaw", "openclaw.json");
  } else if (app === "mcode") {
    base.MINIMAX_DATA_DIR = join(home, ".minimax");
  }
  return base;
}

export interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export async function execAppCli(app: PluginApp, args: string[], timeoutMs = LIST_TIMEOUT): Promise<CliResult> {
  const home = homePath();
  const bin = await resolveAppCli(app, home);
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      env: { ...process.env, ...appCliEnv(app, home) },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(Object.assign(new Error(`${PLUGIN_CLI_NAME[app]} timed out`), { code: "error.plugin" }));
    }, timeoutMs);

    child.stdout?.on("data", (chunk: Buffer | string) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer | string) => {
      stderr += chunk.toString();
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error.code === "ENOENT") {
        reject(Object.assign(new Error(PLUGIN_CLI_NOT_INSTALLED), { code: "error.plugin", pluginCode: PLUGIN_CLI_NOT_INSTALLED }));
      } else {
        reject(Object.assign(new Error(error.message), { code: "error.plugin" }));
      }
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode: code ?? 1, stdout, stderr });
    });
  });
}

export function failureDetail(out: CliResult): string {
  const raw = (out.stderr.trim() || out.stdout.trim() || `exit code ${out.exitCode}`)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("WARNING:"))
    .slice(0, 8)
    .join("\n");
  return raw.length > 800 ? `${raw.slice(0, 800)}…` : raw;
}

export function throwCliFailure(app: PluginApp, out: CliResult): never {
  const combined = `${out.stderr}\n${out.stdout}`;
  const lower = combined.toLowerCase();
  if (app === "claude" && (lower.includes("interactive") || lower.includes("confirm") || lower.includes("trust") || lower.includes("headershelper"))) {
    throw Object.assign(new Error(PLUGIN_NEEDS_TERMINAL_CONFIRM), { code: "error.plugin", pluginCode: PLUGIN_NEEDS_TERMINAL_CONFIRM });
  }
  if (app === "mcode" && (lower.includes("login") || lower.includes("auth") || lower.includes("unauthorized") || lower.includes("未登录"))) {
    throw Object.assign(new Error(PLUGIN_AUTH_REQUIRED), { code: "error.plugin", pluginCode: PLUGIN_AUTH_REQUIRED });
  }
  if (lower.includes("ebusy") || lower.includes("in use") || lower.includes("being used by another process")) {
    throw Object.assign(new Error(PLUGIN_IN_USE), { code: "error.plugin", pluginCode: PLUGIN_IN_USE });
  }
  throw Object.assign(new Error(failureDetail(out)), { code: "error.plugin" });
}

export async function runAppJson(app: PluginApp, args: string[], timeoutMs = LIST_TIMEOUT): Promise<unknown> {
  const out = await execAppCli(app, args, timeoutMs);
  if (out.exitCode !== 0) throwCliFailure(app, out);
  const parsed = parseJsonPayload(out.stdout);
  if (parsed === null) {
    throw Object.assign(new Error(`${PLUGIN_CLI_NAME[app]} returned invalid JSON`), { code: "error.plugin" });
  }
  return parsed;
}

export async function runSimpleAction(app: PluginApp, args: string[], timeoutMs = NETWORK_TIMEOUT): Promise<PluginActionOutcome> {
  const out = await execAppCli(app, args, timeoutMs);
  if (out.exitCode !== 0) throwCliFailure(app, out);
  const parsed = parseJsonPayload(out.stdout) as Record<string, unknown> | null;
  const message = parsed ? strField(parsed, "message") : out.stdout.trim() || null;
  const changed = parsed && typeof parsed.changed === "boolean" ? parsed.changed : true;
  return { changed, message };
}
