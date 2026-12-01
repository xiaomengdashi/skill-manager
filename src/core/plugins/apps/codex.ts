import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { PluginActionOutcome, PluginEntry, PluginMarketplace } from "../../../shared/plugins";
import { homePath } from "../../paths";
import { isDirectory } from "../../sources/mirrors/shared";
import {
  boolField,
  hasNewerVersion,
  LIST_TIMEOUT,
  makeEntry,
  NETWORK_TIMEOUT,
  readManifestAny,
  resolvePluginIcon,
  runAppJson,
  runSimpleAction,
  splitId,
  strField,
  TOGGLE_TIMEOUT,
  validateMarketplaceName,
  validateMarketplaceSource,
  validatePluginId,
} from "../shared";

const CODEX_BUNDLED_MARKETPLACES = new Set(["openai-bundled", "openai-primary-runtime"]);

async function parseCodexEntry(item: unknown): Promise<PluginEntry | null> {
  const id = strField(item, "pluginId");
  if (!id) return null;
  const [name, market] = splitId(id);
  const resolvedName = strField(item, "name") ?? name;
  const resolvedMarket = strField(item, "marketplaceName") ?? market;
  const builtin = CODEX_BUNDLED_MARKETPLACES.has(resolvedMarket);
  const srcObj = item && typeof item === "object" ? (item as { source?: unknown }).source : null;
  const localPath =
    srcObj && typeof srcObj === "object" && strField(srcObj, "source") === "local" ? strField(srcObj, "path") : null;
  const installed = boolField(item, "installed", false);
  const installPath =
    localPath ??
    (installed && resolvedMarket
      ? await codexVersionDir(join(homePath(), ".codex", "plugins", "cache", resolvedMarket, resolvedName))
      : null);
  const manifest = installPath ? await readManifestAny(installPath, [".codex-plugin"]) : {};
  const icon = await resolvePluginIcon(installPath, manifest.icon);
  const version = strField(item, "version") ?? manifest.version;
  const declaredLatest = strField(item, "latestVersion") ?? strField(item, "availableVersion");
  const updateAvailable = installed && !builtin && hasNewerVersion(version, declaredLatest);
  return makeEntry({
    id,
    name: resolvedName,
    marketplace: resolvedMarket,
    displayName: manifest.displayName,
    version,
    latestVersion: updateAvailable ? declaredLatest : null,
    updateAvailable,
    description: manifest.description,
    category: manifest.category,
    installed,
    enabled: boolField(item, "enabled", false),
    builtin,
    manageable: true,
    removable: !builtin,
    installable: strField(item, "installPolicy") !== "NOT_AVAILABLE",
    installPath,
    icon,
  });
}

async function parseCodexListing(value: unknown): Promise<{ installed: PluginEntry[]; available: PluginEntry[] }> {
  const obj = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const collect = async (key: string) => {
    const raw = Array.isArray(obj[key]) ? (obj[key] as unknown[]) : [];
    const list: PluginEntry[] = [];
    for (const item of raw) {
      const entry = await parseCodexEntry(item);
      if (entry) list.push(entry);
    }
    return list;
  };
  const installed = await collect("installed");
  const rawAvailable = await collect("available");
  const availableVerById = new Map<string, string>();
  for (const a of rawAvailable) {
    if (a.version) availableVerById.set(a.id, a.version);
  }
  for (const entry of installed) {
    if (entry.updateAvailable || entry.builtin) continue;
    const remoteVer = availableVerById.get(entry.id);
    if (remoteVer && hasNewerVersion(entry.version, remoteVer)) {
      entry.latestVersion = remoteVer;
      entry.updateAvailable = true;
    }
  }
  const installedIds = new Set(installed.map((i) => i.id));
  const available = rawAvailable.filter((a) => !a.installed && !installedIds.has(a.id));
  return { installed, available };
}

/** 原位更新 ~/.codex/config.toml 中 [plugins."<id>"] 的 enabled 字段。 */
async function writeCodexPluginEnabled(id: string, enabled: boolean): Promise<boolean> {
  const configFile = join(homePath(), ".codex", "config.toml");
  const raw = await readFile(configFile, "utf8").catch(() => "");
  const lines = raw ? raw.split(/\r?\n/) : [];
  const headerRe = new RegExp(`^\\s*\\[plugins\\."${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\]\\s*(#.*)?$`);
  const anyHeaderRe = /^\s*\[(.+?)\]\s*(#.*)?$/;
  const enabledRe = /^\s*enabled\s*=\s*(true|false)\s*(#.*)?$/;

  let sectionStart = -1;
  let sectionEnd = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (sectionStart < 0) {
      if (headerRe.test(lines[i])) sectionStart = i;
    } else if (anyHeaderRe.test(lines[i])) {
      sectionEnd = i;
      break;
    }
  }

  if (sectionStart >= 0) {
    let foundEnabled = false;
    for (let i = sectionStart + 1; i < sectionEnd; i++) {
      if (enabledRe.test(lines[i])) {
        const current = enabledRe.exec(lines[i])?.[1] === "true";
        if (current === enabled) return false;
        lines[i] = `enabled = ${enabled}`;
        foundEnabled = true;
        break;
      }
    }
    if (!foundEnabled) lines.splice(sectionStart + 1, 0, `enabled = ${enabled}`);
  } else {
    if (lines.length > 0 && lines[lines.length - 1] !== "") lines.push("");
    lines.push(`[plugins."${id}"]`, `enabled = ${enabled}`);
  }

  await mkdir(dirname(configFile), { recursive: true });
  await writeFile(configFile, `${lines.join("\n").replace(/\n+$/, "")}\n`, "utf8");
  return true;
}

async function codexVersionDir(pluginDir: string): Promise<string | null> {
  if (await isDirectory(join(pluginDir, "latest"))) return join(pluginDir, "latest");
  const entries = await readdir(pluginDir, { withFileTypes: true }).catch(() => null);
  if (!entries) return null;
  let best: { dir: string; time: number } | null = null;
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const dir = join(pluginDir, entry.name);
    const time = (await stat(dir).catch(() => null))?.mtimeMs ?? 0;
    if (!best || time > best.time) best = { dir, time };
  }
  return best?.dir ?? null;
}

