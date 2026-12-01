import { ArrowUpCircle, Check, Copy, Download, FolderOpen, MoreHorizontal, Plus, Puzzle, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  PLUGIN_APP_FEATURES,
  PLUGIN_AUTH_REQUIRED,
  PLUGIN_CLI_NAME,
  PLUGIN_CLI_NOT_INSTALLED,
  PLUGIN_IN_USE,
  PLUGIN_LOGIN_COMMAND,
  PLUGIN_NEEDS_TERMINAL_CONFIRM,
  PLUGIN_UPDATE_NEEDS_REINSTALL,
  type PluginApp,
  type PluginEntry,
  type PluginMarketplace,
} from "../../../../shared/plugins";
import { ApiError, call } from "../../api";
import { AgentTile } from "../../components/AgentTile";
import {
  Badge,
  Button,
  Callout,
  ConfirmDialog,
  EmptyState,
  Field,
  Highlight,
  IconButton,
  Menu,
  Modal,
  Segmented,
  Spinner,
} from "../../components/ui";
import { shortPath } from "../../paths";
import { describe, useStore, useT } from "../../store";

type PluginsView = "installed" | "discover" | "marketplaces";
type StatusFilter = "all" | "enabled" | "disabled";

const LIST_WIDTH_KEY = "asm.pluginListWidth";
const PAGE_SIZE = 50;

const APP_META: Record<PluginApp, { label: string; tileKey: string }> = {
  claude: { label: "Claude Code", tileKey: "claude" },
  codex: { label: "Codex", tileKey: "codex" },
  cursor: { label: "Cursor", tileKey: "cursor" },
  grokbuild: { label: "Grok Build", tileKey: "grok-build" },
  mcode: { label: "MiniMax Code", tileKey: "minimax" },
  openclaw: { label: "OpenClaw", tileKey: "openclaw" },
  pi: { label: "Pi", tileKey: "pi" },
  agy: { label: "Antigravity", tileKey: "antigravity" },
  zcode: { label: "ZCode", tileKey: "zcode" },
  trae: { label: "Trae", tileKey: "trae" },
  qoder: { label: "Qoder", tileKey: "qoder" },
};

function pluginEntryKey(entry: PluginEntry): string {
  return `${entry.id}\0${entry.scope ?? ""}\0${entry.projectPath ?? ""}`;
}

function filterPlugins(entries: PluginEntry[], query: string, status: StatusFilter): PluginEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (status === "enabled" && !entry.enabled) return false;
    if (status === "disabled" && entry.enabled) return false;
    if (!q) return true;
    return [entry.id, entry.name, entry.displayName, entry.description, entry.category, entry.marketplace, entry.projectPath]
      .some((field) => field?.toLowerCase().includes(q));
  });
}

