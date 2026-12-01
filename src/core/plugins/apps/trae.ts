import { mkdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PluginActionOutcome, PluginEntry } from "../../../shared/plugins";
import { onCoreConfigured } from "../../context";
import { homePath, managerHomePath } from "../../paths";
import { isDirectory, readJson } from "../../sources/mirrors/shared";
import { makeEntry, resolvePluginIcon, resolveRemotePluginIcon, strField } from "../shared";

const TRAE_MANIFEST_FILES = [".trae-plugin/plugin.json", "plugin.json"];
const TRAE_MARKET_API: Record<"cn" | "global", string> = {
  cn: "https://api.trae.com.cn/extensions/api/-/plugin/list",
  global: "https://api.trae.ai/extensions/api/-/plugin/list",
};
const MARKET_MEM_TTL_MS = 30 * 60 * 1000;
const MARKET_DISK_TTL_MS = 24 * 60 * 60 * 1000;

interface TraeMarketMeta {
  iconUrl: string | null;
  displayName: string | null;
  description: string | null;
}

const marketMemCache = new Map<string, { fetchedAt: number; items: Map<string, TraeMarketMeta> }>();
const marketInflight = new Map<string, Promise<Map<string, TraeMarketMeta>>>();
onCoreConfigured(() => {
  marketMemCache.clear();
  marketInflight.clear();
});

async function traeHomes(): Promise<Array<{ dir: string; variant: "cn" | "global" }>> {
  const home = homePath();
  const candidates: Array<{ dir: string; variant: "cn" | "global" }> = [
    { dir: join(home, ".trae"), variant: "global" },
    { dir: join(home, ".trae-cn"), variant: "cn" },
  ];
  const existing: Array<{ dir: string; variant: "cn" | "global" }> = [];
  for (const item of candidates) {
    if (await isDirectory(item.dir)) existing.push(item);
  }
  return existing;
}

function isTraeEnabled(configPlugins: Record<string, unknown>, id: string): boolean {
  const entry = configPlugins[id];
  if (!entry || typeof entry !== "object") return true;
  const obj = entry as Record<string, unknown>;
  if (typeof obj.user_enabled === "boolean") return obj.user_enabled;
  if (typeof obj.app_origin_enabled === "boolean") return obj.app_origin_enabled;
  return true;
}

function pickTraeLocale(map: unknown): string | null {
  if (!map || typeof map !== "object") return null;
  const obj = map as Record<string, unknown>;
  for (const key of ["zh-cn", "zh-CN", "zh", "en", "en-US"]) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
}

async function readTraeDiskManifest(installPath: string | null): Promise<Record<string, any> | null> {
  if (!installPath) return null;
  for (const rel of TRAE_MANIFEST_FILES) {
    const doc = await readJson(join(installPath, rel));
    if (doc) return doc;
  }
  return null;
}

function indexMarketMeta(entries: Record<string, TraeMarketMeta>): Map<string, TraeMarketMeta> {
  const map = new Map<string, TraeMarketMeta>();
  for (const [k, v] of Object.entries(entries)) {
    if (v && typeof v === "object") map.set(k, v);
  }
  return map;
}

/**
 * 拉取 Trae 官方插件市场公开元数据（图标 URL 与中文化名称），并持久化缓存到管理器数据目录，
 * 用于补齐本地插件包缺失图标或只含纯文字白底占位 SVG 的插件（如 trae-design / office-plugin-mac 等）。
 */
