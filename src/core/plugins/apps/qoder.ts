import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PluginActionOutcome, PluginEntry, PluginMarketplace } from "../../../shared/plugins";
import { homePath } from "../../paths";
import { childDirs, installsFrom, isDirectory, isFile, readJson, userScope } from "../../sources/mirrors/shared";
import { makeEntry, readLocalIconFile, resolvePluginIcon, resolveRemotePluginIcon, splitId, strField } from "../shared";

const QODER_MANIFEST_FILES = [".qoder-plugin/plugin.json", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json", "plugin.json"];
const BUNDLED_MARKETPLACES = new Set(["qoder-bundler", "qoderapp-bundler"]);
const QODER_APP_DATA_NAMES = ["com.qoder.app.stable", "com.qoder.app.beta", "com.qoder.app.insiders", "Qoder", "QoderWork"];

interface QoderPresentation {
  iconBaseDir: string;
  localIconKey: string | null;
  marketIconUrl: string | null;
  marketName: string | null;
  marketNameZh: string | null;
}

function qoderAppDataDirs(): string[] {
  const home = homePath();
  if (process.platform === "darwin") {
    return QODER_APP_DATA_NAMES.map((name) => join(home, "Library", "Application Support", name));
  }
  if (process.platform === "win32") {
    const appData = process.env.APPDATA ?? join(home, "AppData", "Roaming");
    return QODER_APP_DATA_NAMES.map((name) => join(appData, name));
  }
  return QODER_APP_DATA_NAMES.map((name) => join(home, ".config", name));
}

async function loadQoderPresentations(): Promise<Map<string, QoderPresentation>> {
  const map = new Map<string, QoderPresentation>();
  const dbFiles: Array<{ dir: string; dbPath: string }> = [];
  for (const dir of qoderAppDataDirs()) {
    const dbPath = join(dir, "main.sqlite");
    if (await isFile(dbPath)) dbFiles.push({ dir, dbPath });
  }
  if (dbFiles.length === 0) return map;

  let DatabaseSync: typeof import("node:sqlite").DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch {
    return map;
  }

  for (const { dir, dbPath } of dbFiles) {
    let db: InstanceType<typeof DatabaseSync> | null = null;
    try {
      db = new DatabaseSync(dbPath, { readOnly: true });
      const rows = db
        .prepare(
          `SELECT
             e.domain_key AS domainKey,
             b.market_item_id AS marketItemId,
             p.local_icon_key AS localIconKey,
             p.market_icon_url AS marketIconUrl,
             n.market_name AS marketName,
             n.market_name_zh AS marketNameZh
           FROM marketplace_installation_presentations p
           LEFT JOIN extension_installations e ON e.installation_id = p.installation_id
           LEFT JOIN marketplace_bindings b ON b.installation_id = p.installation_id
           LEFT JOIN marketplace_installation_names n ON n.installation_id = p.installation_id
           WHERE e.kind = 'plugin' OR b.item_kind = 'plugin'`,
        )
        .all() as Array<Record<string, unknown>>;

      const iconBaseDir = join(dir, "market-assets", "icons", "v1");
      for (const row of rows) {
        const pres: QoderPresentation = {
          iconBaseDir,
          localIconKey: strField(row, "localIconKey"),
          marketIconUrl: strField(row, "marketIconUrl"),
          marketName: strField(row, "marketName"),
          marketNameZh: strField(row, "marketNameZh"),
        };
        const domainKey = strField(row, "domainKey");
        const marketItemId = strField(row, "marketItemId");
        if (domainKey && !map.has(domainKey)) map.set(domainKey, pres);
        if (marketItemId && !map.has(marketItemId)) map.set(marketItemId, pres);
      }
    } catch {
      // Qoder SQLite schema 不匹配或不可读时静默跳过，不影响插件列表展示
    } finally {
      try {
        db?.close();
      } catch {
        // ignore
      }
    }
  }
  return map;
}

async function qoderHomes(): Promise<string[]> {
  const home = homePath();
  const candidates = [join(home, ".qoder"), join(home, ".qoder-cn"), join(home, ".lingma")];
  const existing: string[] = [];
  for (const dir of candidates) {
    if (await isDirectory(dir)) existing.push(dir);
  }
  return existing;
}

async function readQoderManifest(dir: string): Promise<Record<string, any> | null> {
  for (const rel of QODER_MANIFEST_FILES) {
    const doc = await readJson(join(dir, rel));
    if (doc) return doc;
  }
  return null;
}

export async function listInstalled(): Promise<PluginEntry[]> {
  const [homes, presentations] = await Promise.all([qoderHomes(), loadQoderPresentations()]);
  const found: PluginEntry[] = [];
  const seen = new Set<string>();

  for (const dir of homes) {
    const settings = (await readJson(join(dir, "settings.json"))) ?? {};
    const enabledMap =
      settings.enabledPlugins && typeof settings.enabledPlugins === "object"
        ? (settings.enabledPlugins as Record<string, unknown>)
        : {};
    const installedDoc =
      (await readJson(join(dir, "plugins", "installed_plugins_v2.json"))) ??
      (await readJson(join(dir, "plugins", "installed_plugins.json")));

    const pluginsObj =
      installedDoc?.plugins && !Array.isArray(installedDoc.plugins) && typeof installedDoc.plugins === "object"
        ? (installedDoc.plugins as Record<string, unknown>)
        : {};

    for (const plugin of installsFrom(installedDoc)) {
      if (!userScope(plugin) || seen.has(plugin.id)) continue;
      seen.add(plugin.id);

      const records = pluginsObj[plugin.id];
      const rec = Array.isArray(records) ? records[0] : records;
      if (rec && typeof rec === "object" && (rec as { userVisible?: unknown }).userVisible === false) continue;
      const [fallbackName, fallbackMarket] = splitId(plugin.id);
      const manifest = await readQoderManifest(plugin.installPath);
      if (manifest?.visibility === "hidden" || manifest?.hidden === true) continue;
      const iface = manifest?.interface && typeof manifest.interface === "object" ? manifest.interface : null;

      const enabled =
        typeof enabledMap[plugin.id] === "boolean"
          ? (enabledMap[plugin.id] as boolean)
          : plugin.enabled !== false;

      const builtin = BUNDLED_MARKETPLACES.has(fallbackMarket);
      const marketId = strField(rec, "marketId");
      const pres = presentations.get(plugin.id) ?? (marketId ? presentations.get(marketId) : undefined);

      const iconField =
        strField(iface, "logo") ??
        strField(manifest, "logo") ??
        strField(manifest, "icon") ??
        strField(iface, "composerIcon");
      const icon =
        (await resolvePluginIcon(plugin.installPath, iconField)) ??
        (pres?.localIconKey ? await readLocalIconFile(pres.iconBaseDir, pres.localIconKey) : null) ??
        (pres?.marketIconUrl ? await resolveRemotePluginIcon(pres.marketIconUrl) : null);

      found.push(
        makeEntry({
          id: plugin.id,
          name: strField(manifest, "name") ?? fallbackName,
          marketplace: fallbackMarket,
          displayName:
            strField(manifest, "displayNameZh") ??
            strField(rec, "displayName") ??
            pres?.marketNameZh ??
            strField(manifest, "displayName") ??
            strField(iface, "displayName") ??
            pres?.marketName ??
            null,
          version: strField(rec, "version") ?? strField(manifest, "version") ?? null,
          description:
            strField(manifest, "descriptionZh") ??
            strField(manifest, "description") ??
            strField(iface, "shortDescription") ??
            null,
          category: strField(manifest, "category") ?? strField(iface, "category") ?? null,
          installed: true,
          enabled,
          builtin,
          scope: plugin.scope ?? "user",
          manageable: true,
          removable: false,
          installable: false,
          installPath: plugin.installPath,
          icon,
          updatedAt: strField(rec, "lastUpdated") ?? strField(rec, "installedAt"),
        }),
      );
    }
  }

  return found;
}

export async function listCatalog(): Promise<PluginEntry[]> {
  const homes = await qoderHomes();
  const found: PluginEntry[] = [];
  const seen = new Set<string>();
  for (const dir of homes) {
    for (const mktDir of await childDirs(join(dir, "plugins", "marketplaces"))) {
      const marketName = mktDir.split(/[\\/]/).pop() ?? "";
      const doc =
        (await readJson(join(mktDir, ".claude-plugin", "marketplace.json"))) ??
        (await readJson(join(mktDir, "marketplace.json")));
      const plugins = Array.isArray(doc?.plugins) ? doc.plugins : [];
      for (const item of plugins) {
        const name = strField(item, "name");
        if (!name) continue;
        const id = `${name}@${marketName}`;
        if (seen.has(id)) continue;
        seen.add(id);
        found.push(
          makeEntry({
            id,
            name,
            marketplace: marketName,
            displayName: strField(item, "displayNameZh") ?? strField(item, "displayName"),
            version: strField(item, "version"),
            description: strField(item, "descriptionZh") ?? strField(item, "description"),
            category: strField(item, "category"),
            installable: false,
            removable: false,
          }),
        );
      }
    }
  }
  return found;
}

export async function listMarketplaces(): Promise<PluginMarketplace[]> {
  const homes = await qoderHomes();
  const found: PluginMarketplace[] = [];
  const seen = new Set<string>();
  for (const dir of homes) {
    const doc = await readJson(join(dir, "plugins", "known_marketplaces.json"));
    if (!doc || typeof doc !== "object") continue;
    for (const [name, entry] of Object.entries(doc)) {
      if (!entry || typeof entry !== "object" || seen.has(name)) continue;
      seen.add(name);
      const src = (entry as { source?: unknown }).source;
      const source =
        src && typeof src === "object"
          ? strField(src, "url") ?? strField(src, "repo") ?? strField(src, "path")
          : null;
      found.push({
        name,
        source,
        location: strField(entry, "installLocation"),
        removable: false,
      });
    }
  }
  return found;
}

export async function setEnabled(id: string, enabled: boolean): Promise<PluginActionOutcome> {
  const homes = await qoderHomes();
  if (homes.length === 0) return { changed: false, message: null };
  let anyChanged = false;
  for (const dir of homes) {
    const installedDoc =
      (await readJson(join(dir, "plugins", "installed_plugins_v2.json"))) ??
      (await readJson(join(dir, "plugins", "installed_plugins.json")));
    const hasPlugin = installsFrom(installedDoc).some((p) => p.id === id);
    if (!hasPlugin && homes.length > 1) continue;

    const settingsFile = join(dir, "settings.json");
    const settings = ((await readJson(settingsFile)) ?? {}) as Record<string, any>;
    if (!settings.enabledPlugins || typeof settings.enabledPlugins !== "object") {
      settings.enabledPlugins = {};
    }
    if (settings.enabledPlugins[id] === enabled) continue;
    settings.enabledPlugins[id] = enabled;
    await mkdir(dir, { recursive: true });
    await writeFile(settingsFile, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
    anyChanged = true;
  }
  return { changed: anyChanged, message: null };
}
