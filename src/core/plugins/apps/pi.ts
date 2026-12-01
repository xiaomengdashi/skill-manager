import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { PluginActionOutcome, PluginEntry } from "../../../shared/plugins";
import { onCoreConfigured } from "../../context";
import { homePath } from "../../paths";
import { readJson } from "../../sources/mirrors/shared";
import {
  execAppCli,
  hasNewerVersion,
  LIST_TIMEOUT,
  makeEntry,
  MAX_SOURCE_LEN,
  NETWORK_TIMEOUT,
  strField,
  throwCliFailure,
} from "../shared";

const RESOURCE_KEYS = ["extensions", "skills", "prompts", "themes"] as const;
const STASH_KEY = "ccSwitchFilters";
const REGISTRY_SEARCH_URL = "https://registry.npmjs.org/-/v1/search";
const NPM_LATEST_TTL_MS = 5 * 60 * 1000;
const ANSI_RE = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;

/**
 * 解析 `pi list` 输出：
 * ```
 * User packages:
 *   npm:@scope/tools
 *     /home/me/.pi/agent/npm/node_modules/@scope/tools
 *   ./local-pkg (filtered)
 * ```
 */
export function parsePiListOutput(stdout: string): { source: string; dir: string | null }[] | null {
  const text = stdout.replace(ANSI_RE, "");
  let recognized = false;
  let inUser = false;
  const packages: { source: string; dir: string | null }[] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmedEnd = rawLine.trimEnd();
    const content = trimmedEnd.trimStart();
    if (!content) continue;
    const indent = trimmedEnd.length - content.length;

    if (indent === 0) {
      if (content === "User packages:") {
        recognized = true;
        inUser = true;
      } else if (content === "Project packages:" || content === "No packages installed.") {
        recognized = true;
        inUser = false;
      } else {
        inUser = false;
      }
      continue;
    }
    if (!inUser) continue;

    if (indent >= 4) {
      const last = packages.at(-1);
      if (last && last.dir === null) last.dir = content;
    } else {
      const source = content.endsWith(" (filtered)") ? content.slice(0, -" (filtered)".length) : content;
      packages.push({ source, dir: null });
    }
  }
  return recognized ? packages : null;
}

const npmLatestCache = new Map<string, { fetchedAt: number; version: string | null }>();
onCoreConfigured(() => {
  npmLatestCache.clear();
});

async function fetchNpmLatestVersion(pkgName: string): Promise<string | null> {
  const cached = npmLatestCache.get(pkgName);
  if (cached && Date.now() - cached.fetchedAt < NPM_LATEST_TTL_MS) return cached.version;
  try {
    const encoded = pkgName.startsWith("@") ? `@${encodeURIComponent(pkgName.slice(1))}` : encodeURIComponent(pkgName);
    const resp = await fetch(`https://registry.npmjs.org/${encoded}/latest`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4_000),
    });
    if (!resp.ok) return null;
    const doc = (await resp.json()) as Record<string, unknown>;
    const version = strField(doc, "version");
    npmLatestCache.set(pkgName, { fetchedAt: Date.now(), version });
    return version;
  } catch {
    return null;
  }
}

function npmPackageName(source: string): string | null {
  const trimmed = source.trim();
  if (!trimmed.toLowerCase().startsWith("npm:")) return null;
  const spec = trimmed.slice(4).trim();
  if (!spec) return null;
  if (spec.startsWith("@")) {
    const slash = spec.indexOf("/");
    if (slash < 1) return null;
    const ver = spec.indexOf("@", slash + 1);
    return ver < 0 ? spec : spec.slice(0, ver);
  }
  const ver = spec.indexOf("@");
  const name = ver < 0 ? spec : spec.slice(0, ver);
  return name || null;
}

function validatePiSource(source: string): void {
  if (!source || source.trim() !== source || source.length > MAX_SOURCE_LEN || /[\r\n\0]/.test(source)) {
    throw Object.assign(new Error(`Invalid plugin id: ${source}`), { code: "error.plugin.invalidId" });
  }
}

function canPassToCli(source: string): boolean {
  return !source.startsWith("-") && source !== "pi" && source !== "self" && /^[a-zA-Z0-9._:@/+-]+$/.test(source);
}

function isPackageDisabled(record: unknown): boolean {
  if (!record || typeof record !== "object") return false;
  const obj = record as Record<string, unknown>;
  return RESOURCE_KEYS.every((key) => Array.isArray(obj[key]) && (obj[key] as unknown[]).length === 0);
}

export async function listInstalled(): Promise<PluginEntry[]> {
  const agentDir = join(homePath(), ".pi", "agent");
  const settings = await readJson(join(agentDir, "settings.json"));
  const packagesRaw = Array.isArray(settings?.packages) ? (settings.packages as unknown[]) : [];
  const disabledSet = new Set<string>();
  for (const pkg of packagesRaw) {
    if (pkg && typeof pkg === "object" && typeof (pkg as { source?: unknown }).source === "string" && isPackageDisabled(pkg)) {
      disabledSet.add((pkg as { source: string }).source);
    }
  }

  const out = await execAppCli("pi", ["list"], LIST_TIMEOUT);
  if (out.exitCode !== 0) throwCliFailure("pi", out);
  const parsed = parsePiListOutput(out.stdout) ?? [];
  const pending = await Promise.all(
    parsed.map(async ({ source, dir }) => {
      const pkgJson = dir ? await readJson(join(dir, "package.json")) : null;
      const npmName = npmPackageName(source);
      const catalogId = npmName && `npm:${npmName}` !== source ? `npm:${npmName}` : null;
      const version = strField(pkgJson, "version");
      let latestVersion: string | null = null;
      let updateAvailable = false;
      if (npmName && version && canPassToCli(source)) {
        const remoteVer = await fetchNpmLatestVersion(npmName);
        if (hasNewerVersion(version, remoteVer)) {
          latestVersion = remoteVer;
          updateAvailable = true;
        }
      }
      return makeEntry({
        id: source,
        name: strField(pkgJson, "name") ?? npmName ?? source,
        marketplace: "",
        version,
        latestVersion,
        updateAvailable,
        description: strField(pkgJson, "description"),
        installed: true,
        enabled: !disabledSet.has(source),
        manageable: true,
        removable: true,
        installable: true,
        catalogId,
        installPath: dir,
      });
    }),
  );
  return pending;
}

