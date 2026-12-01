import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PluginActionOutcome, PluginEntry, PluginMarketplace } from "../../../shared/plugins";
import { homePath } from "../../paths";
import {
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
  validateMarketplaceName,
  validateMarketplaceSource,
} from "../shared";

const MANIFEST_DIRS = [".grok-plugin", ".claude-plugin", ""];

function grokConfigLists(text: string): { enabled: string[]; disabled: string[] } {
  const result = { enabled: [] as string[], disabled: [] as string[] };
  let inPlugins = false;
  for (const line of text.split(/\r?\n/)) {
    const header = /^\s*\[(.+?)\]\s*(#.*)?$/.exec(line);
    if (header) {
      inPlugins = header[1].trim() === "plugins";
      continue;
    }
    if (!inPlugins) continue;
    const match = /^\s*(enabled|disabled)\s*=\s*\[(.*)\]\s*(#.*)?$/.exec(line);
    if (!match) continue;
    result[match[1] as "enabled" | "disabled"] = [...match[2].matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2] ?? "");
  }
  return result;
}

function isGrokEnabled(configText: string, name: string): boolean {
  const { enabled, disabled } = grokConfigLists(configText);
  const has = (list: string[]) => list.some((item) => item === name || item.endsWith(`/${name}`));
  return !has(disabled) || has(enabled);
}

async function parseGrokListing(value: unknown, configText: string): Promise<{ installed: PluginEntry[]; available: PluginEntry[] }> {
  const items = Array.isArray(value) ? value : [];
  const entries: PluginEntry[] = [];
  for (const item of items) {
    const name = strField(item, "name");
    if (!name) continue;
    const installed = strField(item, "status") === "installed";
    const path = installed ? strField(item, "path") : null;
    const manifest = path ? await readManifestAny(path, MANIFEST_DIRS) : {};
    const icon = await resolvePluginIcon(path, manifest.icon);
    const version = strField(item, "version");
    const declaredLatest = strField(item, "latestVersion") ?? strField(item, "availableVersion");
    const updateAvailable = installed && hasNewerVersion(version, declaredLatest);
    entries.push(
      makeEntry({
        id: name,
        name,
        marketplace: strField(item, "marketplace") ?? "",
        displayName: manifest.displayName,
        version,
        latestVersion: updateAvailable ? declaredLatest : null,
        updateAvailable,
        description: strField(item, "description") ?? manifest.description,
        category: manifest.category,
        installed,
        enabled: installed && isGrokEnabled(configText, name),
        manageable: true,
        removable: true,
        installable: true,
        installPath: path,
        icon,
      }),
    );
  }
  const installed = entries.filter((e) => e.installed);
  const availableVerById = new Map<string, string>();
  for (const e of entries) {
    if (!e.installed && e.version) availableVerById.set(e.id, e.version);
  }
  for (const e of installed) {
    if (e.updateAvailable) continue;
    const remoteVer = availableVerById.get(e.id);
    if (remoteVer && hasNewerVersion(e.version, remoteVer)) {
      e.latestVersion = remoteVer;
      e.updateAvailable = true;
    }
  }
  const installedIds = new Set(installed.map((i) => i.id));
  const available = entries.filter((e) => !e.installed && !installedIds.has(e.id));
  return { installed, available };
}

function validateGrokId(id: string): void {
  if (!isNameSegment(id)) {
    throw Object.assign(new Error(`Invalid plugin id: ${id}`), { code: "error.plugin.invalidId" });
  }
}

export async function listInstalled(): Promise<PluginEntry[]> {
  const value = await runAppJson("grokbuild", ["plugin", "list", "--json"], LIST_TIMEOUT);
  const configText = await readFile(join(homePath(), ".grok", "config.toml"), "utf8").catch(() => "");
  return (await parseGrokListing(value, configText)).installed;
}

export async function listCatalog(): Promise<PluginEntry[]> {
  const value = await runAppJson("grokbuild", ["plugin", "list", "--json", "--available"], LIST_TIMEOUT);
  const configText = await readFile(join(homePath(), ".grok", "config.toml"), "utf8").catch(() => "");
  return (await parseGrokListing(value, configText)).available;
}

export async function listMarketplaces(): Promise<PluginMarketplace[]> {
  const value = await runAppJson("grokbuild", ["plugin", "marketplace", "list", "--json"], LIST_TIMEOUT);
  if (!Array.isArray(value)) return [];
  const found: PluginMarketplace[] = [];
  for (const item of value) {
    const name = strField(item, "name");
    if (!name) continue;
    const src = item && typeof item === "object" ? (item as { source?: unknown }).source : null;
    const source =
      typeof src === "string"
        ? src
        : src && typeof src === "object"
          ? strField(src, "url") ?? strField(src, "repo") ?? strField(src, "git") ?? strField(src, "path")
          : null;
    found.push({
      name,
      source,
      location: src && typeof src === "object" ? strField(src, "path") : null,
      removable: true,
    });
  }
  return found;
}

export async function install(id: string): Promise<PluginActionOutcome> {
  validateGrokId(id);
  return runSimpleAction("grokbuild", ["plugin", "install", id, "--trust", "--json"], NETWORK_TIMEOUT);
}

export async function uninstall(id: string): Promise<PluginActionOutcome> {
  validateGrokId(id);
  return runSimpleAction("grokbuild", ["plugin", "uninstall", id, "--json"], TOGGLE_TIMEOUT);
}

export async function setEnabled(id: string, enabled: boolean): Promise<PluginActionOutcome> {
  validateGrokId(id);
  return runSimpleAction("grokbuild", ["plugin", enabled ? "enable" : "disable", id, "--json"], TOGGLE_TIMEOUT);
}

export async function update(id: string): Promise<PluginActionOutcome> {
  validateGrokId(id);
  const out = await execAppCli("grokbuild", ["plugin", "update", id], NETWORK_TIMEOUT);
  if (out.exitCode !== 0) throwCliFailure("grokbuild", out);
  const pairs: [string, string][] = [];
  for (const line of out.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.endsWith(")")) continue;
    const open = trimmed.lastIndexOf("(");
    if (open < 0) continue;
    const inner = trimmed.slice(open + 1, -1);
    const arrow = inner.indexOf(" -> ");
    if (arrow < 0) continue;
    pairs.push([inner.slice(0, arrow).trim(), inner.slice(arrow + 4).trim()]);
  }
  const changed = pairs.length === 0 || pairs.some(([from, to]) => from !== to);
  return { changed, message: out.stdout.trim() || null };
}

export async function marketplaceAdd(source: string): Promise<PluginActionOutcome> {
  const clean = validateMarketplaceSource(source);
  const out = await execAppCli("grokbuild", ["plugin", "marketplace", "add", clean], NETWORK_TIMEOUT);
  if (out.exitCode !== 0) throwCliFailure("grokbuild", out);
  return { changed: true, message: out.stdout.trim() || null };
}

export async function marketplaceRemove(name: string): Promise<PluginActionOutcome> {
  validateMarketplaceName(name);
  return runSimpleAction("grokbuild", ["plugin", "marketplace", "remove", name, "--json"], TOGGLE_TIMEOUT);
}

export async function marketplaceRefresh(): Promise<PluginActionOutcome> {
  return runSimpleAction("grokbuild", ["plugin", "marketplace", "update", "--json"], NETWORK_TIMEOUT);
}
