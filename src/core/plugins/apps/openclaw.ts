import type { PluginActionOutcome, PluginEntry } from "../../../shared/plugins";
import { onCoreConfigured } from "../../context";
import {
  boolField,
  execAppCli,
  hasNewerVersion,
  LIST_TIMEOUT,
  makeEntry,
  NETWORK_TIMEOUT,
  runAppJson,
  runSimpleAction,
  strField,
  throwCliFailure,
  TOGGLE_TIMEOUT,
} from "../shared";

const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;
let catalogCache: { fetchedAt: number; entries: PluginEntry[] } | null = null;
onCoreConfigured(() => {
  catalogCache = null;
});

function runtimeId(pkg: string): string {
  const slash = pkg.lastIndexOf("/");
  return slash >= 0 ? pkg.slice(slash + 1) : pkg;
}

function validateOpenclawId(id: string): void {
  if (!id || id.startsWith("-") || id.includes("..") || /[\r\n\0\s]/.test(id)) {
    throw Object.assign(new Error(`Invalid plugin id: ${id}`), { code: "error.plugin.invalidId" });
  }
}

async function loadCachedCatalog(): Promise<PluginEntry[]> {
  if (catalogCache && Date.now() - catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
    return catalogCache.entries;
  }
  const entries = await listCatalog();
  return entries;
}

export async function listInstalled(): Promise<PluginEntry[]> {
  const value = await runAppJson("openclaw", ["plugins", "list", "--json"], LIST_TIMEOUT);
  const raw = value && typeof value === "object" && Array.isArray((value as { plugins?: unknown }).plugins)
    ? ((value as { plugins: unknown[] }).plugins)
    : [];
  const found: PluginEntry[] = [];
  let hasUpdatableCandidate = false;
  for (const item of raw) {
    const id = strField(item, "id");
    if (!id) continue;
    const rawName = strField(item, "name");
    const label = rawName && rawName !== id ? rawName : null;
    const origin = strField(item, "origin");
    const builtin = origin === "bundled";
    if (!builtin) hasUpdatableCandidate = true;
    found.push(
      makeEntry({
        id,
        name: id,
        marketplace: "",
        displayName: label,
        version: strField(item, "version"),
        description: strField(item, "description"),
        installed: true,
        enabled: boolField(item, "enabled", false),
        builtin,
        manageable: true,
        removable: origin === "global",
        installable: true,
        installPath: strField(item, "rootDir"),
      }),
    );
  }

  if (hasUpdatableCandidate) {
    const catalog = await loadCachedCatalog().catch(() => []);
    if (catalog.length > 0) {
      const byId = new Map<string, PluginEntry>();
      for (const c of catalog) {
        byId.set(c.id, c);
        if (c.installedId) byId.set(c.installedId, c);
      }
      for (const entry of found) {
        if (entry.builtin) continue;
        const remote = byId.get(entry.id);
        if (remote?.version && hasNewerVersion(entry.version, remote.version)) {
          entry.latestVersion = remote.version;
          entry.updateAvailable = true;
        }
      }
    }
  }

  return found;
}

export async function listCatalog(): Promise<PluginEntry[]> {
  const value = await runAppJson("openclaw", ["plugins", "marketplace", "entries", "--json"], LIST_TIMEOUT);
  const raw = value && typeof value === "object" && Array.isArray((value as { entries?: unknown }).entries)
    ? ((value as { entries: unknown[] }).entries)
    : [];
  const found: PluginEntry[] = [];
  for (const item of raw) {
    const id = strField(item, "id");
    if (!id) continue;
    const rid = runtimeId(id);
    found.push(
      makeEntry({
        id,
        name: id,
        marketplace: "clawhub",
        displayName: strField(item, "label"),
        version: strField(item, "version"),
        manageable: true,
        removable: true,
        installable: true,
        installedId: rid !== id ? rid : null,
      }),
    );
  }
  catalogCache = { fetchedAt: Date.now(), entries: found };
  return found;
}

export async function install(id: string): Promise<PluginActionOutcome> {
  validateOpenclawId(id);
  return runSimpleAction("openclaw", ["plugins", "install", `clawhub:${id}`, "--accept-capabilities"], NETWORK_TIMEOUT);
}

export async function uninstall(id: string): Promise<PluginActionOutcome> {
  validateOpenclawId(id);
  return runSimpleAction("openclaw", ["plugins", "uninstall", id, "--force"], TOGGLE_TIMEOUT);
}

export async function setEnabled(id: string, enabled: boolean): Promise<PluginActionOutcome> {
  validateOpenclawId(id);
  return runSimpleAction("openclaw", ["plugins", enabled ? "enable" : "disable", id], TOGGLE_TIMEOUT);
}

export async function update(id: string): Promise<PluginActionOutcome> {
  validateOpenclawId(id);
  const out = await execAppCli("openclaw", ["plugins", "update", id], NETWORK_TIMEOUT);
  if (out.exitCode !== 0) throwCliFailure("openclaw", out);
  const lower = out.stdout.toLowerCase();
  const changed = !(lower.includes("skipping") || lower.includes("up to date") || lower.includes("already"));
  return { changed, message: out.stdout.trim() || null };
}

export async function marketplaceRefresh(): Promise<PluginActionOutcome> {
  catalogCache = null;
  await runAppJson("openclaw", ["plugins", "marketplace", "refresh", "--json"], NETWORK_TIMEOUT);
  return { changed: true, message: null };
}