export async function marketplaceRefresh(): Promise<PluginActionOutcome> {
  npmLatestCache.clear();
  return { changed: false, message: null };
}

export async function listCatalog(): Promise<PluginEntry[]> {
  const url = `${REGISTRY_SEARCH_URL}?text=${encodeURIComponent("keywords:pi-package")}&size=250`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!resp.ok) throw new Error(`npm search failed: ${resp.status}`);
  const data = (await resp.json()) as { objects?: { package?: Record<string, unknown> }[] };
  const objects = Array.isArray(data.objects) ? data.objects : [];
  const found: PluginEntry[] = [];
  for (const item of objects) {
    const pkg = item.package;
    const name = strField(pkg, "name");
    if (!name) continue;
    found.push(
      makeEntry({
        id: `npm:${name}`,
        name,
        marketplace: "npm",
        version: strField(pkg, "version"),
        description: strField(pkg, "description"),
        manageable: true,
        removable: true,
        installable: true,
      }),
    );
  }
  return found;
}

export async function install(id: string): Promise<PluginActionOutcome> {
  validatePiSource(id);
  if (!canPassToCli(id)) {
    throw new Error(`Run \`pi install ${id}\` in a terminal instead.`);
  }
  const out = await execAppCli("pi", ["install", id], NETWORK_TIMEOUT);
  if (out.exitCode !== 0) throwCliFailure("pi", out);
  return { changed: true, message: out.stdout.trim() || null };
}

export async function uninstall(id: string): Promise<PluginActionOutcome> {
  validatePiSource(id);
  if (!canPassToCli(id)) {
    // 本地/特殊来源直接从 settings.json 移除
    const settingsFile = join(homePath(), ".pi", "agent", "settings.json");
    const doc = (await readJson(settingsFile)) ?? {};
    const pkgs = Array.isArray(doc.packages) ? doc.packages : [];
    const next = pkgs.filter((item: unknown) => {
      if (typeof item === "string") return item !== id;
      if (item && typeof item === "object") return (item as { source?: unknown }).source !== id;
      return true;
    });
    if (next.length === pkgs.length) return { changed: false, message: null };
    doc.packages = next;
    await mkdir(dirname(settingsFile), { recursive: true });
    await writeFile(settingsFile, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
    return { changed: true, message: null };
  }
  const out = await execAppCli("pi", ["remove", id], NETWORK_TIMEOUT);
  if (out.exitCode !== 0) throwCliFailure("pi", out);
  return { changed: true, message: out.stdout.trim() || null };
}

export async function setEnabled(id: string, enabled: boolean): Promise<PluginActionOutcome> {
  validatePiSource(id);
  const settingsFile = join(homePath(), ".pi", "agent", "settings.json");
  const raw = await readFile(settingsFile, "utf8").catch(() => "{}");
  const doc = JSON.parse(raw) as Record<string, unknown>;
  const pkgs = Array.isArray(doc.packages) ? [...(doc.packages as unknown[])] : [];
  let changed = false;

  for (let i = 0; i < pkgs.length; i++) {
    const item = pkgs[i];
    const src = typeof item === "string" ? item : item && typeof item === "object" ? (item as { source?: unknown }).source : null;
    if (src !== id) continue;

    if (!enabled) {
      if (typeof item === "string") {
        pkgs[i] = { source: item, extensions: [], skills: [], prompts: [], themes: [] };
        changed = true;
      } else if (item && typeof item === "object" && !isPackageDisabled(item)) {
        const obj = { ...(item as Record<string, unknown>) };
        const stashed: Record<string, unknown> = {};
        for (const key of RESOURCE_KEYS) {
          if (key in obj) stashed[key] = obj[key];
          obj[key] = [];
        }
        if (Object.keys(stashed).length > 0) obj[STASH_KEY] = stashed;
        pkgs[i] = obj;
        changed = true;
      }
    } else if (item && typeof item === "object" && isPackageDisabled(item)) {
      const obj = { ...(item as Record<string, unknown>) };
      const stashed = obj[STASH_KEY] && typeof obj[STASH_KEY] === "object" ? (obj[STASH_KEY] as Record<string, unknown>) : null;
      delete obj[STASH_KEY];
      for (const key of RESOURCE_KEYS) delete obj[key];
      if (stashed) Object.assign(obj, stashed);
      const onlySource = Object.keys(obj).length === 1 && "source" in obj;
      pkgs[i] = onlySource ? obj.source : obj;
      changed = true;
    }
    break;
  }

  if (changed) {
    doc.packages = pkgs;
    await mkdir(dirname(settingsFile), { recursive: true });
    await writeFile(settingsFile, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  }
  return { changed, message: null };
}

export async function update(id: string): Promise<PluginActionOutcome> {
  validatePiSource(id);
  if (!canPassToCli(id)) {
    throw new Error(`Run \`pi update ${id}\` in a terminal instead.`);
  }
  const out = await execAppCli("pi", ["update", id], NETWORK_TIMEOUT);
  if (out.exitCode !== 0) throwCliFailure("pi", out);
  return { changed: true, message: out.stdout.trim() || null };
}
