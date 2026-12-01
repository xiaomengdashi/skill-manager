import { join, resolve, sep } from "node:path";
import type { PluginActionOutcome, PluginEntry, PluginMarketplace } from "../../../shared/plugins";
import { homePath } from "../../paths";
import { readJson } from "../../sources/mirrors/shared";
import {
  boolField,
  hasDifferentCommitSha,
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

interface ClaudeMarketTarget {
  version: string | null;
  sha: string | null;
}

async function loadClaudeLocalVersionIndex(): Promise<{
  installedShas: Map<string, string>;
  marketTargets: Map<string, ClaudeMarketTarget>;
}> {
  const pluginsDir = join(homePath(), ".claude", "plugins");
  const installedShas = new Map<string, string>();
  const marketTargets = new Map<string, ClaudeMarketTarget>();

  const [installedDoc, knownDoc] = await Promise.all([
    readJson(join(pluginsDir, "installed_plugins.json")),
    readJson(join(pluginsDir, "known_marketplaces.json")),
  ]);

  const pluginsObj =
    installedDoc?.plugins && !Array.isArray(installedDoc.plugins) && typeof installedDoc.plugins === "object"
      ? (installedDoc.plugins as Record<string, unknown>)
      : {};
  for (const [id, records] of Object.entries(pluginsObj)) {
    const rec = Array.isArray(records) ? records[0] : records;
    const sha = strField(rec, "gitCommitSha");
    if (sha) installedShas.set(id, sha);
  }

  if (knownDoc && typeof knownDoc === "object" && !Array.isArray(knownDoc)) {
    for (const [marketName, meta] of Object.entries(knownDoc as Record<string, unknown>)) {
      const mktDir = strField(meta, "installLocation");
      if (!mktDir) continue;
      const mktDoc =
        (await readJson(join(mktDir, ".claude-plugin", "marketplace.json"))) ??
        (await readJson(join(mktDir, "marketplace.json")));
      const list = Array.isArray(mktDoc?.plugins) ? (mktDoc.plugins as unknown[]) : [];
      const root = resolve(mktDir);
      for (const raw of list) {
        const name = strField(raw, "name");
        if (!name) continue;
        let version = strField(raw, "version");
        const source = raw && typeof raw === "object" ? (raw as { source?: unknown }).source : null;
        let sha: string | null = null;
        if (typeof source === "string" && !version) {
          const abs = resolve(root, source);
          if (abs === root || abs.startsWith(root + sep)) {
            const manifest = await readJson(join(abs, ".claude-plugin", "plugin.json"));
            version = strField(manifest, "version");
          }
        } else if (source && typeof source === "object") {
          sha = strField(source, "sha");
        }
        if (version || sha) {
          marketTargets.set(`${name}@${marketName}`, { version, sha });
        }
      }
    }
  }

  return { installedShas, marketTargets };
}

async function parseClaudeListing(
  value: unknown,
  checkUpdates = false,
): Promise<{ installed: PluginEntry[]; available: PluginEntry[] }> {
  let installedRaw: unknown[] = [];
  let availableRaw: unknown[] = [];
  if (Array.isArray(value)) {
    installedRaw = value;
  } else if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.installed)) installedRaw = obj.installed;
    if (Array.isArray(obj.available)) availableRaw = obj.available;
  }

  const available: PluginEntry[] = [];
  for (const item of availableRaw) {
    const id = strField(item, "pluginId");
    if (!id) continue;
    const [name, market] = splitId(id);
    available.push(
      makeEntry({
        id,
        name: strField(item, "name") ?? name,
        marketplace: strField(item, "marketplaceName") ?? market,
        version: strField(item, "version"),
        description: strField(item, "description"),
        installable: true,
      }),
    );
  }

  const versionIndex = checkUpdates && installedRaw.length > 0 ? await loadClaudeLocalVersionIndex() : null;

  const installed: PluginEntry[] = [];
  for (const item of installedRaw) {
    const id = strField(item, "id") ?? strField(item, "pluginId");
    if (!id) continue;
    const [name, market] = splitId(id);
    const scope = strField(item, "scope");
    const projectPath = scope !== "user" ? strField(item, "projectPath") : null;
    const installPath = strField(item, "installPath");
    const manifest = installPath ? await readManifestAny(installPath, [".claude-plugin"]) : {};
    const icon = await resolvePluginIcon(installPath, manifest.icon);
    const catalogItem = available.find((a) => a.id === id);
    const catalogDesc = catalogItem?.description ?? null;
    const isUser = !scope || scope === "user";
    const version = strField(item, "version");

    let latestVersion: string | null = null;
    let updateAvailable = false;
    if (isUser && versionIndex) {
      const target = versionIndex.marketTargets.get(id);
      const candidateVer = target?.version ?? catalogItem?.version ?? null;
      const installedSha = strField(item, "gitCommitSha") ?? versionIndex.installedShas.get(id) ?? null;
      if (hasNewerVersion(version, candidateVer)) {
        latestVersion = candidateVer;
        updateAvailable = true;
      } else if (hasDifferentCommitSha(installedSha, target?.sha)) {
        latestVersion = target!.sha!.slice(0, 8);
        updateAvailable = true;
      }
    }

    installed.push(
      makeEntry({
        id,
        name,
        marketplace: market,
        displayName: manifest.displayName,
        version,
        latestVersion,
        updateAvailable,
        description: manifest.description ?? catalogDesc,
        category: manifest.category,
        installed: true,
        enabled: boolField(item, "enabled", false),
        manageable: isUser,
        removable: isUser,
        installable: true,
        scope,
        projectPath,
        installPath,
        icon,
        updatedAt: strField(item, "lastUpdated") ?? strField(item, "installedAt"),
      }),
    );
  }

  const installedIds = new Set(installed.map((i) => i.id));
  return { installed, available: available.filter((a) => !installedIds.has(a.id)) };
}

