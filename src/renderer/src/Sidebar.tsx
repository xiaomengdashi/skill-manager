import { ChevronDown, ChevronRight, Compass, Folder, FolderOpen, Library as LibraryIcon, MoreHorizontal, Plus, Settings, Trash2, TriangleAlert } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import type { WorkspaceRow } from "../../shared/types";
import { call } from "./api";
import { AgentTile } from "./components/AgentTile";
import { IconButton, Menu, Tip } from "./components/ui";
import { hasSkills, rootLabel, withoutLinked } from "./features/library/model";
import { describe, useStore, useT, visibleRoots, type Route } from "./store";

function NavItem({ active, icon, label, count, onClick, trailing, className }: { active: boolean; icon: ReactNode; label: string; count?: number; onClick: () => void; trailing?: ReactNode; className?: string }) {
  return (
    <div className={["nav-item", className, active && "nav-active"].filter(Boolean).join(" ")}>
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
  const openSource = useStore((state) => state.openSource);
  const trashCount = snapshot?.trash.length ?? 0;
  const is = (page: Route["page"]) => route.page === page;

  // 「技能库」下面的二级目录：每个有技能的 Agent 一项，带 logo 与数量。技能是空的（含只剩被隐藏的链接）就不列出来。
  const sources = useMemo(
    () => withoutLinked(visibleRoots((snapshot?.roots ?? []).filter((root) => root.scope !== "project" && (showBuiltin || !root.builtin))), hideLinked).roots.filter(hasSkills),
    [snapshot, showBuiltin, hideLinked],
  );
  const libraryCount = sources.reduce((sum, root) => sum + root.skills.length, 0);
  const inLibrary = route.page === "library";

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true" />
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
                className="nav-child"
                active={inLibrary && source === root.key}
                icon={<AgentTile rootKey={root.key} label={rootLabel(lang, root)} small />}
                label={rootLabel(lang, root)}
                count={root.skills.length}
                onClick={() => openSource(root.key)}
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

        <div className="nav-spacer" />
        <NavItem active={is("trash")} icon={<Trash2 size={15} />} label={t("nav.trash")} count={trashCount} onClick={() => go({ page: "trash" })} />
      </nav>

      <div className="sidebar-foot">
        <NavItem active={is("settings")} icon={<Settings size={15} />} label={t("nav.settings")} onClick={() => go({ page: "settings" })} />
      </div>
    </aside>
  );
}
