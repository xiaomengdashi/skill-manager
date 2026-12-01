import { mkdir, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { PluginEntry, PluginMarketplace } from "../../../shared/plugins";
import { onCoreConfigured } from "../../context";
import { homePath, managerHomePath } from "../../paths";
import { childDirs, isDirectory, isFile, readJson, readJsonc } from "../../sources/mirrors/shared";
import { makeEntry, resolvePluginIcon, resolveRemotePluginIcon, strField } from "../shared";

const CURSOR_MANIFEST_FILES = [
  ".cursor-plugin/plugin.json",
  ".claude-plugin/plugin.json",
  ".codex-plugin/plugin.json",
  "plugin.json",
];
const CURSOR_MARKETPLACE_FILES = [
  ".cursor-plugin/marketplace.json",
  ".claude-plugin/marketplace.json",
  "marketplace.json",
];
const CURSOR_MARKETPLACE_URL = "https://cursor.com/marketplace";
const MARKET_MEM_TTL_MS = 30 * 60 * 1000;
const MARKET_DISK_TTL_MS = 24 * 60 * 60 * 1000;
const FULL_SHA_RE = /^[0-9a-f]{40}$/i;

interface CursorMarketMeta {
  displayName: string | null;
  logoUrl: string | null;
}

const marketMetaMem = new Map<string, { fetchedAt: number; items: Map<string, CursorMarketMeta> }>();
let marketMetaInflight: Promise<Map<string, CursorMarketMeta>> | null = null;
onCoreConfigured(() => {
  marketMetaMem.clear();
  marketMetaInflight = null;
});

function parseCursorMarketplaceHtml(html: string): Record<string, CursorMarketMeta> {
  const unescaped = html.replace(/\\"/g, '"');
  const matches = [...unescaped.matchAll(/\{"id":"\d+","name":"([^"]+)","displayName":"([^"]*)"/g)];
  const items: Record<string, CursorMarketMeta> = {};
  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    const name = m[1];
    const displayName = m[2] || null;
    if (!name || items[name]) continue;
    const start = m.index ?? 0;
    const end = Math.min(start + 4000, i + 1 < matches.length ? (matches[i + 1].index ?? unescaped.length) : unescaped.length);
    const seg = unescaped.slice(start, end);
    const logoUrl = /"logoUrl":"(https:\/\/[^"]+)"/.exec(seg)?.[1] ?? null;
    if (logoUrl || displayName) {
      items[name] = { displayName, logoUrl };
    }
  }
  return items;
}

function indexCursorMeta(raw: Record<string, CursorMarketMeta>): Map<string, CursorMarketMeta> {
  const map = new Map<string, CursorMarketMeta>();
  for (const [k, v] of Object.entries(raw)) {
    if (v && typeof v === "object") map.set(k, v);
  }
  return map;
}

async function loadCursorMarketplaceMeta(): Promise<Map<string, CursorMarketMeta>> {
  const now = Date.now();
  const cached = marketMetaMem.get("public");
  if (cached && now - cached.fetchedAt < MARKET_MEM_TTL_MS) return cached.items;
  if (marketMetaInflight) return marketMetaInflight;

  const task = (async (): Promise<Map<string, CursorMarketMeta>> => {
    const cacheDir = join(managerHomePath(), "plugin-icons");
    const cacheFile = join(cacheDir, "cursor-market-meta.json");
    let diskFallback: Map<string, CursorMarketMeta> | null = null;

    const info = await stat(cacheFile).catch(() => null);
    if (info?.isFile()) {
      const doc = await readJson(cacheFile);
      if (doc && typeof doc === "object" && doc.items && typeof doc.items === "object") {
        diskFallback = indexCursorMeta(doc.items as Record<string, CursorMarketMeta>);
        if (now - info.mtimeMs < MARKET_DISK_TTL_MS) {
          marketMetaMem.set("public", { fetchedAt: now, items: diskFallback });
          return diskFallback;
        }
      }
    }

    try {
      const resp = await fetch(CURSOR_MARKETPLACE_URL, {
        headers: { Accept: "text/html" },
        signal: AbortSignal.timeout(20_000),
      });
      if (resp.ok) {
        const html = await resp.text();
        const itemsObj = parseCursorMarketplaceHtml(html);
        if (Object.keys(itemsObj).length > 0) {
          const map = indexCursorMeta(itemsObj);
          marketMetaMem.set("public", { fetchedAt: now, items: map });
          await mkdir(cacheDir, { recursive: true }).catch(() => undefined);
          await writeFile(cacheFile, JSON.stringify({ updatedAt: now, items: itemsObj }), "utf8").catch(() => undefined);
          return map;
        }
      }
    } catch {
      // 离线或超时时回退到本地缓存或空表
    }

    const fallback = diskFallback ?? new Map<string, CursorMarketMeta>();
    marketMetaMem.set("public", { fetchedAt: now, items: fallback });
    return fallback;
  })().finally(() => {
    marketMetaInflight = null;
  });

  marketMetaInflight = task;
  return task;
}