export async function listInstalled(): Promise<PluginEntry[]> {
  const value = await runAppJson("claude", ["plugin", "list", "--json"], LIST_TIMEOUT);
  return (await parseClaudeListing(value, true)).installed;
}

export async function listCatalog(): Promise<PluginEntry[]> {
  const value = await runAppJson("claude", ["plugin", "list", "--available", "--json"], LIST_TIMEOUT);
  return (await parseClaudeListing(value)).available;
}

export async function listMarketplaces(): Promise<PluginMarketplace[]> {
  const value = await runAppJson("claude", ["plugin", "marketplace", "list", "--json"], LIST_TIMEOUT);
  if (!Array.isArray(value)) return [];
  const found: PluginMarketplace[] = [];
  for (const item of value) {
    const name = strField(item, "name");
    if (!name) continue;
    found.push({
      name,
      source: strField(item, "repo") ?? strField(item, "url") ?? strField(item, "path") ?? strField(item, "source"),
      location: strField(item, "installLocation"),
      removable: true,
    });
  }
  return found;
}

export async function install(id: string): Promise<PluginActionOutcome> {
  validatePluginId(id);
  return runSimpleAction("claude", ["plugin", "install", id, "--json"], NETWORK_TIMEOUT);
}

export async function uninstall(id: string): Promise<PluginActionOutcome> {
  validatePluginId(id);
  return runSimpleAction("claude", ["plugin", "uninstall", id, "--json"], TOGGLE_TIMEOUT);
}

export async function setEnabled(id: string, enabled: boolean): Promise<PluginActionOutcome> {
  validatePluginId(id);
  return runSimpleAction("claude", ["plugin", enabled ? "enable" : "disable", id, "--json"], TOGGLE_TIMEOUT);
}

export async function update(id: string): Promise<PluginActionOutcome> {
  validatePluginId(id);
  return runSimpleAction("claude", ["plugin", "update", id, "--json"], NETWORK_TIMEOUT);
}

export async function marketplaceAdd(source: string): Promise<PluginActionOutcome> {
  const clean = validateMarketplaceSource(source);
  return runSimpleAction("claude", ["plugin", "marketplace", "add", clean, "--json"], NETWORK_TIMEOUT);
}

export async function marketplaceRemove(name: string): Promise<PluginActionOutcome> {
  validateMarketplaceName(name);
  return runSimpleAction("claude", ["plugin", "marketplace", "remove", name, "--json"], TOGGLE_TIMEOUT);
}

export async function marketplaceRefresh(): Promise<PluginActionOutcome> {
  return runSimpleAction("claude", ["plugin", "marketplace", "update", "--json"], NETWORK_TIMEOUT);
}
