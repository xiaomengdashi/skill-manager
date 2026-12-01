import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  PLUGIN_UPDATE_NEEDS_REINSTALL,
  type PluginActionOutcome,
  type PluginEntry,
} from "../../../shared/plugins";
import { onCoreConfigured } from "../../context";
import { homePath } from "../../paths";
import { childDirs, readJson } from "../../sources/mirrors/shared";
import {
  boolField,
  execAppCli,
  hasNewerVersion,
  isNameSegment,
  LIST_TIMEOUT,
  makeEntry,
  NETWORK_TIMEOUT,
  readManifestAny,
  resolvePluginIcon,
  runAppJson,
  runSimpleAction,
  strField,
  throwCliFailure,
  TOGGLE_TIMEOUT,
  validatePluginId,
} from "../shared";

const OFFICIAL_MARKETPLACE = "antigravity-plugins-official";
const PARTNERS_MARKETPLACE = "antigravity-plugins-partners";
const OFFICIAL_CATALOG_URL = "https://www.gstatic.com/antigravity/plugins/marketplace.json";
const PARTNERS_CATALOG_URL = "https://www.gstatic.com/antigravity/plugins-partners/marketplace.json";
const MANIFEST_DIRS = ["", ".antigravity-plugin", ".gemini-plugin", ".claude-plugin"];
const NON_MARKETPLACE_SOURCES = new Set(["antigravity", "claude", "gemini"]);
const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;

let catalogCache: { fetchedAt: number; entries: PluginEntry[] } | null = null;
onCoreConfigured(() => {
  catalogCache = null;
});

function isLegacyNumericDir(id: string): boolean {
  return id.startsWith("-") && id.length > 1 && /^[0-9]+$/.test(id.slice(1));
}

function validateInstalledId(id: string): void {
  if (!isNameSegment(id) && !isLegacyNumericDir(id)) {
    throw Object.assign(new Error(`Invalid plugin id: ${id}`), { code: "error.plugin.invalidId" });
  }
}

function isBuiltinPath(path: string | null): boolean {
  return !!path && path.replaceAll("\\", "/").toLowerCase().includes("/builtin/plugins/");
}

function builtinPluginRoots(): string[] {
  const geminiDir = join(homePath(), ".gemini");
  return [
    join(geminiDir, "antigravity-cli", "builtin", "plugins"),
    join(geminiDir, "antigravity", "builtin", "plugins"),
  ];
}

async function readDiskBuiltinPlugins(seen: Set<string>): Promise<PluginEntry[]> {
  const config = await readJson(join(homePath(), ".gemini", "config", "config.json"));
  const found: PluginEntry[] = [];
  for (const root of builtinPluginRoots()) {
    for (const dir of await childDirs(root)) {
      const id = basename(dir);
      if (seen.has(id)) continue;
      const manifest = await readManifestAny(dir, MANIFEST_DIRS);
      if (!manifest.name && !manifest.displayName && !manifest.description) continue;
      seen.add(id);
      const entryCfg = config?.plugins?.[id];
      const enabled =
        entryCfg && typeof entryCfg === "object" && typeof entryCfg.enabled === "boolean"
          ? entryCfg.enabled
          : true;
      const icon = await resolvePluginIcon(dir, manifest.icon);
      const rawLabel = manifest.displayName ?? manifest.name ?? null;
      const displayName = rawLabel && rawLabel !== id ? rawLabel : null;
      found.push(
        makeEntry({
          id,
          name: id,
          marketplace: "",
          displayName,
          version: manifest.version ?? null,
          description: manifest.description ?? null,
          category: manifest.category ?? null,
          installed: true,
          enabled,
          builtin: true,
          manageable: true,
          removable: false,
          installable: false,
          installPath: dir,
          icon,
        }),
      );
    }
  }
  return found;
}

async function hasDiskBuiltinPlugin(id: string): Promise<boolean> {
  for (const root of builtinPluginRoots()) {
    for (const dir of await childDirs(root)) {
      if (basename(dir) === id) return true;
    }
  }
  return false;
}

async function loadCachedCatalog(timeoutMs = 5_000): Promise<PluginEntry[]> {
  if (catalogCache && Date.now() - catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
    return catalogCache.entries;
  }
  const entries = await fetchAllCatalogs(timeoutMs);
  catalogCache = { fetchedAt: Date.now(), entries };
  return entries;
}

export async function listInstalled(): Promise<PluginEntry[]> {
  const value = await runAppJson("agy", ["plugin", "list", "--json"], LIST_TIMEOUT);
  if (!Array.isArray(value)) return [];
  const found: PluginEntry[] = [];
  const seen = new Set<string>();
  let hasMarketplacePlugin = false;
  for (const item of value) {
    const id = strField(item, "name");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const installPath = strField(item, "path");
    const manifest = installPath ? await readManifestAny(installPath, MANIFEST_DIRS) : {};
    const icon = await resolvePluginIcon(installPath, manifest.icon);
    const rawSource = strField(item, "source");
    const marketplace = rawSource && !NON_MARKETPLACE_SOURCES.has(rawSource) ? rawSource : "";
    const rawLabel = manifest.displayName ?? manifest.name ?? null;
    const displayName = rawLabel && rawLabel !== id ? rawLabel : null;
    const catalogId = manifest.name && manifest.name !== id && isNameSegment(manifest.name) ? manifest.name : null;
    const builtin = isBuiltinPath(installPath);
    if (!builtin && marketplace) hasMarketplacePlugin = true;
    found.push(
      makeEntry({
        id,
        name: id,
        marketplace,
        displayName,
        version: strField(item, "version") ?? manifest.version ?? null,
        description: manifest.description ?? null,
        category: manifest.category ?? null,
        installed: true,
        enabled: boolField(item, "enabled", false),
        builtin,
        manageable: true,
        removable: !builtin,
        installable: true,
        catalogId,
        installPath,
        icon,
      }),
    );
  }

  // agy CLI 列表不一定会返回 builtin/plugins（如 swarm），补充扫描磁盘内置插件目录
  found.push(...(await readDiskBuiltinPlugins(seen)));

  if (hasMarketplacePlugin) {
    const catalog = await loadCachedCatalog(5_000).catch(() => []);
    if (catalog.length > 0) {
      const byId = new Map<string, PluginEntry>();
      for (const c of catalog) {
        byId.set(c.id, c);
        if (c.installedId && c.marketplace) byId.set(`${c.installedId}@${c.marketplace}`, c);
      }
      for (const entry of found) {
        if (entry.builtin || !entry.marketplace) continue;
        const remote =
          byId.get(`${entry.id}@${entry.marketplace}`) ??
          (entry.catalogId ? byId.get(`${entry.catalogId}@${entry.marketplace}`) : undefined);
        if (remote?.version && hasNewerVersion(entry.version, remote.version)) {
          entry.latestVersion = remote.version;
          entry.updateAvailable = true;
        }
      }
    }
  }

  return found;
}