function githubOwnerFromSource(source: string | null | undefined): string | null {
  if (!source) return null;
  const m = /^(?:https?:\/\/)?github\.com\/([^/\s]+)\/[^/\s]+/i.exec(source.trim());
  return m?.[1] ?? null;
}

interface CursorManifest {
  name: string | null;
  displayName: string | null;
  version: string | null;
  description: string | null;
  category: string | null;
  iconField: string | null;
  excluded: boolean;
}

function formatDirVersion(dirName: string): string | null {
  const trimmed = dirName.trim();
  if (!trimmed) return null;
  if (FULL_SHA_RE.test(trimmed)) return trimmed.slice(0, 12);
  return trimmed.replace(/^release_v/i, "");
}

async function readCursorManifest(dir: string, fallbackName: string): Promise<CursorManifest> {
  for (const rel of CURSOR_MANIFEST_FILES) {
    const doc = await readJsonc(join(dir, rel));
    if (!doc || typeof doc !== "object") continue;
    const minClients =
      doc.minClientVersions && typeof doc.minClientVersions === "object"
        ? (doc.minClientVersions as Record<string, unknown>)
        : null;
    const excluded =
      doc.hidden === true ||
      doc.visibility === "hidden" ||
      minClients?.cursor === "never";
    const iface = doc.interface && typeof doc.interface === "object" ? doc.interface : null;
    return {
      name: strField(doc, "name"),
      displayName: strField(doc, "displayName") ?? strField(iface, "displayName"),
      version: strField(doc, "version"),
      description: strField(doc, "description") ?? strField(iface, "shortDescription"),
      category: strField(doc, "category") ?? strField(iface, "category"),
      iconField:
        strField(iface, "logo") ??
        strField(doc, "logo") ??
        strField(doc, "icon") ??
        strField(iface, "composerIcon"),
      excluded,
    };
  }

  for (const rel of CURSOR_MARKETPLACE_FILES) {
    const doc = await readJson(join(dir, rel));
    if (!doc || typeof doc !== "object") continue;
    const plugins = Array.isArray(doc.plugins) ? (doc.plugins as unknown[]) : [];
    const matched =
      plugins.find((p) => strField(p, "name") === fallbackName) ??
      (plugins.length === 1 ? plugins[0] : null);
    const meta = doc.metadata && typeof doc.metadata === "object" ? doc.metadata : null;
    return {
      name: strField(matched, "name") ?? strField(doc, "name"),
      displayName: strField(matched, "displayName") ?? strField(doc, "displayName"),
      version: strField(matched, "version") ?? strField(meta, "version") ?? strField(doc, "version"),
      description: strField(matched, "description") ?? strField(meta, "description") ?? strField(doc, "description"),
      category: strField(matched, "category"),
      iconField: strField(matched, "logo") ?? strField(matched, "icon"),
      excluded: false,
    };
  }

  const pkg = await readJson(join(dir, "package.json"));
  return {
    name: strField(pkg, "name"),
    displayName: null,
    version: strField(pkg, "version"),
    description: strField(pkg, "description"),
    category: null,
    iconField: null,
    excluded: false,
  };
}