async function loadTraeMarketMeta(variant: "cn" | "global"): Promise<Map<string, TraeMarketMeta>> {
  const now = Date.now();
  const mem = marketMemCache.get(variant);
  if (mem && now - mem.fetchedAt < MARKET_MEM_TTL_MS) return mem.items;

  const inflight = marketInflight.get(variant);
  if (inflight) return inflight;

  const task = (async (): Promise<Map<string, TraeMarketMeta>> => {
    const cacheDir = join(managerHomePath(), "plugin-icons");
    const cacheFile = join(cacheDir, `trae-market-${variant}.json`);
    let diskFallback: Map<string, TraeMarketMeta> | null = null;

    const info = await stat(cacheFile).catch(() => null);
    if (info?.isFile()) {
      const cached = await readJson(cacheFile);
      if (cached && typeof cached === "object" && cached.items && typeof cached.items === "object") {
        diskFallback = indexMarketMeta(cached.items as Record<string, TraeMarketMeta>);
        if (now - info.mtimeMs < MARKET_DISK_TTL_MS) {
          marketMemCache.set(variant, { fetchedAt: now, items: diskFallback });
          return diskFallback;
        }
      }
    }

    const baseUrl = TRAE_MARKET_API[variant];
    const itemsObj: Record<string, TraeMarketMeta> = {};
    let fetchedAny = false;
    let pageToken = "";

    try {
      for (let page = 0; page < 8; page += 1) {
        const qs = new URLSearchParams({ page_size: "200", full_sync: "true" });
        if (pageToken) qs.set("page_token", pageToken);
        const resp = await fetch(`${baseUrl}?${qs.toString()}`, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(5000),
        });
        if (!resp.ok) break;
        const json = (await resp.json()) as { data?: { plugins?: unknown[]; next_page_token?: unknown } };
        const plugins = Array.isArray(json?.data?.plugins) ? json.data.plugins : [];
        if (plugins.length > 0) fetchedAny = true;
        for (const raw of plugins) {
          if (!raw || typeof raw !== "object") continue;
          const p = raw as Record<string, unknown>;
          const fullName = strField(p, "name");
          const originName = strField(p, "origin_plugin_name");
          const i18n = p.i18n && typeof p.i18n === "object" ? (p.i18n as Record<string, unknown>) : null;
          const rawDisplay = pickTraeLocale(i18n?.display_name) ?? strField(p, "display_name");
          const meta: TraeMarketMeta = {
            iconUrl: strField(p, "icon_url") ?? strField(p, "icon"),
            displayName: rawDisplay && rawDisplay !== originName && rawDisplay !== fullName ? rawDisplay : null,
            description: pickTraeLocale(i18n?.description) ?? strField(p, "description"),
          };
          if (fullName && !itemsObj[fullName]) itemsObj[fullName] = meta;
          if (originName && !itemsObj[originName]) itemsObj[originName] = meta;
        }
        const next = strField(json?.data, "next_page_token");
        if (!next || next === pageToken || plugins.length === 0) break;
        pageToken = next;
      }
    } catch {
      // 网络不可用时静默回退到本地缓存或空表
    }

    if (fetchedAny) {
      const map = indexMarketMeta(itemsObj);
      marketMemCache.set(variant, { fetchedAt: now, items: map });
      await mkdir(cacheDir, { recursive: true }).catch(() => undefined);
      await writeFile(cacheFile, JSON.stringify({ updatedAt: now, items: itemsObj }), "utf8").catch(() => undefined);
      return map;
    }

    const fallback = diskFallback ?? new Map<string, TraeMarketMeta>();
    marketMemCache.set(variant, { fetchedAt: now, items: fallback });
    return fallback;
  })().finally(() => {
    marketInflight.delete(variant);
  });

  marketInflight.set(variant, task);
  return task;
}

interface PendingTraePlugin {
  variant: "cn" | "global";
  originName: string;
  entry: PluginEntry;
}