async function fetchCatalog(url: string, marketplace: string, timeoutMs: number): Promise<PluginEntry[]> {
  const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const doc = (await resp.json()) as { plugins?: unknown[] };
  const plugins = Array.isArray(doc.plugins) ? doc.plugins : [];
  const found: PluginEntry[] = [];
  for (const item of plugins) {
    const name = strField(item, "name");
    if (!name || !isNameSegment(name)) continue;
    const iface = item && typeof item === "object" ? (item as { interface?: unknown }).interface : null;
    const displayName = strField(item, "displayName") ?? strField(iface, "displayName");
    found.push(
      makeEntry({
        id: `${name}@${marketplace}`,
        name,
        marketplace,
        displayName: displayName && displayName !== name ? displayName : null,
        version: strField(item, "version"),
        description: strField(item, "description") ?? strField(iface, "shortDescription"),
        category: strField(item, "category") ?? strField(iface, "category"),
        manageable: true,
        removable: true,
        installable: true,
        installedId: name,
      }),
    );
  }
  return found;
}

async function fetchAllCatalogs(timeoutMs: number): Promise<PluginEntry[]> {
  const results = await Promise.allSettled([
    fetchCatalog(OFFICIAL_CATALOG_URL, OFFICIAL_MARKETPLACE, timeoutMs),
    fetchCatalog(PARTNERS_CATALOG_URL, PARTNERS_MARKETPLACE, timeoutMs),
  ]);
  const all: PluginEntry[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") all.push(...r.value);
  }
  if (all.length === 0) {
    const firstErr = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (firstErr) throw firstErr.reason;
  }
  return all;
}

export async function listCatalog(): Promise<PluginEntry[]> {
  const entries = await fetchAllCatalogs(30_000);
  catalogCache = { fetchedAt: Date.now(), entries };
  return entries;
}

export async function marketplaceRefresh(): Promise<PluginActionOutcome> {
  catalogCache = null;
  await listCatalog().catch(() => []);
  return { changed: false, message: null };
}

export async function install(id: string): Promise<PluginActionOutcome> {
  validatePluginId(id);
  const out = await execAppCli("agy", ["plugin", "install", id], NETWORK_TIMEOUT);
  if (out.exitCode !== 0) throwCliFailure("agy", out);
  return { changed: true, message: out.stdout.trim() || null };
}

export async function uninstall(id: string): Promise<PluginActionOutcome> {
  validateInstalledId(id);
  return runSimpleAction("agy", ["plugin", "uninstall", id], TOGGLE_TIMEOUT);
}

export async function setEnabled(id: string, enabled: boolean): Promise<PluginActionOutcome> {
  validateInstalledId(id);
  try {
    return await runSimpleAction("agy", ["plugin", enabled ? "enable" : "disable", id], TOGGLE_TIMEOUT);
  } catch (error) {
    if (!(await hasDiskBuiltinPlugin(id))) throw error;
    const configDir = join(homePath(), ".gemini", "config");
    const configFile = join(configDir, "config.json");
    const doc = ((await readJson(configFile)) ?? {}) as Record<string, any>;
    if (!doc.plugins || typeof doc.plugins !== "object") doc.plugins = {};
    const prev = doc.plugins[id] && typeof doc.plugins[id] === "object" ? { ...doc.plugins[id] } : {};
    if (prev.enabled === enabled) return { changed: false, message: null };
    doc.plugins[id] = { ...prev, enabled };
    await mkdir(configDir, { recursive: true });
    await writeFile(configFile, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
    return { changed: true, message: null };
  }
}

export async function update(id: string): Promise<PluginActionOutcome> {
  validateInstalledId(id);
  if (isLegacyNumericDir(id)) {
    throw Object.assign(new Error(PLUGIN_UPDATE_NEEDS_REINSTALL), {
      code: "error.plugin",
      pluginCode: PLUGIN_UPDATE_NEEDS_REINSTALL,
    });
  }
  const installed = await listInstalled();
  const entry = installed.find((e) => e.id === id);
  const marketplace = entry?.marketplace;
  if (!marketplace) return { changed: false, message: null };
  const catalog = await listCatalog().catch(() => []);
  const targetId = `${id}@${marketplace}`;
  const remote = catalog.find((c) => c.id === targetId);
  if (remote?.version && entry?.version && !hasNewerVersion(entry.version, remote.version)) {
    return { changed: false, message: null };
  }
  return install(targetId);
}
