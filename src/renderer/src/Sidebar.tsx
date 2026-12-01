import { ArrowLeft, ChevronDown, ChevronRight, Compass, Folder, FolderGit2, FolderOpen, HardDrive, Library as LibraryIcon, MoreHorizontal, Plus, Puzzle, Settings, SlidersHorizontal, Trash2, TriangleAlert } from "lucide-react";
import { useMemo, useState, type DragEvent, type ReactNode } from "react";
import type { PluginApp } from "../../shared/plugins";
import type { WorkspaceRow } from "../../shared/types";
import { call } from "./api";
import logoUrl from "../../../assets/logo.svg";
import { AgentTile } from "./components/AgentTile";
import { IconButton, Menu, Tip } from "./components/ui";
import { hasSkills, rootLabel, withoutLinked } from "./features/library/model";
import { describe, useStore, useT, visibleRoots, type Route, type SettingsTab } from "./store";

const PLUGIN_SIDEBAR_APPS: { app: PluginApp; label: string; tileKey: string }[] = [
  { app: "claude", label: "Claude Code", tileKey: "claude" },
  { app: "codex", label: "Codex", tileKey: "codex" },
  { app: "cursor", label: "Cursor", tileKey: "cursor" },
  { app: "grokbuild", label: "Grok Build", tileKey: "grok-build" },
  { app: "mcode", label: "MiniMax Code", tileKey: "minimax" },
  { app: "openclaw", label: "OpenClaw", tileKey: "openclaw" },
  { app: "pi", label: "Pi", tileKey: "pi" },
  { app: "agy", label: "Antigravity", tileKey: "antigravity" },
  { app: "zcode", label: "ZCode", tileKey: "zcode" },
  { app: "trae", label: "Trae", tileKey: "trae" },
  { app: "qoder", label: "Qoder", tileKey: "qoder" },
];

function loadOrder(storageKey: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveOrder(storageKey: string, order: string[]) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(order));
  } catch {
    // ignore
  }
}

function sortByOrder<T>(items: T[], getKey: (item: T) => string, order: string[]): T[] {
  if (!order.length) return items;
  const rank = new Map(order.map((key, i) => [key, i]));
  return [...items].sort((a, b) => {
    const ra = rank.get(getKey(a));
    const rb = rank.get(getKey(b));
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return 0;
  });
}