function formatDate(raw?: string | null): string | null {
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatPluginError(error: unknown, app: PluginApp, t: ReturnType<typeof useT>): string {
  const msg = error instanceof Error ? error.message : String(error);
  const pluginCode =
    error instanceof ApiError && typeof error.failure.params?.pluginCode === "string"
      ? error.failure.params.pluginCode
      : msg;
  if (pluginCode === PLUGIN_CLI_NOT_INSTALLED) {
    return t("plugins.cliNotInstalled", { cli: PLUGIN_CLI_NAME[app] });
  }
  if (pluginCode === PLUGIN_AUTH_REQUIRED) {
    return t("plugins.authRequired", { cmd: PLUGIN_LOGIN_COMMAND[app] ?? `${PLUGIN_CLI_NAME[app]} login` });
  }
  if (pluginCode === PLUGIN_NEEDS_TERMINAL_CONFIRM) {
    return t("plugins.needsTerminalConfirm");
  }
  if (pluginCode === PLUGIN_IN_USE) {
    return t("plugins.inUse");
  }
  if (pluginCode === PLUGIN_UPDATE_NEEDS_REINSTALL) {
    return t("plugins.updateNeedsReinstall");
  }
  return msg;
}

function PathLine({ path }: { path: string }) {
  const t = useT();
  const toast = useStore((state) => state.toast);
  const lang = useStore((state) => state.lang);
  const home = useStore((state) => state.info?.homeDir);
  return (
    <div className="pathline">
      <span className="mono pathline-text" title={path}>
        {shortPath(path, home)}
      </span>
      <IconButton
        label={t("skill.copyPath")}
        icon={<Copy size={14} />}
        onClick={() => void navigator.clipboard.writeText(path).then(() => toast("info", t("toast.pathCopied")))}
      />
      <IconButton
        label={t("skill.reveal")}
        icon={<FolderOpen size={14} />}
        onClick={() => void call("app.reveal", { path }).catch((error) => toast("error", describe(lang, error)))}
      />
    </div>
  );
}

function pluginHue(seed: string): number {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return hash;
}

function pluginMark(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return "?";
  // CJK 首字单个更清晰；拉丁字母取前两位
  if (/^[\u4e00-\u9fff]/.test(trimmed)) return trimmed[0];
  const letters = trimmed.replace(/[^\p{L}\p{N}]/gu, "");
  return (letters.slice(0, 2) || "?").replace(/^./, (ch) => ch.toUpperCase());
}

function PluginTile({
  id,
  label,
  icon,
  size = "row",
}: {
  id: string;
  label: string;
  icon?: string | null;
  size?: "row" | "detail";
}) {
  const sizeClass = size === "detail" ? "plugin-tile-detail" : "plugin-tile-row";
  if (icon) {
    const isSvg = icon.startsWith("data:image/svg+xml");
    return (
      <span
        className={`tile ${sizeClass} ${isSvg ? "tile-logo" : "plugin-tile-img"}`}
        title={label}
        aria-hidden="true"
      >
        <img src={icon} alt="" draggable={false} />
      </span>
    );
  }
  return (
    <span
      className={`tile ${sizeClass}`}
      style={{ "--h": pluginHue(id) } as CSSProperties}
      aria-hidden="true"
    >
      {pluginMark(label)}
    </span>
  );
}

function CopyLine({ text }: { text: string }) {
  const t = useT();
  const toast = useStore((state) => state.toast);
  return (
    <div className="pathline">
      <span className="mono pathline-text" title={text}>
        {text}
      </span>
      <IconButton
        label={t("plugins.copied")}
        icon={<Copy size={14} />}
        onClick={() => void navigator.clipboard.writeText(text).then(() => toast("info", t("plugins.copied")))}
      />
    </div>
  );
}

export function PluginsPage({ initialApp }: { initialApp?: PluginApp }) {
  const t = useT();
  const toast = useStore((state) => state.toast);
  const refreshSnapshot = useStore((state) => state.refresh);

  const [app, setApp] = useState<PluginApp>(initialApp ?? "claude");
  const [view, setView] = useState<PluginsView>("installed");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [listWidth, setListWidth] = useState(() => Number(localStorage.getItem(LIST_WIDTH_KEY)) || 380);

  const [installed, setInstalled] = useState<PluginEntry[]>([]);
  const [catalog, setCatalog] = useState<PluginEntry[]>([]);
  const [marketplaces, setMarketplaces] = useState<PluginMarketplace[]>([]);
  const [loading, setLoading] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [marketplacesLoading, setMarketplacesLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [confirmInstall, setConfirmInstall] = useState<PluginEntry | null>(null);
  const [confirmUninstall, setConfirmUninstall] = useState<PluginEntry | null>(null);
  const [addMarketOpen, setAddMarketOpen] = useState(false);
  const [marketSource, setMarketSource] = useState("");

  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<PluginApp>(app);
  appRef.current = app;
  const tRef = useRef(t);
  tRef.current = t;
  const inflightRef = useRef<Record<string, Promise<void> | undefined>>({});
  const installedCache = useRef<Partial<Record<PluginApp, PluginEntry[]>>>({});
  const catalogCache = useRef<Partial<Record<PluginApp, PluginEntry[]>>>({});
  const marketCache = useRef<Partial<Record<PluginApp, PluginMarketplace[]>>>({});

  const features = PLUGIN_APP_FEATURES[app];
  const meta = APP_META[app];

  useEffect(() => {
    if (initialApp && initialApp !== app) setApp(initialApp);
  }, [initialApp, app]);

  useEffect(() => {
    if (!features.marketplaces && view === "marketplaces") setView("installed");
  }, [features.marketplaces, view]);

  useEffect(() => {
    setPage(1);
    setQuery("");
    setStatusFilter("all");
    setSelectedKey(null);
    setInstalled(installedCache.current[app] ?? []);
    setCatalog(catalogCache.current[app] ?? []);
    setMarketplaces(marketCache.current[app] ?? []);
    setError(null);
  }, [app]);

  useEffect(() => {
    setPage(1);
    setQuery("");
    setStatusFilter("all");
    setSelectedKey(null);
  }, [view]);

  const loadInstalled = useCallback((targetApp: PluginApp) => {
    const key = `installed:${targetApp}`;
    const existing = inflightRef.current[key];
    if (existing) return existing;
    setLoading(true);
    setError(null);
    const task = call("plugins.listInstalled", { app: targetApp })
      .then((items) => {
        installedCache.current[targetApp] = items;
        if (appRef.current === targetApp) setInstalled(items);
      })
      .catch((caught) => {
        if (appRef.current === targetApp) {
          setInstalled([]);
          setError(formatPluginError(caught, targetApp, tRef.current));
        }
      })
      .finally(() => {
        delete inflightRef.current[key];
        if (appRef.current === targetApp) setLoading(false);
      });
    inflightRef.current[key] = task;
    return task;
  }, []);

  const loadCatalog = useCallback((targetApp: PluginApp) => {
    const key = `catalog:${targetApp}`;
    const existing = inflightRef.current[key];
    if (existing) return existing;
    setCatalogLoading(true);
    const task = call("plugins.listCatalog", { app: targetApp })
      .then((items) => {
        catalogCache.current[targetApp] = items;
        if (appRef.current === targetApp) setCatalog(items);
      })
      .catch((caught) => {
        if (appRef.current === targetApp) {
          setCatalog([]);
          toast("error", formatPluginError(caught, targetApp, tRef.current));
        }
      })
      .finally(() => {
        delete inflightRef.current[key];
        if (appRef.current === targetApp) setCatalogLoading(false);
      });
    inflightRef.current[key] = task;
    return task;
  }, [toast]);

  const loadMarketplaces = useCallback((targetApp: PluginApp) => {
    if (!PLUGIN_APP_FEATURES[targetApp].marketplaces) {
      setMarketplaces([]);
      return Promise.resolve();
    }
    const key = `market:${targetApp}`;
    const existing = inflightRef.current[key];
    if (existing) return existing;
    setMarketplacesLoading(true);
    const task = call("plugins.listMarketplaces", { app: targetApp })
      .then((items) => {
        marketCache.current[targetApp] = items;
        if (appRef.current === targetApp) setMarketplaces(items);
      })
      .catch((caught) => {
        if (appRef.current === targetApp) {
          setMarketplaces([]);
          toast("error", formatPluginError(caught, targetApp, tRef.current));
        }
      })
      .finally(() => {
        delete inflightRef.current[key];
        if (appRef.current === targetApp) setMarketplacesLoading(false);
      });
    inflightRef.current[key] = task;
    return task;
  }, [toast]);

  useEffect(() => {
    void loadInstalled(app);
  }, [app, loadInstalled]);

  useEffect(() => {
    if (view === "discover") void loadCatalog(app);
    else if (view === "marketplaces" && features.marketplaces) void loadMarketplaces(app);
  }, [app, view, features.marketplaces, loadCatalog, loadMarketplaces]);

  useEffect(() => {
    const onFocus = () => searchRef.current?.focus();
    window.addEventListener("asm:focus-search", onFocus);
    return () => window.removeEventListener("asm:focus-search", onFocus);
  }, []);

  const installedIds = useMemo(() => {
    const set = new Set<string>();
    for (const item of installed) {
      set.add(item.id);
      if (item.catalogId) set.add(item.catalogId);
    }
    return set;
  }, [installed]);

  const enabledCount = useMemo(() => installed.filter((i) => i.enabled).length, [installed]);
  const disabledCount = installed.length - enabledCount;
  const showStatusChips = view === "installed" && enabledCount > 0 && disabledCount > 0;

  const filteredPlugins = useMemo(() => {
    if (view === "installed") {
      const list = filterPlugins(installed, query, showStatusChips ? statusFilter : "all");
      return [...list.filter((e) => !e.builtin), ...list.filter((e) => e.builtin)];
    }
    if (view === "discover") return filterPlugins(catalog, query, "all");
    return [];
  }, [view, installed, catalog, query, statusFilter, showStatusChips]);

  const filteredMarketplaces = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return marketplaces;
    return marketplaces.filter((m) => [m.name, m.source, m.location].some((f) => f?.toLowerCase().includes(q)));
  }, [marketplaces, query]);

  const totalPages = Math.max(1, Math.ceil(filteredPlugins.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagePlugins = useMemo(
    () => filteredPlugins.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredPlugins, safePage],
  );

  const selectedEntry = useMemo(() => {
    if (!selectedKey) return null;
    return pagePlugins.find((item) => pluginEntryKey(item) === selectedKey) ?? null;
  }, [pagePlugins, selectedKey]);

  // 默认选中当前页第一条，详情区不留空
  useEffect(() => {
    if (view === "marketplaces") return;
    if (!selectedEntry && pagePlugins.length > 0) {
      setSelectedKey(pluginEntryKey(pagePlugins[0]));
    } else if (!selectedEntry && pagePlugins.length === 0 && selectedKey !== null) {
      setSelectedKey(null);
    }
  }, [view, selectedEntry, pagePlugins, selectedKey]);

  // 键盘上下导航（与技能库保持一致）
  useEffect(() => {
    if (view === "marketplaces") return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("input, textarea, [contenteditable], [role=dialog], [role=menu]") || event.metaKey || event.ctrlKey || event.altKey)) {
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) || pagePlugins.length === 0) return;
      event.preventDefault();
      const index = pagePlugins.findIndex((item) => pluginEntryKey(item) === selectedKey);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? pagePlugins.length - 1
            : Math.min(pagePlugins.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)));
      const nextKey = pluginEntryKey(pagePlugins[next]);
      setSelectedKey(nextKey);
      listRef.current?.querySelector(`[data-key="${CSS.escape(nextKey)}"]`)?.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, pagePlugins, selectedKey]);

  function startResize(event: React.PointerEvent) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = listWidth;
    const move = (e: PointerEvent) => setListWidth(Math.min(560, Math.max(300, startWidth + e.clientX - startX)));
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      localStorage.setItem(LIST_WIDTH_KEY, String(Math.min(560, Math.max(300, startWidth + e.clientX - startX))));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const handleToggle = async (entry: PluginEntry) => {
    setBusyId(entry.id);
    try {
      await call("plugins.setEnabled", { app, id: entry.id, enabled: !entry.enabled });
      setInstalled((prev) => {
        const next = prev.map((item) =>
          item.id === entry.id && item.scope === entry.scope && item.projectPath === entry.projectPath
            ? { ...item, enabled: !entry.enabled }
            : item,
        );
        installedCache.current[app] = next;
        return next;
      });
      void refreshSnapshot();
    } catch (caught) {
      toast("error", formatPluginError(caught, app, tRef.current));
    } finally {
      setBusyId(null);
    }
  };

  const doInstall = async (entry: PluginEntry) => {
    setBusyId(entry.id);
    try {
      const res = await call("plugins.install", { app, id: entry.id });
      toast("success", res.message || t("plugins.installedBadge"));
      await loadInstalled(app);
      void refreshSnapshot();
    } catch (caught) {
      toast("error", formatPluginError(caught, app, tRef.current));
    } finally {
      setBusyId(null);
      setConfirmInstall(null);
    }
  };

  const doUninstall = async (entry: PluginEntry) => {
    setBusyId(entry.id);
    try {
      await call("plugins.uninstall", { app, id: entry.id });
      await loadInstalled(app);
      void refreshSnapshot();
    } catch (caught) {
      toast("error", formatPluginError(caught, app, tRef.current));
    } finally {
      setBusyId(null);
      setConfirmUninstall(null);
    }
  };

  const handleUpdate = async (entry: PluginEntry) => {
    setBusyId(entry.id);
    try {
      const res = await call("plugins.update", { app, id: entry.id });
      if (res.message) toast("info", res.message);
      await loadInstalled(app);
      void refreshSnapshot();
    } catch (caught) {
      toast("error", formatPluginError(caught, app, tRef.current));
    } finally {
      setBusyId(null);
    }
  };

  const handleRefresh = async () => {
    if (view === "installed") {
      if (features.refresh) {
        setLoading(true);
        try {
          await call("plugins.marketplaceRefresh", { app }).catch(() => undefined);
          await loadInstalled(app);
        } finally {
          setLoading(false);
        }
      } else {
        await loadInstalled(app);
      }
      return;
    }
    if (view === "marketplaces") {
      setMarketplacesLoading(true);
      try {
        await call("plugins.marketplaceRefresh", { app }).catch(() => undefined);
        await loadMarketplaces(app);
      } finally {
        setMarketplacesLoading(false);
      }
      return;
    }
    if (features.refresh) {
      setCatalogLoading(true);
      try {
        await call("plugins.marketplaceRefresh", { app }).catch(() => undefined);
        await loadCatalog(app);
      } finally {
        setCatalogLoading(false);
      }
    } else {
      await loadCatalog(app);
    }
  };

  const handleAddMarketplace = async () => {
    const src = marketSource.trim();
    if (!src) return;
    setBusyId("__market__");
    try {
      await call("plugins.marketplaceAdd", { app, source: src });
      setMarketSource("");
      setAddMarketOpen(false);
      await loadMarketplaces(app);
    } catch (caught) {
      toast("error", formatPluginError(caught, app, tRef.current));
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveMarketplace = async (name: string) => {
    setBusyId(name);
    try {
      await call("plugins.marketplaceRemove", { app, name });
      await loadMarketplaces(app);
    } catch (caught) {
      toast("error", formatPluginError(caught, app, tRef.current));
    } finally {
      setBusyId(null);
    }
  };

  const tabOptions: { value: PluginsView; label: string }[] = [
    { value: "installed", label: t("plugins.tabInstalled") },
    { value: "discover", label: t("plugins.tabDiscover") },
    ...(features.marketplaces ? [{ value: "marketplaces" as const, label: t("plugins.tabMarketplaces") }] : []),
  ];

  const isBusyLoading =
    (view === "installed" && loading) ||
    (view === "discover" && catalogLoading) ||
    (view === "marketplaces" && marketplacesLoading);

  const selectedInstalled =
    selectedEntry &&
    (view === "installed" ||
      installedIds.has(selectedEntry.id) ||
      (!!selectedEntry.installedId && installedIds.has(selectedEntry.installedId)));

  const selectedTitle = selectedEntry ? selectedEntry.displayName || selectedEntry.name : "";
  const selectedUpdated = selectedEntry ? formatDate(selectedEntry.updatedAt) : null;

  return (
    <div className="page" style={{ ["--list-w" as string]: `${listWidth}px` }}>
      <header className="page-head">
        <div className="page-title">
          <AgentTile rootKey={meta.tileKey} label={meta.label} />
          <h1>{meta.label}</h1>
          {installed.length > 0 && <span className="count num">{t("plugins.count", { count: installed.length })}</span>}
        </div>
        <div className="page-actions">
          <Segmented<PluginsView> label={t("plugins.title")} value={view} onChange={setView} options={tabOptions} />
          {view === "marketplaces" && features.marketplaces && (
            <Button size="sm" icon={<Plus size={14} />} onClick={() => setAddMarketOpen(true)}>
              {t("plugins.addMarketplace")}
            </Button>
          )}
          <IconButton
            label={t("plugins.refresh")}
            icon={<RefreshCw size={15} className={isBusyLoading ? "is-spinning" : undefined} />}
            disabled={isBusyLoading}
            onClick={() => void handleRefresh()}
          />
        </div>
      </header>

      {view === "marketplaces" ? (
        <div className="scroll-page">
          <div className="discover-body">
            <div className="search">
              <Search size={14} />
              <input
                ref={searchRef}
                className="search-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("plugins.searchPlaceholder")}
              />
              {query && (
                <IconButton label={t("plugins.clearSearch")} icon={<X size={13} />} onClick={() => setQuery("")} />
              )}
            </div>

            {marketplacesLoading && marketplaces.length === 0 ? (
              <div className="inline-status" style={{ padding: "24px 0" }}>
                <Spinner />
              </div>
            ) : filteredMarketplaces.length === 0 ? (
              <EmptyState title={t("plugins.emptyMarketplaces")} />
            ) : (
              <div className="plugin-market-list">
                {filteredMarketplaces.map((m) => (
                  <div key={m.name} className="plugin-market-row">
                    <div className="plugin-market-main">
                      <div className="plugin-market-name">{m.name}</div>
                      {m.source && <div className="plugin-market-sub mono">{m.source}</div>}
                      {m.location && <PathLine path={m.location} />}
                    </div>
                    {m.removable && (
                      <IconButton
                        label={t("plugins.uninstall")}
                        icon={<Trash2 size={14} />}
                        disabled={busyId === m.name}
                        onClick={() => void handleRemoveMarketplace(m.name)}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="split">
          <section className="list-pane">
            <div className="list-tools">
              <div className="search">
                <Search size={14} />
                <input
                  ref={searchRef}
                  className="search-input"
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder={t("plugins.searchPlaceholder")}
                />
                {query && (
                  <IconButton
                    label={t("plugins.clearSearch")}
                    icon={<X size={13} />}
                    onClick={() => {
                      setQuery("");
                      setPage(1);
                    }}
                  />
                )}
              </div>

              {showStatusChips && (
                <div className="chips">
                  <button
                    type="button"
                    className={`chip ${statusFilter === "all" ? "chip-on" : ""}`}
                    onClick={() => {
                      setStatusFilter("all");
                      setPage(1);
                    }}
                  >
                    {t("plugins.filterAll")} <span className="num">{installed.length}</span>
                  </button>
                  <button
                    type="button"
                    className={`chip ${statusFilter === "enabled" ? "chip-on" : ""}`}
                    onClick={() => {
                      setStatusFilter("enabled");
                      setPage(1);
                    }}
                  >
                    {t("plugins.enabled")} <span className="num">{enabledCount}</span>
                  </button>
                  <button
                    type="button"
                    className={`chip ${statusFilter === "disabled" ? "chip-on" : ""}`}
                    onClick={() => {
                      setStatusFilter("disabled");
                      setPage(1);
                    }}
                  >
                    {t("plugins.disabled")} <span className="num">{disabledCount}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="list-scroll" ref={listRef}>
              {error && view === "installed" && (
                <div style={{ padding: "4px 12px 12px" }}>
                  <Callout tone="warn">{error}</Callout>
                </div>
              )}

              {isBusyLoading && pagePlugins.length === 0 ? (
                <div className="inline-status" style={{ padding: "32px 16px", justifyContent: "center" }}>
                  <Spinner />
                </div>
              ) : pagePlugins.length === 0 ? (
                <EmptyState
                  title={view === "installed" ? t("plugins.emptyInstalled") : t("plugins.emptyDiscover")}
                />
              ) : (
                (() => {
                  const userItems = view === "installed" ? pagePlugins.filter((e) => !e.builtin) : pagePlugins;
                  const builtinItems = view === "installed" ? pagePlugins.filter((e) => e.builtin) : [];
                  const splitGroups = view === "installed" && userItems.length > 0 && builtinItems.length > 0;
                  const renderRow = (entry: PluginEntry) => {
                    const key = pluginEntryKey(entry);
                    const isSelected = selectedKey === key;
                    const title = entry.displayName || entry.name;
                    const rowBusy = busyId === entry.id;
                    const isInstalledInDiscover =
                      view === "discover" &&
                      (installedIds.has(entry.id) || (!!entry.installedId && installedIds.has(entry.installedId)));

                    return (
                      <div
                        key={key}
                        data-key={key}
                        className={[
                          "row",
                          "plugin-item-row",
                          isSelected && "row-selected",
                          view === "installed" && !entry.enabled && "plugin-item-off",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        onClick={() => setSelectedKey(key)}
                      >
                        <PluginTile id={entry.id} label={title} icon={entry.icon} size="row" />
                        <div className="row-main">
                          <div className="row-name">
                            <span className="row-title">
                              <Highlight text={title} query={query} />
                            </span>
                            {entry.version && <span className="plugin-row-ver num">{entry.version}</span>}
                            {view === "installed" && features.update && entry.updateAvailable && !entry.builtin && entry.manageable && (
                              <Badge tone="accent">{t("plugins.updateAvailable")}</Badge>
                            )}
                          </div>
                          <div className="row-desc">
                            {entry.description ? (
                              <Highlight text={entry.description} query={query} />
                            ) : (
                              <em>{entry.marketplace || t("plugins.noDesc")}</em>
                            )}
                          </div>
                        </div>

                        <div className="plugin-row-ctrl" onClick={(e) => e.stopPropagation()}>
                          {view === "installed" ? (
                            <button
                              type="button"
                              role="switch"
                              aria-checked={entry.enabled}
                              aria-label={entry.enabled ? t("plugins.enabled") : t("plugins.disabled")}
                              disabled={!entry.manageable || rowBusy}
                              className={`plugin-switch ${entry.enabled ? "is-on" : ""}`}
                              onClick={() => void handleToggle(entry)}
                            >
                              <span className="plugin-switch-thumb" />
                            </button>
                          ) : isInstalledInDiscover ? (
                            <span className="plugin-installed-mark" title={t("plugins.installedBadge")}>
                              <Check size={14} />
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  };

                  if (!splitGroups) {
                    return <div className="plugin-list-group">{pagePlugins.map(renderRow)}</div>;
                  }
                  return (
                    <div className="plugin-list-group">
                      <div className="section-head">
                        <span>{t("plugins.tabInstalled")}</span>
                        <span className="group-count num">{userItems.length}</span>
                      </div>
                      {userItems.map(renderRow)}
                      <div className="section-head" style={{ marginTop: 8 }}>
                        <span>{t("plugins.sectionBuiltin")}</span>
                        <span className="group-count num">{builtinItems.length}</span>
                      </div>
                      {builtinItems.map(renderRow)}
                    </div>
                  );
                })()
              )}
            </div>

            {totalPages > 1 && (
              <div className="plugins-pager">
                <Button size="sm" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  {t("plugins.prev")}
                </Button>
                <span className="num">
                  {safePage} / {totalPages}
                </span>
                <Button size="sm" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  {t("plugins.next")}
                </Button>
              </div>
            )}

            <div className="resize-handle" onPointerDown={startResize} />
          </section>

          <section className="reading-pane">
            {!selectedEntry ? (
              <div className="plugin-detail-empty">
                <Puzzle size={22} />
                <span>{t("plugins.selectHint")}</span>
              </div>
            ) : (
              <article className="detail">
                <header className="detail-head">
                  <PluginTile id={selectedEntry.id} label={selectedTitle} icon={selectedEntry.icon} size="detail" />
                  <div className="detail-titles">
                    <h1 className="detail-name">{selectedTitle}</h1>
                    <div className="plugin-detail-sub">
                      {view === "installed" ? (
                        <span className={`plugin-status ${selectedEntry.enabled ? "is-on" : ""}`}>
                          <span className="plugin-status-dot" />
                          {selectedEntry.enabled ? t("plugins.enabled") : t("plugins.disabled")}
                        </span>
                      ) : selectedInstalled ? (
                        <span className="plugin-status is-on">
                          <span className="plugin-status-dot" />
                          {t("plugins.installedBadge")}
                        </span>
                      ) : null}
                      {selectedEntry.version && <span className="num">v{selectedEntry.version}</span>}
                      {view === "installed" && features.update && selectedEntry.updateAvailable && !selectedEntry.builtin && selectedEntry.manageable && (
                        <Badge tone="accent">
                          {selectedEntry.latestVersion ? `→ ${selectedEntry.latestVersion}` : t("plugins.updateAvailable")}
                        </Badge>
                      )}
                      {selectedEntry.marketplace && <span>{selectedEntry.marketplace}</span>}
                      {selectedEntry.builtin && <span>{t("plugins.builtinTag")}</span>}
                    </div>
                  </div>

                  <div className="detail-actions plugin-detail-actions">
                    {view === "installed" ? (
                      <>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={selectedEntry.enabled}
                          aria-label={selectedEntry.enabled ? t("plugins.enabled") : t("plugins.disabled")}
                          disabled={!selectedEntry.manageable || busyId === selectedEntry.id}
                          className={`plugin-switch ${selectedEntry.enabled ? "is-on" : ""}`}
                          onClick={() => void handleToggle(selectedEntry)}
                        >
                          <span className="plugin-switch-thumb" />
                        </button>
                        {features.update && selectedEntry.updateAvailable && !selectedEntry.builtin && selectedEntry.manageable && (
                          <Button
                            variant="primary"
                            size="sm"
                            icon={<ArrowUpCircle size={14} />}
                            disabled={busyId === selectedEntry.id}
                            title={selectedEntry.latestVersion ? `${selectedEntry.version ?? ""} → ${selectedEntry.latestVersion}` : undefined}
                            onClick={() => void handleUpdate(selectedEntry)}
                          >
                            {t("plugins.update")}
                          </Button>
                        )}
                        {selectedEntry.removable && (
                          <Menu
                            trigger={
                              <IconButton
                                label={t("action.more")}
                                icon={<MoreHorizontal size={16} />}
                                disabled={busyId === selectedEntry.id}
                              />
                            }
                            items={[
                              {
                                label: t("plugins.uninstall"),
                                icon: <Trash2 size={14} />,
                                danger: true,
                                onSelect: () => setConfirmUninstall(selectedEntry),
                              },
                            ]}
                          />
                        )}
                      </>
                    ) : selectedInstalled ? (
                      <Badge tone="ok">{t("plugins.installedBadge")}</Badge>
                    ) : (
                      <Button
                        variant="primary"
                        size="sm"
                        icon={<Download size={14} />}
                        disabled={!selectedEntry.installable || busyId === selectedEntry.id}
                        onClick={() =>
                          features.confirmInstall ? setConfirmInstall(selectedEntry) : void doInstall(selectedEntry)
                        }
                      >
                        {t("plugins.install")}
                      </Button>
                    )}
                  </div>
                </header>

                {selectedEntry.description && <p className="detail-desc">{selectedEntry.description}</p>}

                {view === "installed" && !selectedEntry.manageable && (
                  <Callout tone="info">
                    {selectedEntry.scope && selectedEntry.scope !== "user" && selectedEntry.scope !== "local"
                      ? t("plugins.notManageable")
                      : t("plugins.managedByClient", { app: meta.label })}
                  </Callout>
                )}

                <dl className="facts">
                  <div className="facts-row">
                    <dt>{t("plugins.factId")}</dt>
                    <dd>
                      <CopyLine text={selectedEntry.id} />
                    </dd>
                  </div>
                  {selectedEntry.version && (
                    <div className="facts-row">
                      <dt>{t("plugins.factVersion")}</dt>
                      <dd className="num">
                        {selectedEntry.version}
                        {view === "installed" && selectedEntry.updateAvailable && selectedEntry.latestVersion
                          ? ` → ${selectedEntry.latestVersion}`
                          : ""}
                      </dd>
                    </div>
                  )}
                  {selectedEntry.marketplace && (
                    <div className="facts-row">
                      <dt>{t("plugins.factMarketplace")}</dt>
                      <dd>{selectedEntry.marketplace}</dd>
                    </div>
                  )}
                  {selectedEntry.category && (
                    <div className="facts-row">
                      <dt>{t("plugins.factCategory")}</dt>
                      <dd>{selectedEntry.category}</dd>
                    </div>
                  )}
                  {selectedEntry.scope && (
                    <div className="facts-row">
                      <dt>{t("plugins.factScope")}</dt>
                      <dd>{selectedEntry.scope}</dd>
                    </div>
                  )}
                  {selectedEntry.projectPath && (
                    <div className="facts-row">
                      <dt>{t("plugins.factProject")}</dt>
                      <dd>
                        <PathLine path={selectedEntry.projectPath} />
                      </dd>
                    </div>
                  )}
                  {selectedUpdated && (
                    <div className="facts-row">
                      <dt>{t("plugins.factUpdated")}</dt>
                      <dd className="num">{selectedUpdated}</dd>
                    </div>
                  )}
                  {selectedEntry.installPath && (
                    <div className="facts-row">
                      <dt>{t("plugins.factPath")}</dt>
                      <dd>
                        <PathLine path={selectedEntry.installPath} />
                      </dd>
                    </div>
                  )}
                </dl>

                <p className="plugin-footnote">
                  {features.restartNote === "gateway" ? t("plugins.restartGateway") : t("plugins.restartSession")}
                </p>
              </article>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        open={!!confirmInstall}
        title={confirmInstall ? t("plugins.confirmInstallTitle", { name: confirmInstall.displayName || confirmInstall.name }) : ""}
        description={t("plugins.confirmInstallDesc")}
        confirmLabel={t("plugins.install")}
        busy={!!confirmInstall && busyId === confirmInstall.id}
        onConfirm={() => confirmInstall && void doInstall(confirmInstall)}
        onCancel={() => setConfirmInstall(null)}
      />

      <ConfirmDialog
        open={!!confirmUninstall}
        title={confirmUninstall ? t("plugins.confirmUninstallTitle", { name: confirmUninstall.displayName || confirmUninstall.name }) : ""}
        description={t("plugins.confirmUninstallDesc", { app: meta.label })}
        confirmLabel={t("plugins.uninstall")}
        danger
        busy={!!confirmUninstall && busyId === confirmUninstall.id}
        onConfirm={() => confirmUninstall && void doUninstall(confirmUninstall)}
        onCancel={() => setConfirmUninstall(null)}
      />

      <Modal
        open={addMarketOpen}
        onOpenChange={setAddMarketOpen}
        title={t("plugins.addMarketplace")}
        footer={
          <>
            <Button onClick={() => setAddMarketOpen(false)}>{t("action.cancel")}</Button>
            <Button variant="primary" disabled={!marketSource.trim() || busyId === "__market__"} onClick={() => void handleAddMarketplace()}>
              {t("plugins.addMarketplace")}
            </Button>
          </>
        }
      >
        <Field label={t("plugins.marketplaceSource")}>
          <input
            className="text-input"
            value={marketSource}
            onChange={(e) => setMarketSource(e.target.value)}
            placeholder={t("plugins.marketplacePlaceholder")}
          />
        </Field>
      </Modal>
    </div>
  );
}
