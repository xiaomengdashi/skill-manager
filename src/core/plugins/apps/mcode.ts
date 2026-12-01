import { join } from "node:path";
import type { PluginActionOutcome, PluginEntry } from "../../../shared/plugins";
import { homePath } from "../../paths";
import { childDirs, readJson } from "../../sources/mirrors/shared";
import {
  boolField,
  LIST_TIMEOUT,
  makeEntry,
  NETWORK_TIMEOUT,
  resolvePluginIcon,
  runAppJson,
  runSimpleAction,
  splitId,
  strField,
  TOGGLE_TIMEOUT,
  validatePluginId,
} from "../shared";

function parseMcodeEntry(item: unknown, installed: boolean): { entry: PluginEntry; flagged: boolean } | null {
  const id = strField(item, "pluginId");
  if (!id) return null;
  const [name, market] = splitId(id);
  const flagged = boolField(item, "installed", false);
  return {
    flagged,
    entry: makeEntry({
      id,
      name: strField(item, "name") ?? name,
      marketplace: strField(item, "marketplaceName") ?? market,
      displayName: strField(item, "displayName"),
      version: strField(item, "version"),
      description: strField(item, "description"),
      installed,
      enabled: installed && boolField(item, "enabled", false),
      manageable: true,
      removable: true,
      installable: true,
    }),
  };
}

function parseMcodeListing(value: unknown): { installed: PluginEntry[]; available: PluginEntry[] } {
  const obj = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const collect = (key: string, installed: boolean) => {
    const raw = Array.isArray(obj[key]) ? (obj[key] as unknown[]) : [];
    return raw.map((item) => parseMcodeEntry(item, installed)).filter((x): x is { entry: PluginEntry; flagged: boolean } => x !== null);
  };
  const installed = collect("installed", true).map((x) => x.entry);
  const installedIds = new Set(installed.map((i) => i.id));
  const available = collect("available", false)
    .filter((x) => !x.flagged && !installedIds.has(x.entry.id))
    .map((x) => x.entry);
  return { installed, available };
}

async function indexMcodeLocalDirs(): Promise<Map<string, { dir: string; iconField: string | null }>> {
  const home = homePath();
  const dirs: string[] = [];
  for (const market of await childDirs(join(home, ".minimax", "v2", "plugin-cache"))) {
    dirs.push(...(await childDirs(market)));
  }
  dirs.push(...(await childDirs(join(home, ".minimax", "plugins"))));

  const byKey = new Map<string, { dir: string; iconField: string | null }>();
  for (const dir of dirs) {
    const manifest = await readJson(join(dir, ".minimax-plugin", "plugin.json"));
    const name = strField(manifest, "name");
    const version = strField(manifest, "version");
    if (!name) continue;
    const iconField = strField(manifest, "icon") ?? strField(manifest, "logo");
    if (version) byKey.set(`${name}\0${version}`, { dir, iconField });
    if (!byKey.has(name)) byKey.set(name, { dir, iconField });
  }
  return byKey;
}

export async function listInstalled(): Promise<PluginEntry[]> {
  const value = await runAppJson("mcode", ["plugin", "list", "--json"], LIST_TIMEOUT);
  const entries = parseMcodeListing(value).installed;
  const localMap = await indexMcodeLocalDirs();
  for (const entry of entries) {
    const hit = (entry.version ? localMap.get(`${entry.name}\0${entry.version}`) : undefined) ?? localMap.get(entry.name);
    if (!hit) continue;
    entry.installPath = hit.dir;
    entry.icon = await resolvePluginIcon(hit.dir, hit.iconField);
  }
  return entries;
}

export async function listCatalog(): Promise<PluginEntry[]> {
  const value = await runAppJson("mcode", ["plugin", "list", "--available", "--json"], LIST_TIMEOUT);
  return parseMcodeListing(value).available;
}

export async function install(id: string): Promise<PluginActionOutcome> {
  validatePluginId(id);
  return runSimpleAction("mcode", ["plugin", "add", id, "--json"], NETWORK_TIMEOUT);
}

export async function uninstall(id: string): Promise<PluginActionOutcome> {
  validatePluginId(id);
  return runSimpleAction("mcode", ["plugin", "remove", id, "--json"], TOGGLE_TIMEOUT);
}

export async function setEnabled(id: string, enabled: boolean): Promise<PluginActionOutcome> {
  validatePluginId(id);
  return runSimpleAction("mcode", ["plugin", enabled ? "enable" : "disable", id, "--json"], TOGGLE_TIMEOUT);
}