export async function listInstalled(): Promise<PluginEntry[]> {
  const homes = await traeHomes();
  const pending: PendingTraePlugin[] = [];
  const seen = new Set<string>();
  const variantsNeedingMeta = new Set<"cn" | "global">();

  for (const { dir, variant } of homes) {
    const installedDoc = await readJson(join(dir, "installed-plugins.json"));
    const configDoc = await readJson(join(dir, "plugin-config.json"));
    const configPlugins =
      configDoc?.plugins && typeof configDoc.plugins === "object"
        ? (configDoc.plugins as Record<string, unknown>)
        : {};
    const marketplaces = Array.isArray(installedDoc?.data?.marketplaces)
      ? (installedDoc.data.marketplaces as unknown[])
      : [];

    for (const market of marketplaces) {
      if (!market || typeof market !== "object") continue;
      const mObj = market as { marketplace?: unknown; plugins?: unknown };
      const marketName = strField(mObj.marketplace, "name") ?? "";
      const plugins = Array.isArray(mObj.plugins) ? mObj.plugins : [];
      for (const item of plugins) {
        if (!item || typeof item !== "object") continue;
        const id = strField(item, "plugin_id") ?? strField(item, "name");
        if (!id || seen.has(id)) continue;
        seen.add(id);

        const originName = strField(item, "origin_plugin_name") ?? id;
        const src = (item as { source?: unknown }).source;
        const installPath = strField(src, "path");
        const disk = await readTraeDiskManifest(installPath);
        if (disk?.hidden === true || disk?.visibility === "hidden") continue;

        const diskIface = disk?.interface && typeof disk.interface === "object" ? disk.interface : null;
        const itemIface = (item as { interface?: unknown }).interface;
        const rawDisplay =
          pickTraeLocale(disk?.i18n?.display_name) ??
          strField(diskIface, "displayName") ??
          strField(diskIface, "display_name") ??
          strField(itemIface, "display_name") ??
          strField(item, "display_name");
        const displayName = rawDisplay && rawDisplay !== originName && rawDisplay !== id ? rawDisplay : null;

        const description =
          pickTraeLocale(disk?.i18n?.description) ??
          strField(diskIface, "shortDescription") ??
          strField(disk, "description") ??
          strField(item, "description");

        const category =
          strField(diskIface, "category") ??
          strField(disk, "category") ??
          strField(item, "category");

        const keywords = Array.isArray(disk?.keywords)
          ? disk.keywords.filter((k: unknown): k is string => typeof k === "string")
          : [];

        const iconRel =
          strField(diskIface, "logo") ??
          strField(disk, "logo") ??
          strField(disk, "icon") ??
          strField(diskIface, "composerIcon") ??
          strField(itemIface, "logo");
        const icon = await resolvePluginIcon(installPath, iconRel);
        if (!icon || !displayName) variantsNeedingMeta.add(variant);

        pending.push({
          variant,
          originName,
          entry: makeEntry({
            id,
            name: originName,
            marketplace: strField(item, "registry") ?? marketName,
            displayName,
            version: strField(item, "version") ?? strField(disk, "version"),
            description,
            category,
            installed: true,
            enabled: isTraeEnabled(configPlugins, id),
            builtin: keywords.includes("builtin"),
            manageable: true,
            removable: false,
            installable: false,
            installPath,
            icon,
          }),
        });
      }
    }
  }

  if (variantsNeedingMeta.size > 0) {
    const metaByVariant = new Map<"cn" | "global", Map<string, TraeMarketMeta>>();
    await Promise.all(
      Array.from(variantsNeedingMeta).map(async (variant) => {
        metaByVariant.set(variant, await loadTraeMarketMeta(variant));
      }),
    );

    await Promise.all(
      pending.map(async ({ variant, originName, entry }) => {
        const meta = metaByVariant.get(variant)?.get(entry.id) ?? metaByVariant.get(variant)?.get(originName);
        if (!meta) return;
        if (!entry.displayName && meta.displayName) entry.displayName = meta.displayName;
        if (!entry.description && meta.description) entry.description = meta.description;
        if (!entry.icon && meta.iconUrl) {
          entry.icon = await resolveRemotePluginIcon(meta.iconUrl);
        }
      }),
    );
  }

  return pending.map((p) => p.entry);
}

export async function setEnabled(id: string, enabled: boolean): Promise<PluginActionOutcome> {
  const homes = await traeHomes();
  if (homes.length === 0) return { changed: false, message: null };
  let anyChanged = false;
  for (const { dir } of homes) {
    const installedDoc = await readJson(join(dir, "installed-plugins.json"));
    const marketplaces = Array.isArray(installedDoc?.data?.marketplaces) ? installedDoc.data.marketplaces : [];
    const hasPlugin = marketplaces.some((m: any) =>
      Array.isArray(m?.plugins) && m.plugins.some((p: any) => p?.plugin_id === id || p?.name === id),
    );
    if (!hasPlugin && homes.length > 1) continue;

    const configFile = join(dir, "plugin-config.json");
    const doc = ((await readJson(configFile)) ?? {}) as Record<string, any>;
    if (!doc.plugins || typeof doc.plugins !== "object") doc.plugins = {};
    const prev = doc.plugins[id] && typeof doc.plugins[id] === "object" ? { ...doc.plugins[id] } : {};
    if (prev.user_enabled === enabled) continue;
    doc.plugins[id] = { ...prev, user_enabled: enabled };
    await mkdir(dir, { recursive: true });
    await writeFile(configFile, JSON.stringify(doc, null, 2), "utf8");
    anyChanged = true;
  }
  return { changed: anyChanged, message: null };
}