async function pickLatestVersionDir(pluginDir: string): Promise<{ dir: string; name: string; mtimeMs: number } | null> {
  const dirs = await childDirs(pluginDir);
  let bestComplete: { dir: string; name: string; mtimeMs: number } | null = null;
  let bestAny: { dir: string; name: string; mtimeMs: number } | null = null;

  for (const dir of dirs) {
    const marker = join(dir, ".cache-complete");
    const markerInfo = await stat(marker).catch(() => null);
    const dirInfo = markerInfo ?? (await stat(dir).catch(() => null));
    const mtimeMs = dirInfo?.mtimeMs ?? 0;
    const candidate = { dir, name: basename(dir), mtimeMs };
    if (markerInfo?.isFile()) {
      if (!bestComplete || candidate.mtimeMs > bestComplete.mtimeMs) bestComplete = candidate;
    }
    if (!bestAny || candidate.mtimeMs > bestAny.mtimeMs) bestAny = candidate;
  }
  return bestComplete ?? bestAny;
}

async function resolveCursorIcon(installPath: string, iconField: string | null): Promise<string | null> {
  const local = await resolvePluginIcon(installPath, iconField);
  if (local) return local;
  if (iconField && /^https:\/\//i.test(iconField.trim())) {
    return resolveRemotePluginIcon(iconField);
  }
  return null;
}

interface DiscoveredMarketplace {
  name: string;
  source: string | null;
  location: string;
  plugins: unknown[];
}

async function discoverCursorMarketplaces(): Promise<DiscoveredMarketplace[]> {
  const root = join(homePath(), ".cursor", "plugins", "marketplaces");
  if (!(await isDirectory(root))) return [];

  const found: DiscoveredMarketplace[] = [];
  const seen = new Set<string>();

  async function tryReadMarketplace(dir: string, sourceHint: string | null): Promise<boolean> {
    for (const rel of CURSOR_MARKETPLACE_FILES) {
      const file = join(dir, rel);
      if (!(await isFile(file))) continue;
      const doc = await readJson(file);
      if (!doc || typeof doc !== "object") continue;
      const name = strField(doc, "name") ?? basename(dir);
      if (!name || seen.has(name)) return true;
      seen.add(name);
      found.push({
        name,
        source: sourceHint,
        location: dir,
        plugins: Array.isArray(doc.plugins) ? (doc.plugins as unknown[]) : [],
      });
      return true;
    }
    return false;
  }

  for (const top of await childDirs(root)) {
    const topName = basename(top);
    if (topName.startsWith("_")) continue;
    if (await tryReadMarketplace(top, null)) continue;

    // 常见结构：marketplaces/<host>/<owner>/<repo>/<rev>
    for (const ownerDir of await childDirs(top)) {
      const owner = basename(ownerDir);
      for (const repoDir of await childDirs(ownerDir)) {
        const repo = basename(repoDir);
        const source = `${topName}/${owner}/${repo}`;
        if (await tryReadMarketplace(repoDir, source)) continue;
        const latest = await pickLatestVersionDir(repoDir);
        if (latest) await tryReadMarketplace(latest.dir, source);
      }
    }
  }

  return found;
}