async function fallbackCodexInstalled(): Promise<PluginEntry[]> {
  const codexHome = join(homePath(), ".codex");
  const configText = await readFile(join(codexHome, "config.toml"), "utf8").catch(() => "");
  if (!configText) return [];
  const switches = new Map<string, boolean>();
  let current: string | null = null;
  let sawEnabled = false;
  const commit = () => {
    if (current && !sawEnabled) switches.set(current, true);
  };
  for (const line of configText.split(/\r?\n/)) {
    const header = /^\s*\[(.+?)\]\s*(#.*)?$/.exec(line);
    if (header) {
      commit();
      const plugin = /^plugins\."([^"]+)"$/.exec(header[1].trim());
      current = plugin ? plugin[1] : null;
      sawEnabled = false;
      continue;
    }
    if (!current) continue;
    const flag = /^\s*enabled\s*=\s*(true|false)\s*(#.*)?$/.exec(line);
    if (flag) {
      switches.set(current, flag[1] === "true");
      sawEnabled = true;
    }
  }
  commit();

  const cache = join(codexHome, "plugins", "cache");
  const found: PluginEntry[] = [];
  for (const [id, enabled] of switches) {
    const [name, market] = splitId(id);
    const builtin = CODEX_BUNDLED_MARKETPLACES.has(market);
    const versionDir = market ? await codexVersionDir(join(cache, market, name)) : null;
    const manifest = versionDir ? await readManifestAny(versionDir, [".codex-plugin"]) : {};
    const icon = await resolvePluginIcon(versionDir, manifest.icon);
    found.push(
      makeEntry({
        id,
        name: manifest.name ?? name,
        marketplace: market,
        displayName: manifest.displayName,
        version: manifest.version,
        description: manifest.description,
        category: manifest.category,
        installed: true,
        enabled,
        builtin,
        manageable: true,
        removable: !builtin,
        installable: true,
        installPath: versionDir,
        icon,
      }),
    );
  }
  return found;
}

export async function listInstalled(): Promise<PluginEntry[]> {
  try {
    const value = await runAppJson("codex", ["plugin", "list", "--json"], 12_000);
    return (await parseCodexListing(value)).installed;
  } catch (error) {
    const fallback = await fallbackCodexInstalled();
    if (fallback.length > 0) return fallback;
    throw error;
  }
}

export async function listCatalog(): Promise<PluginEntry[]> {
  const value = await runAppJson("codex", ["plugin", "list", "--json"], LIST_TIMEOUT);
  return (await parseCodexListing(value)).available;
}

export async function listMarketplaces(): Promise<PluginMarketplace[]> {
  const value = await runAppJson("codex", ["plugin", "marketplace", "list", "--json"], LIST_TIMEOUT);
  const raw = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as { marketplaces?: unknown }).marketplaces)
      ? (value as { marketplaces: unknown[] }).marketplaces
      : [];
  const found: PluginMarketplace[] = [];
  for (const item of raw) {
    const name = strField(item, "name");
    if (!name) continue;
    const srcObj = item && typeof item === "object" ? (item as { source?: unknown }).source : null;
    const source =
      typeof srcObj === "string"
        ? srcObj
        : srcObj && typeof srcObj === "object"
          ? strField(srcObj, "source") ?? strField(srcObj, "url") ?? strField(srcObj, "path")
          : strField(item, "url") ?? strField(item, "path");
    found.push({
      name,
      source,
      location: strField(item, "path") ?? (srcObj && typeof srcObj === "object" ? strField(srcObj, "path") : null),
      removable: true,
    });
  }
  return found;
}

export async function install(id: string): Promise<PluginActionOutcome> {
  validatePluginId(id);
  return runSimpleAction("codex", ["plugin", "add", id, "--json"], NETWORK_TIMEOUT);
}

export async function uninstall(id: string): Promise<PluginActionOutcome> {
  validatePluginId(id);
  return runSimpleAction("codex", ["plugin", "remove", id, "--json"], TOGGLE_TIMEOUT);
}

export async function setEnabled(id: string, enabled: boolean): Promise<PluginActionOutcome> {
  validatePluginId(id);
  const changed = await writeCodexPluginEnabled(id, enabled);
  return { changed, message: null };
}

export async function update(id: string): Promise<PluginActionOutcome> {
  validatePluginId(id);
  return runSimpleAction("codex", ["plugin", "add", id, "--json"], NETWORK_TIMEOUT);
}

export async function marketplaceAdd(source: string): Promise<PluginActionOutcome> {
  const clean = validateMarketplaceSource(source);
  return runSimpleAction("codex", ["plugin", "marketplace", "add", clean, "--json"], NETWORK_TIMEOUT);
}

export async function marketplaceRemove(name: string): Promise<PluginActionOutcome> {
  validateMarketplaceName(name);
  return runSimpleAction("codex", ["plugin", "marketplace", "remove", name, "--json"], TOGGLE_TIMEOUT);
}

export async function marketplaceRefresh(): Promise<PluginActionOutcome> {
  return runSimpleAction("codex", ["plugin", "marketplace", "upgrade", "--json"], 20_000);
}
