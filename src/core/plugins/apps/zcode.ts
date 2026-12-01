import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PluginActionOutcome, PluginEntry, PluginMarketplace } from "../../../shared/plugins";
import { appsPath, homePath } from "../../paths";
import { childDirs, installsFrom, isDirectory, readJson, userScope } from "../../sources/mirrors/shared";
import { makeEntry, readManifestAny, resolvePluginIcon, resolveRemotePluginIcon, splitId, strField } from "../shared";

const MANIFEST_DIRS = [".claude-plugin", ".zcode-plugin", ""];
const OFFICIAL_MARKET = "zcode-plugins-official";

function zcodeCliDir() {
  return join(homePath(), ".zcode", "cli");
}

function zcodePackagesDir() {
  return join(appsPath(), "ZCode.app", "Contents", "Resources", "glm", "packages");
}

function i18nPick(record: unknown, key: string): string | null {
  if (!record || typeof record !== "object") return null;
  const map = (record as Record<string, unknown>)[key];
  if (!map || typeof map !== "object") return null;
  const obj = map as Record<string, unknown>;
  for (const locale of ["zh-CN", "zh", "en", "en-US"]) {
    const val = obj[locale];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
}

function humanizeSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

interface CatalogMeta {
  displayName: string | null;
  description: string | null;
  category: string | null;
  version: string | null;
  iconUrl: string | null;
}

const ZCODE_ICON_CDN = "https://cdn-zcode.z.ai/zcode/official-plugin/assets/";

async function loadIconSourcesMap(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const doc = await readJson(join(zcodeCliDir(), "plugins", "icon-sources.json"));
  const items = Array.isArray(doc) ? doc : [];
  for (const item of items) {
    const name = strField(item, "name");
    const rel = strField(item, "icon");
    if (name && rel) map.set(name, `${ZCODE_ICON_CDN}${rel.replace(/^\/+/, "")}`);
  }
  return map;
}

async function loadMarketplaceMeta(): Promise<Map<string, CatalogMeta>> {
  const map = new Map<string, CatalogMeta>();
  const marketsDir = join(zcodeCliDir(), "plugins", "marketplaces");
  for (const dir of await childDirs(marketsDir)) {
    const marketName = dir.split(/[\\/]/).pop() ?? "";
    const doc =
      (await readJson(join(dir, ".claude-plugin", "marketplace.json"))) ??
      (await readJson(join(dir, "marketplace.json")));
    const plugins = Array.isArray(doc?.plugins) ? doc.plugins : [];
    for (const item of plugins) {
      const name = strField(item, "name");
      if (!name) continue;
      map.set(`${name}@${marketName}`, {
        displayName: i18nPick(item, "displayName_i18n") ?? strField(item, "displayName"),
        description: i18nPick(item, "description_i18n") ?? strField(item, "description"),
        category: strField(item, "category"),
        version: strField(item, "version"),
        iconUrl: strField(item, "icon"),
      });
    }
  }
  return map;
}

async function readManifestI18nDescription(dir: string): Promise<string | null> {
  for (const sub of MANIFEST_DIRS) {
    const file = sub ? join(dir, sub, "plugin.json") : join(dir, "plugin.json");
    const doc = await readJson(file);
    if (!doc) continue;
    const localized = i18nPick(doc, "description_i18n");
    if (localized) return localized;
    const raw = strField(doc, "description");
    if (raw) return raw;
  }
  return null;
}

function isHiddenInternal(item: Record<string, unknown>, name: string): boolean {
  if (name === "node-repl-host") return true;
  if (item.hidden === true || item.internal === true) return true;
  const desc = strField(item, "description") ?? "";
  if (desc.includes("Not user-facing")) return true;
  return false;
}

export async function listInstalled(): Promise<PluginEntry[]> {
  const cliDir = zcodeCliDir();
  const config = (await readJson(join(cliDir, "config.json"))) ?? {};
  const enabledMap =
    config.plugins?.enabledPlugins && typeof config.plugins.enabledPlugins === "object"
      ? (config.plugins.enabledPlugins as Record<string, unknown>)
      : {};
  const suppressed = new Set<string>(
    Array.isArray(config.plugins?.suppressedBuiltins)
      ? config.plugins.suppressedBuiltins.filter((x: unknown): x is string => typeof x === "string")
      : [],
  );

  const [marketMeta, iconSources] = await Promise.all([loadMarketplaceMeta(), loadIconSourcesMap()]);
  const found: PluginEntry[] = [];
  const remoteTargets: { entry: PluginEntry; url: string }[] = [];
  const seen = new Set<string>();

  // 1. 用户已安装插件（installed_plugins.json）
  const installedDoc = await readJson(join(cliDir, "plugins", "installed_plugins.json"));
  const rawList = Array.isArray(installedDoc?.plugins) ? installedDoc.plugins : [];
  const rawById = new Map<string, Record<string, unknown>>();
  for (const item of rawList) {
    if (item && typeof item === "object" && typeof item.id === "string") rawById.set(item.id, item as Record<string, unknown>);
  }

  for (const plugin of installsFrom(installedDoc)) {
    if (!userScope(plugin)) continue;
    const raw = rawById.get(plugin.id);
    const [fallbackName, fallbackMarket] = splitId(plugin.id);
    const name = strField(raw, "name") ?? fallbackName;
    const marketplace = strField(raw, "marketplace") ?? fallbackMarket;
    const mkt = marketMeta.get(plugin.id) ?? marketMeta.get(`${name}@${marketplace}`);
    const manifest = await readManifestAny(plugin.installPath, MANIFEST_DIRS);
    const icon = await resolvePluginIcon(plugin.installPath, manifest.icon);
    const manifestDesc = await readManifestI18nDescription(plugin.installPath);
    const enabled =
      plugin.enabled !== false &&
      enabledMap[plugin.id] !== false &&
      !suppressed.has(plugin.id);
    seen.add(plugin.id);
    const entry = makeEntry({
      id: plugin.id,
      name,
      marketplace,
      displayName: mkt?.displayName ?? manifest.displayName ?? humanizeSlug(name),
      version: strField(raw, "version") ?? manifest.version ?? mkt?.version ?? null,
      description: mkt?.description ?? manifestDesc ?? manifest.description ?? null,
      category: mkt?.category ?? manifest.category ?? null,
      installed: true,
      enabled,
      builtin: false,
      scope: plugin.scope ?? "user",
      manageable: true,
      removable: false,
      installable: true,
      installPath: plugin.installPath,
      icon,
      updatedAt: strField(raw, "updatedAt") ?? strField(raw, "installedAt"),
    });
    found.push(entry);
    const remoteIconUrl = mkt?.iconUrl ?? iconSources.get(name) ?? null;
    if (!icon && remoteIconUrl) remoteTargets.push({ entry, url: remoteIconUrl });
  }

  // 2. 内置插件：优先读 ZCode 官方生成的 bundled-marketplace.json（含完整中英文显示名与简介）
  const bundledDoc = await readJson(join(cliDir, "plugins", "marketplaces", OFFICIAL_MARKET, "bundled-marketplace.json"));
  const bundledPlugins = Array.isArray(bundledDoc?.manifest?.plugins)
    ? (bundledDoc.manifest.plugins as Record<string, unknown>[])
    : Array.isArray(bundledDoc?.plugins)
      ? (bundledDoc.plugins as Record<string, unknown>[])
      : null;

  if (bundledPlugins && bundledPlugins.length > 0) {
    for (const item of bundledPlugins) {
      if (!item || typeof item !== "object") continue;
      const name = strField(item, "name");
      if (!name || isHiddenInternal(item, name)) continue;
      const id = `${name}@${OFFICIAL_MARKET}`;
      if (seen.has(id) || suppressed.has(id)) continue;
      seen.add(id);
      const enabled = enabledMap[id] !== false;
      const cachePath = strField(item, "cachePath");
      const localIcon = await resolvePluginIcon(cachePath);
      const entry = makeEntry({
        id,
        name,
        marketplace: OFFICIAL_MARKET,
        displayName: i18nPick(item, "displayName_i18n") ?? strField(item, "displayName") ?? humanizeSlug(name),
        version: strField(item, "version"),
        description: i18nPick(item, "description_i18n") ?? strField(item, "description"),
        category: strField(item, "category"),
        installed: true,
        enabled,
        builtin: true,
        scope: "user",
        manageable: true,
        removable: false,
        installable: false,
        installPath: cachePath,
        icon: localIcon,
      });
      found.push(entry);
      const remoteIconUrl = strField(item, "icon") ?? iconSources.get(name) ?? null;
      if (!localIcon && remoteIconUrl) remoteTargets.push({ entry, url: remoteIconUrl });
    }
  } else {
    // 回退：直接扫描 macOS ZCode.app 内的 packages 目录
    const packagesDir = zcodePackagesDir();
    if (process.platform === "darwin" && (await isDirectory(packagesDir))) {
      for (const dir of await childDirs(packagesDir)) {
        const manifest = await readManifestAny(dir, MANIFEST_DIRS);
        if (!manifest.name || manifest.name === "node-repl-host") continue;
        const id = `${manifest.name}@${OFFICIAL_MARKET}`;
        if (seen.has(id) || suppressed.has(id)) continue;
        seen.add(id);
        const manifestDesc = await readManifestI18nDescription(dir);
        const localIcon = await resolvePluginIcon(dir, manifest.icon);
        const entry = makeEntry({
          id,
          name: manifest.name,
          marketplace: OFFICIAL_MARKET,
          displayName: manifest.displayName ?? humanizeSlug(manifest.name),
          version: manifest.version ?? null,
          description: manifestDesc ?? manifest.description ?? null,
          category: manifest.category ?? null,
          installed: true,
          enabled: enabledMap[id] !== false,
          builtin: true,
          scope: "user",
          manageable: true,
          removable: false,
          installable: false,
          installPath: dir,
          icon: localIcon,
        });
        found.push(entry);
        const remoteIconUrl = iconSources.get(manifest.name) ?? null;
        if (!localIcon && remoteIconUrl) remoteTargets.push({ entry, url: remoteIconUrl });
      }
    }
  }

  if (remoteTargets.length > 0) {
    await Promise.all(
      remoteTargets.map(async ({ entry, url }) => {
        const icon = await resolveRemotePluginIcon(url);
        if (icon) entry.icon = icon;
      }),
    );
  }

  return found;
}

export async function listCatalog(): Promise<PluginEntry[]> {
  const marketplacesDir = join(zcodeCliDir(), "plugins", "marketplaces");
  const dirs = await childDirs(marketplacesDir);
  const found: PluginEntry[] = [];
  for (const dir of dirs) {
    const marketName = dir.split(/[\\/]/).pop() ?? "";
    const doc =
      (await readJson(join(dir, ".claude-plugin", "marketplace.json"))) ??
      (await readJson(join(dir, "marketplace.json")));
    const plugins = Array.isArray(doc?.plugins) ? doc.plugins : [];
    for (const item of plugins) {
      const name = strField(item, "name");
      if (!name) continue;
      found.push(
        makeEntry({
          id: `${name}@${marketName}`,
          name,
          marketplace: marketName,
          displayName: i18nPick(item, "displayName_i18n") ?? strField(item, "displayName") ?? humanizeSlug(name),
          version: strField(item, "version"),
          description: i18nPick(item, "description_i18n") ?? strField(item, "description"),
          category: strField(item, "category"),
          installable: false,
          removable: false,
        }),
      );
    }
  }
  return found;
}

export async function listMarketplaces(): Promise<PluginMarketplace[]> {
  const doc = await readJson(join(zcodeCliDir(), "plugins", "known_marketplaces.json"));
  const items = Array.isArray(doc?.marketplaces) ? doc.marketplaces : [];
  const found: PluginMarketplace[] = [];
  for (const item of items) {
    const name = strField(item, "name") ?? strField(item, "id");
    if (!name) continue;
    const src = item && typeof item === "object" ? (item as { source?: unknown }).source : null;
    const source =
      src && typeof src === "object"
        ? strField(src, "url") ?? strField(src, "repo") ?? strField(src, "path")
        : null;
    found.push({
      name,
      source,
      location: join(zcodeCliDir(), "plugins", "marketplaces", name),
      removable: false,
    });
  }
  return found;
}

export async function setEnabled(id: string, enabled: boolean): Promise<PluginActionOutcome> {
  const configFile = join(zcodeCliDir(), "config.json");
  const config = ((await readJson(configFile)) ?? {}) as Record<string, any>;
  if (!config.plugins || typeof config.plugins !== "object") config.plugins = {};
  if (!config.plugins.enabledPlugins || typeof config.plugins.enabledPlugins !== "object") {
    config.plugins.enabledPlugins = {};
  }
  const prevFlag = config.plugins.enabledPlugins[id];
  const suppressed: string[] = Array.isArray(config.plugins.suppressedBuiltins)
    ? [...config.plugins.suppressedBuiltins]
    : [];
  const wasSuppressed = suppressed.includes(id);

  config.plugins.enabledPlugins[id] = enabled;
  if (enabled && wasSuppressed) {
    config.plugins.suppressedBuiltins = suppressed.filter((item) => item !== id);
  }

  const changed = prevFlag !== enabled || (enabled && wasSuppressed);
  if (changed) {
    await mkdir(zcodeCliDir(), { recursive: true });
    await writeFile(configFile, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  }
  return { changed, message: null };
}