export async function listInstalled(): Promise<PluginEntry[]> {
  const pluginsRoot = join(homePath(), ".cursor", "plugins");
  if (!(await isDirectory(pluginsRoot))) return [];

  const found: PluginEntry[] = [];
  const seen = new Set<string>();

  // 1. 缓存的市场插件：~/.cursor/plugins/cache/<marketplace>/<plugin>/<version>
  const cacheRoot = join(pluginsRoot, "cache");
  for (const mktDir of await childDirs(cacheRoot)) {
    const marketplace = basename(mktDir);
    for (const pluginDir of await childDirs(mktDir)) {
      const folderName = basename(pluginDir);
      const picked = await pickLatestVersionDir(pluginDir);
      if (!picked) continue;
      const manifest = await readCursorManifest(picked.dir, folderName);
      if (manifest.excluded) continue;
      const name = manifest.name ?? folderName;
      const id = `${name}@${marketplace}`;
      if (seen.has(id)) continue;
      seen.add(id);

      const icon = await resolveCursorIcon(picked.dir, manifest.iconField);
      const displayName = manifest.displayName && manifest.displayName !== name ? manifest.displayName : null;
      found.push(
        makeEntry({
          id,
          name,
          marketplace,
          displayName,
          version: manifest.version ?? formatDirVersion(picked.name),
          description: manifest.description,
          category: manifest.category,
          installed: true,
          enabled: true,
          builtin: false,
          scope: "user",
          manageable: false,
          removable: false,
          installable: false,
          installPath: picked.dir,
          icon,
          updatedAt: picked.mtimeMs > 0 ? new Date(picked.mtimeMs).toISOString() : null,
        }),
      );
    }
  }

  // 2. 用户本地插件：~/.cursor/plugins/local/<plugin>
  const localRoot = join(pluginsRoot, "local");
  for (const dir of await childDirs(localRoot)) {
    const folderName = basename(dir);
    const manifest = await readCursorManifest(dir, folderName);
    if (manifest.excluded) continue;
    const name = manifest.name ?? folderName;
    const id = `${name}@local`;
    if (seen.has(id)) continue;
    seen.add(id);

    const icon = await resolveCursorIcon(dir, manifest.iconField);
    const info = await stat(dir).catch(() => null);
    const displayName = manifest.displayName && manifest.displayName !== name ? manifest.displayName : null;
    found.push(
      makeEntry({
        id,
        name,
        marketplace: "local",
        displayName,
        version: manifest.version,
        description: manifest.description,
        category: manifest.category,
        installed: true,
        enabled: true,
        builtin: false,
        scope: "local",
        manageable: false,
        removable: false,
        installable: false,
        installPath: dir,
        icon,
        updatedAt: info ? new Date(info.mtimeMs).toISOString() : null,
      }),
    );
  }

  // 3. 补齐缺失图标与展示名：同名复用 → Cursor 官方公开市场 logo → GitHub 市场作者头像
  const iconByName = new Map<string, string>();
  for (const entry of found) {
    if (entry.icon && !iconByName.has(entry.name)) iconByName.set(entry.name, entry.icon);
  }
  for (const entry of found) {
    if (!entry.icon && iconByName.has(entry.name)) entry.icon = iconByName.get(entry.name) ?? null;
  }

  const needsRemoteMeta = found.some((entry) => !entry.icon || !entry.displayName);
  if (needsRemoteMeta) {
    const [marketMeta, discoveredMarkets] = await Promise.all([
      loadCursorMarketplaceMeta(),
      discoverCursorMarketplaces(),
    ]);
    const ownerByMarket = new Map<string, string>();
    for (const mkt of discoveredMarkets) {
      const owner = githubOwnerFromSource(mkt.source);
      if (owner) ownerByMarket.set(mkt.name, owner);
    }

    await Promise.all(
      found.map(async (entry) => {
        const remote = marketMeta.get(entry.name);
        if (!entry.displayName && remote?.displayName && remote.displayName !== entry.name) {
          entry.displayName = remote.displayName;
        }
        if (!entry.icon && remote?.logoUrl) {
          entry.icon = await resolveRemotePluginIcon(remote.logoUrl);
        }
        if (!entry.icon) {
          const owner = ownerByMarket.get(entry.marketplace);
          if (owner) {
            entry.icon = await resolveRemotePluginIcon(`https://github.com/${encodeURIComponent(owner)}.png?size=128`);
          }
        }
      }),
    );
  }

  return found;
}

export async function listCatalog(): Promise<PluginEntry[]> {
  const markets = await discoverCursorMarketplaces();
  const found: PluginEntry[] = [];
  const seen = new Set<string>();
  for (const mkt of markets) {
    for (const item of mkt.plugins) {
      const name = strField(item, "name");
      if (!name) continue;
      const id = `${name}@${mkt.name}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const displayName = strField(item, "displayName");
      found.push(
        makeEntry({
          id,
          name,
          marketplace: mkt.name,
          displayName: displayName && displayName !== name ? displayName : null,
          version: strField(item, "version"),
          description: strField(item, "description"),
          category: strField(item, "category"),
          manageable: false,
          removable: false,
          installable: false,
        }),
      );
    }
  }
  return found;
}

export async function listMarketplaces(): Promise<PluginMarketplace[]> {
  const markets = await discoverCursorMarketplaces();
  return markets.map((m) => ({
    name: m.name,
    source: m.source,
    location: m.location,
    removable: false,
  }));
}