function moveKey(keys: string[], fromKey: string, toKey: string): string[] {
  const from = keys.indexOf(fromKey);
  const to = keys.indexOf(toKey);
  if (from < 0 || to < 0 || from === to) return keys;
  const next = [...keys];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

function NavItem({
  active,
  icon,
  label,
  count,
  onClick,
  trailing,
  className,
  draggable,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  count?: number;
  onClick: () => void;
  trailing?: ReactNode;
  className?: string;
  draggable?: boolean;
  onDragStart?: (e: DragEvent<HTMLDivElement>) => void;
  onDragOver?: (e: DragEvent<HTMLDivElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (e: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
}) {
  return (
    <div
      className={["nav-item", className, active && "nav-active"].filter(Boolean).join(" ")}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <button className="nav-button" aria-current={active ? "page" : undefined} onClick={onClick}>
        {icon}
        <span className="nav-label">{label}</span>
        {count !== undefined && count > 0 && <span className="nav-count num">{count}</span>}
      </button>
      {trailing}
    </div>
  );
}

/** 选择一个文件夹登记为工作区，成功后直接打开它。 */
export async function addWorkspaceFlow() {
  const { t, run, go } = useStore.getState();
  const path = await call("app.pick", { mode: "folder", title: t("workspace.pickTitle") }).catch(() => null);
  if (!path) return;
  const added = await run(() => call("workspaces.add", { path }), t("toast.workspaceAdded"));
  if (added) go({ page: "project", workspace: path });
}

function WorkspaceItem({ row, active }: { row: WorkspaceRow; active: boolean }) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const go = useStore((state) => state.go);
  const run = useStore((state) => state.run);
  const toast = useStore((state) => state.toast);
  const hideLinked = useStore((state) => state.hideLinked);
  const workspace = row.registeredPaths[0] ?? row.path;

  const remove = () =>
    void run(async () => {
      for (const path of row.registeredPaths) await call("workspaces.remove", { path });
    }, t("toast.workspaceRemoved", { name: row.name })).then(() => {
      if (active) go({ page: "library" });
    });

  return (
    <NavItem
      active={active}
      icon={row.available ? <Folder size={15} /> : <TriangleAlert size={15} color="var(--warn)" />}
      label={row.name}
      count={Math.max(0, row.skillCount - (hideLinked ? row.linkedCount : 0))}
      onClick={() => go({ page: "project", workspace })}
      trailing={
        <Menu
          trigger={<IconButton label={t("action.more")} icon={<MoreHorizontal size={14} />} className="nav-more" />}
          items={[
            { label: t("source.reveal"), icon: <FolderOpen size={15} />, disabled: !row.available, onSelect: () => void call("app.reveal", { path: row.path }).catch((error) => toast("error", describe(lang, error))) },
            { type: "separator" },
            { label: t("workspace.remove"), danger: true, onSelect: remove },
          ]}
        />
      }
    />
  );
}

function SettingsSidebar({ activeTab }: { activeTab: SettingsTab }) {
  const t = useT();
  const go = useStore((state) => state.go);
  const leaveSettings = useStore((state) => state.leaveSettings);
  const snapshot = useStore((state) => state.snapshot);
  const info = useStore((state) => state.info);

  const sourceCount = useMemo(
    () => visibleRoots((snapshot?.roots ?? []).filter((root) => root.scope !== "project")).length,
    [snapshot],
  );
  const trashCount = snapshot?.trash.length ?? 0;

  const tabs: { id: SettingsTab; label: string; icon: ReactNode; count?: number }[] = [
    { id: "general", label: t("settings.tabGeneral"), icon: <SlidersHorizontal size={15} /> },
    { id: "sources", label: t("settings.navSources"), icon: <FolderGit2 size={15} />, count: sourceCount },
    { id: "trash", label: t("nav.trash"), icon: <Trash2 size={15} />, count: trashCount },
    { id: "storage", label: t("settings.navStorage"), icon: <HardDrive size={15} /> },
  ];

  return (
    <aside className="sidebar sidebar-settings">
      <div className="sidebar-back-head">
        <button type="button" className="sidebar-back-btn" onClick={leaveSettings}>
          <ArrowLeft size={15} />
          <span>{t("settings.back")}</span>
        </button>
      </div>

      <nav className="nav" aria-label={t("nav.settings")}>
        <div className="nav-section nav-section-first">
          <span>{t("nav.settings")}</span>
        </div>
        {tabs.map((item) => (
          <NavItem
            key={item.id}
            active={activeTab === item.id}
            icon={item.icon}
            label={item.label}
            count={item.count}
            onClick={() => go({ page: "settings", tab: item.id })}
          />
        ))}
      </nav>

      {info && (
        <div className="sidebar-foot sidebar-settings-foot">
          <img className="brand-mark" src={logoUrl} alt="" aria-hidden="true" draggable={false} />
          <span className="sidebar-settings-brand">{info.name}</span>
          <span className="sidebar-settings-ver mono">v{info.version}</span>
        </div>
      )}
    </aside>
  );
}

export function Sidebar() {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const route = useStore((state) => state.route);
  const go = useStore((state) => state.go);
  const snapshot = useStore((state) => state.snapshot);
  const workspaces = useStore((state) => state.workspaces);
  const showBuiltin = useStore((state) => state.showBuiltin);
  const hideLinked = useStore((state) => state.hideLinked);
  const source = useStore((state) => state.filters.source);
  const libraryOpen = useStore((state) => state.libraryOpen);
  const toggleLibraryOpen = useStore((state) => state.toggleLibraryOpen);
  const pluginsOpen = useStore((state) => state.pluginsOpen);
  const togglePluginsOpen = useStore((state) => state.togglePluginsOpen);
  const openSource = useStore((state) => state.openSource);
  const activePluginApp = route.page === "plugins" ? (route.app ?? "claude") : null;
  const [libraryOrder, setLibraryOrder] = useState<string[]>(() => loadOrder("asm.libraryAgentOrder"));
  const [pluginOrder, setPluginOrder] = useState<string[]>(() => loadOrder("asm.pluginAgentOrder"));
  const [dragState, setDragState] = useState<{ group: "library" | "plugins"; key: string } | null>(null);
  const [dropKey, setDropKey] = useState<{ group: "library" | "plugins"; key: string } | null>(null);
  const is = (page: Route["page"]) => route.page === page;

  // 「技能库」下面的二级目录：每个有技能的 Agent 一项，带 logo 与数量。技能是空的（含只剩被隐藏的链接）就不列出来。
  const sources = useMemo(() => {
    const raw = withoutLinked(visibleRoots((snapshot?.roots ?? []).filter((root) => root.scope !== "project" && (showBuiltin || !root.builtin))), hideLinked).roots.filter(hasSkills);
    return sortByOrder(raw, (root) => root.key, libraryOrder);
  }, [snapshot, showBuiltin, hideLinked, libraryOrder]);
  const pluginApps = useMemo(
    () => sortByOrder(PLUGIN_SIDEBAR_APPS, (item) => item.app, pluginOrder),
    [pluginOrder],
  );
  const libraryCount = sources.reduce((sum, root) => sum + root.skills.length, 0);
  const inLibrary = route.page === "library";

  if (route.page === "settings") {
    return <SettingsSidebar activeTab={route.tab ?? "general"} />;
  }

  return (
    <aside className="sidebar">
      <div className="brand">
        <img className="brand-mark" src={logoUrl} alt="" aria-hidden="true" draggable={false} />
        <span className="brand-name">Agent Skills</span>
      </div>

      <nav className="nav" aria-label={t("nav.label")}>
        <NavItem
          className="nav-library"
          active={inLibrary && source === "all"}
          icon={<LibraryIcon size={15} />}
          label={t("nav.library")}
          count={libraryCount}
          onClick={() => openSource("all")}
          trailing={
            sources.length > 0 && (
              <button className="icon-btn nav-chevron" aria-label={t(libraryOpen ? "nav.collapse" : "nav.expand")} aria-expanded={libraryOpen} onClick={toggleLibraryOpen}>
                {libraryOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
            )
          }
        />
        {libraryOpen && sources.length > 0 && (
          <div className="nav-children" role="group" aria-label={t("nav.library")}>
            {sources.map((root) => (
              <NavItem
                key={root.key}
                className={[
                  "nav-child",
                  dragState?.group === "library" && dragState.key === root.key && "is-dragging",
                  dropKey?.group === "library" && dropKey.key === root.key && "is-drop-target",
                ].filter(Boolean).join(" ")}
                active={inLibrary && source === root.key}
                icon={<AgentTile rootKey={root.key} label={rootLabel(lang, root)} small />}
                label={rootLabel(lang, root)}
                count={root.skills.length}
                onClick={() => openSource(root.key)}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", root.key);
                  setDragState({ group: "library", key: root.key });
                }}
                onDragOver={(e) => {
                  if (dragState?.group !== "library" || dragState.key === root.key) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setDropKey({ group: "library", key: root.key });
                }}
                onDragLeave={() => {
                  if (dropKey?.group === "library" && dropKey.key === root.key) setDropKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragState?.group === "library" && dragState.key !== root.key) {
                    const next = moveKey(sources.map((s) => s.key), dragState.key, root.key);
                    setLibraryOrder(next);
                    saveOrder("asm.libraryAgentOrder", next);
                  }
                  setDragState(null);
                  setDropKey(null);
                }}
                onDragEnd={() => {
                  setDragState(null);
                  setDropKey(null);
                }}
              />
            ))}
          </div>
        )}

        <NavItem
          active={is("plugins")}
          icon={<Puzzle size={15} />}
          label={t("nav.plugins")}
          onClick={() => go({ page: "plugins", app: activePluginApp ?? "claude" })}
          trailing={
            <button
              className="icon-btn nav-chevron"
              aria-label={t(pluginsOpen ? "nav.collapse" : "nav.expand")}
              aria-expanded={pluginsOpen}
              onClick={togglePluginsOpen}
            >
              {pluginsOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          }
        />
        {pluginsOpen && (
          <div className="nav-children" role="group" aria-label={t("nav.plugins")}>
            {pluginApps.map((item) => (
              <NavItem
                key={item.app}
                className={[
                  "nav-child",
                  dragState?.group === "plugins" && dragState.key === item.app && "is-dragging",
                  dropKey?.group === "plugins" && dropKey.key === item.app && "is-drop-target",
                ].filter(Boolean).join(" ")}
                active={is("plugins") && activePluginApp === item.app}
                icon={<AgentTile rootKey={item.tileKey} label={item.label} small />}
                label={item.label}
                onClick={() => go({ page: "plugins", app: item.app })}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", item.app);
                  setDragState({ group: "plugins", key: item.app });
                }}
                onDragOver={(e) => {
                  if (dragState?.group !== "plugins" || dragState.key === item.app) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setDropKey({ group: "plugins", key: item.app });
                }}
                onDragLeave={() => {
                  if (dropKey?.group === "plugins" && dropKey.key === item.app) setDropKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragState?.group === "plugins" && dragState.key !== item.app) {
                    const next = moveKey(pluginApps.map((p) => p.app), dragState.key, item.app);
                    setPluginOrder(next);
                    saveOrder("asm.pluginAgentOrder", next);
                  }
                  setDragState(null);
                  setDropKey(null);
                }}
                onDragEnd={() => {
                  setDragState(null);
                  setDropKey(null);
                }}
              />
            ))}
          </div>
        )}
        <NavItem active={is("discover")} icon={<Compass size={15} />} label={t("nav.discover")} onClick={() => go({ page: "discover", tab: "clawhub" })} />

        <div className="nav-section">
          <span>{t("nav.projects")}</span>
          <Tip label={t("workspace.add")}>
            <button className="icon-btn nav-add" aria-label={t("workspace.add")} onClick={() => void addWorkspaceFlow()}>
              <Plus size={14} />
            </button>
          </Tip>
        </div>
        {workspaces.length === 0 && (
          <button className="nav-hint" onClick={() => void addWorkspaceFlow()}>
            {t("workspace.emptyHint")}
          </button>
        )}
        {workspaces.map((row) => (
          <WorkspaceItem key={row.path} row={row} active={route.page === "project" && row.registeredPaths.includes(route.workspace)} />
        ))}
      </nav>

      <div className="sidebar-foot">
        <NavItem active={is("settings")} icon={<Settings size={15} />} label={t("nav.settings")} onClick={() => go({ page: "settings" })} />
      </div>
    </aside>
  );
}
