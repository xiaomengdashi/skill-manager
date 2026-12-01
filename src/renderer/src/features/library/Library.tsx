import { ChevronDown, ChevronRight, FileUp, FolderOpen, Link2, MoreHorizontal, Plus, Search, TriangleAlert, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { RootView, SkillView } from "../../../../shared/types";
import { call } from "../../api";
import { AgentTile } from "../../components/AgentTile";
import { Badge, Button, Callout, ConfirmDialog, EmptyState, Highlight, IconButton, Menu, Spinner, Tip, type MenuEntry } from "../../components/ui";
import { explain } from "../../i18n";
import { describe, useStore, useT, visibleRoots } from "../../store";
import { shortPath } from "../../paths";
import { skillMenu } from "./actions";
import { CategoryDialog, SourcePathDialog, type CategoryDialogState } from "./dialogs";
import { buildGroups, flatten, hasProblem, hasSkills, isLinked, rootLabel, sectionCollapseKey, skillKey, withoutLinked, type Group, type Section } from "./model";
import { SkillDetail } from "./SkillDetail";

const DRAG_TYPE = "application/x-asm-skill";
const LIST_WIDTH_KEY = "asm.listWidth";

export function Library({ workspace }: { workspace?: string }) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const snapshot = useStore((state) => state.snapshot);
  const projectView = useStore((state) => (workspace ? state.projectViews[workspace] : undefined));
  const workspaces = useStore((state) => state.workspaces);
  const filters = useStore((state) => state.filters);
  const setFilters = useStore((state) => state.setFilters);
  const collapsed = useStore((state) => state.collapsed);
  const showBuiltin = useStore((state) => state.showBuiltin);
  const hideLinked = useStore((state) => state.hideLinked);
  const selection = useStore((state) => state.selection);
  const select = useStore((state) => state.select);
  const openDialog = useStore((state) => state.openDialog);
  const run = useStore((state) => state.run);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [trashing, setTrashing] = useState<{ root: RootView; skill: SkillView } | null>(null);
  const [categoryDialog, setCategoryDialog] = useState<CategoryDialogState | null>(null);
  const [pathDialog, setPathDialog] = useState<RootView | null>(null);
  const [listWidth, setListWidth] = useState(() => Number(localStorage.getItem(LIST_WIDTH_KEY)) || 400);

  const allRoots = useMemo(() => {
    if (workspace) return (projectView?.roots ?? []).filter((root) => root.exists || root.kind === "project-agents");
    return visibleRoots((snapshot?.roots ?? []).filter((root) => root.scope !== "project" && (showBuiltin || !root.builtin)));
  }, [snapshot, projectView, workspace, showBuiltin]);
  // 链接的技能默认不显示（设置里可以打开）：列表、计数、详情都按去掉它们之后的来源来算。
  const { roots, hidden } = useMemo(() => withoutLinked(allRoots, hideLinked), [allRoots, hideLinked]);
  const hiddenTotal = Object.values(hidden).reduce((sum, count) => sum + count, 0);
  // 「有问题」筛选只在当前范围（选中的 Agent，或全部）里真有问题的技能时才出现。范围不看搜索词，免得边输入它边闪。
  const hasProblems = useMemo(
    () => roots.some((root) => (filters.source === "all" || filters.source === root.key) && root.skills.some(hasProblem)),
    [roots, filters.source],
  );
  const problemsOn = filters.problems && hasProblems;
  const activeFilters = useMemo(() => (problemsOn === filters.problems ? filters : { ...filters, problems: problemsOn }), [filters, problemsOn]);
  // 来源由侧栏「技能库」下的 Agent 二级目录选择；这里的「筛选」只指搜索词与「有问题」。
  const filtering = filters.query.trim() !== "" || problemsOn;
  const activeRoot = !workspace && filters.source !== "all" ? roots.find((root) => root.key === filters.source) : undefined;
  const groups = useMemo(() => buildGroups(roots, activeFilters), [roots, activeFilters]);
  const total = useMemo(() => roots.reduce((sum, root) => sum + root.skills.length, 0), [roots]);
  const warnings = (workspace ? projectView?.warnings : snapshot?.warnings) ?? [];
  const flat = useMemo(
    () => flatten(groups, collapsed, { solo: !!activeRoot, filtering, workspace }),
    [groups, collapsed, activeRoot, filtering, workspace],
  );
  const loading = workspace ? !projectView : !snapshot;
  const project = workspaces.find((item) => item.registeredPaths.includes(workspace ?? "") || item.path === workspace);

  // 范围里已经没有有问题的技能了（切了 Agent、修好了最后一个），别让一个看不见的筛选一直开着。
  useEffect(() => {
    if (filters.problems && !hasProblems && !loading) setFilters({ problems: false });
  }, [filters.problems, hasProblems, loading, setFilters]);

  const selected = useMemo(() => {
    if (!selection) return null;
    const root = roots.find((item) => item.key === selection.root);
    const skill = root?.skills.find((item) => item.name === selection.name);
    return root && skill ? { root, skill } : null;
  }, [selection, roots]);

  // 没有选中项（首次进入、被删除、被过滤掉）时，落到第一条，阅读区不留空。
  useEffect(() => {
    if (!selected && flat.length > 0) select(flat[0]);
    if (!selected && flat.length === 0 && selection) select(null);
  }, [selected, flat, selection, select]);

  // 键盘：上下移动选中项。输入框和弹窗里不拦截。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("input, textarea, [contenteditable], [role=dialog], [role=menu]") || event.metaKey || event.ctrlKey || event.altKey)) return;
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) || flat.length === 0) return;
      event.preventDefault();
      const index = flat.findIndex((item) => item.root === selection?.root && item.name === selection?.name);
      const next = event.key === "Home" ? 0 : event.key === "End" ? flat.length - 1 : Math.min(flat.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)));
      select(flat[next]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flat, selection, select]);

  useEffect(() => {
    if (!selection) return;
    listRef.current?.querySelector(`[data-key="${CSS.escape(skillKey(selection.root, selection.name))}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selection]);

  // 菜单里的「搜索」命令
  useEffect(() => {
    const onFocus = () => searchRef.current?.focus();
    window.addEventListener("asm:focus-search", onFocus);
    return () => window.removeEventListener("asm:focus-search", onFocus);
  }, []);

  function startResize(event: React.PointerEvent) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = listWidth;
    const move = (e: PointerEvent) => setListWidth(Math.min(640, Math.max(300, startWidth + e.clientX - startX)));
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      localStorage.setItem(LIST_WIDTH_KEY, String(Math.min(640, Math.max(300, startWidth + e.clientX - startX))));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const trashDo = async () => {
    if (!trashing) return;
    const { root, skill } = trashing;
    setTrashing(null);
    await run(() => call("skills.trash", { root: root.key, name: skill.name, ...(workspace ? { workspace } : {}) }), t("toast.trashed", { name: skill.name }));
  };

  const title = workspace ? (project?.name ?? workspace.split(/[\\/]/).pop() ?? workspace) : activeRoot ? rootLabel(lang, activeRoot) : t("nav.library");
  const shown = activeRoot ? activeRoot.skills.length : total;

  // 选中的 Agent 不在侧栏里了（被移除、目录消失、隐藏了内置技能、里面的技能都没有了）就回到全部。
  useEffect(() => {
    if (!workspace && snapshot && filters.source !== "all" && !roots.some((root) => root.key === filters.source && hasSkills(root))) setFilters({ source: "all" });
  }, [workspace, snapshot, roots, filters.source, setFilters]);

  return (
    <div className="page library" style={{ ["--list-w" as string]: `${listWidth}px` }}>
      <header className="page-head">
        <div className="page-title">
          {activeRoot && <AgentTile rootKey={activeRoot.key} label={title} />}
          <h1>{title}</h1>
          {shown > 0 && <span className="count num">{t("count.skills", { count: shown })}</span>}
        </div>
        <div className="page-actions">
          <Button icon={<FileUp size={15} />} onClick={() => openDialog({ type: "import", workspace })}>
            {t("action.import")}
          </Button>
          <Button variant="primary" icon={<Plus size={15} />} onClick={() => openDialog({ type: "create", workspace })}>
            {t("action.newSkill")}
          </Button>
        </div>
      </header>

      <div className="split">
        <section className="list-pane" aria-label={t("list.label")}>
          <div className="list-tools">
            <div className="search">
              <Search size={15} />
              <input
                ref={searchRef}
                className="search-input"
                placeholder={t("search.placeholder")}
                value={filters.query}
                onChange={(event) => setFilters({ query: event.target.value })}
                onKeyDown={(event) => event.key === "Escape" && (setFilters({ query: "" }), event.currentTarget.blur())}
                aria-label={t("search.label")}
              />
              {filters.query && <IconButton label={t("search.clear")} icon={<X size={14} />} style={{ width: 22, height: 22 }} onClick={() => setFilters({ query: "" })} />}
            </div>
            {(hasProblems || filtering) && (
              <div className="chips">
                {hasProblems && (
                  <button className={["chip", problemsOn && "chip-on"].filter(Boolean).join(" ")} aria-pressed={problemsOn} onClick={() => setFilters({ problems: !problemsOn })}>
                    <TriangleAlert size={13} />
                    {t("filter.problems")}
                  </button>
                )}
                {filtering && (
                  <button className="chip chip-quiet" onClick={() => setFilters({ query: "", problems: false })}>
                    {t("filter.clear")}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="list-scroll" ref={listRef} role="listbox" aria-label={t("list.label")}>
            {warnings.slice(0, 3).map((item, index) => (
              <div key={index} style={{ margin: "0 12px 8px" }}>
                <Callout>{explain(lang, item)}</Callout>
              </div>
            ))}
            {loading && (
              <div className="inline-status" style={{ padding: 24 }}>
                <Spinner /> {t("state.loading")}
              </div>
            )}
            {!loading && groups.length === 0 && (
              <EmptyState
                title={filtering ? t("empty.noMatch") : t("empty.noSources")}
                actions={filtering ? <Button onClick={() => setFilters({ query: "", problems: false })}>{t("filter.clear")}</Button> : undefined}
              >
                {filtering ? t("empty.noMatchHint") : t("empty.noSourcesHint")}
              </EmptyState>
            )}
            {groups.map((group) => (
              <GroupBlock
                key={group.root.key}
                group={group}
                workspace={workspace}
                selection={selection}
                filtering={filtering}
                solo={!!activeRoot}
                hiddenLinked={hidden[group.root.key] ?? 0}
                onSelect={select}
                askTrash={(root, skill) => setTrashing({ root, skill })}
                openCategory={setCategoryDialog}
                openPath={setPathDialog}
              />
            ))}
          </div>
          <div className="resize-handle" onPointerDown={startResize} role="separator" aria-orientation="vertical" />
        </section>

        <section className="reading-pane" aria-label={t("detail.label")}>
          {selected ? (
            <SkillDetail root={selected.root} skill={selected.skill} workspace={workspace} askTrash={(root, skill) => setTrashing({ root, skill })} openCategory={setCategoryDialog} />
          ) : (
            !loading && (
              <EmptyState title={t("empty.noSelection")}>
                {total === 0 ? (hiddenTotal > 0 ? t("empty.linkedHidden", { count: hiddenTotal }) : t("empty.firstRun")) : t("empty.noSelectionHint")}
              </EmptyState>
            )
          )}
        </section>
      </div>

      <ConfirmDialog
        open={!!trashing}
        title={t("trash.confirmTitle", { name: trashing?.skill.name })}
        description={t("trash.confirmDesc")}
        confirmLabel={t("skill.trash")}
        danger
        onConfirm={trashDo}
        onCancel={() => setTrashing(null)}
      />
      {categoryDialog && <CategoryDialog state={categoryDialog} onClose={() => setCategoryDialog(null)} />}
      {pathDialog && <SourcePathDialog root={pathDialog} onClose={() => setPathDialog(null)} />}
    </div>
  );
}

// ── 来源分组 ────────────────────────────────────────────────────────────────

interface GroupProps {
  group: Group;
  workspace?: string;
  selection: { root: string; name: string } | null;
  filtering: boolean;
  /** 只看一个 Agent：页面标题已经写了它的名字，来源条只保留路径与菜单。 */
  solo?: boolean;
  /** 这个来源里被「隐藏链接的技能」藏起来的数量。 */
  hiddenLinked?: number;
  onSelect: (selection: { root: string; name: string }) => void;
  askTrash: (root: RootView, skill: SkillView) => void;
  openCategory: (state: CategoryDialogState) => void;
  openPath: (root: RootView) => void;
}

function GroupBlock({ group, workspace, selection, filtering, solo, hiddenLinked = 0, onSelect, askTrash, openCategory, openPath }: GroupProps) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const collapsed = useStore((state) => state.collapsed[group.root.key]);
  const toggle = useStore((state) => state.toggleCollapsed);
  const run = useStore((state) => state.run);
  const toast = useStore((state) => state.toast);
  const openDialog = useStore((state) => state.openDialog);
  const home = useStore((state) => state.info?.homeDir);
  const { root } = group;
  const label = rootLabel(lang, root);
  const scope = workspace ? { workspace } : {};
  const editablePath = !workspace && root.pathEditable === true;
  const open = solo || filtering || !collapsed;

  const menu: MenuEntry[] = [
    { label: t("source.reveal"), icon: <FolderOpen size={15} />, disabled: !root.exists, onSelect: () => void call("app.reveal", { path: root.path }).catch((error) => toast("error", describe(lang, error))) },
    { label: t("category.new"), onSelect: () => openCategory({ mode: "create", root: root.key, ...scope }) },
    ...(editablePath ? ([{ type: "separator" }, { label: t("source.change"), onSelect: () => openPath(root) }] satisfies MenuEntry[]) : []),
    ...(root.custom
      ? ([
          { type: "separator" },
          { label: t("source.remove"), danger: true, onSelect: () => void run(() => call("sources.removeCustom", { id: root.key }), t("toast.sourceRemoved")) },
        ] satisfies MenuEntry[])
      : []),
  ];

  return (
    <div className="group">
      <div className={["group-head", solo && "group-head-solo"].filter(Boolean).join(" ")}>
        {!solo && (
          <button className="group-toggle" aria-expanded={open} onClick={() => toggle(root.key)}>
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <AgentTile rootKey={root.key} label={label} small />
            <span className="group-name">{label}</span>
            <span className="group-count num">{group.count}</span>
          </button>
        )}
        <Tip label={root.path}>
          <span className="group-path mono">{shortPath(root.path, home)}</span>
        </Tip>
        <Menu trigger={<IconButton label={t("action.more")} icon={<MoreHorizontal size={15} />} />} items={menu} />
      </div>

      {open && (
        <div className="group-body">
          {!root.exists && <div className="group-note">{t("source.missing")}</div>}
          {root.exists && group.count === 0 && !filtering && (
            <div className="group-note">
              {hiddenLinked > 0 ? t("source.allLinked", { count: hiddenLinked }) : t("source.empty")}
              {root.mutable && (
                <>
                  {" "}
                  <button className="link" onClick={() => openDialog({ type: "create", workspace })}>
                    {t("action.newSkill")}
                  </button>
                </>
              )}
            </div>
          )}
          {group.sections.map((section) => (
            <SectionBlock
              key={section.id ?? "loose"}
              group={group}
              section={section}
              workspace={workspace}
              selection={selection}
              filtering={filtering}
              onSelect={onSelect}
              askTrash={askTrash}
              openCategory={openCategory}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function SectionBlock({ group, section, workspace, selection, filtering, onSelect, askTrash, openCategory }: Omit<GroupProps, "openPath"> & { section: Section }) {
  const t = useT();
  const run = useStore((state) => state.run);
  const { root } = group;
  const collapseKey = sectionCollapseKey(root.key, section.id, workspace);
  const collapsed = useStore((state) => !!state.collapsed[collapseKey]);
  const toggle = useStore((state) => state.toggleCollapsed);
  const [over, setOver] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const scope = workspace ? { workspace } : {};
  const named = section.id !== null;
  const showHeader = named || root.categories.length > 0;
  const open = !showHeader || filtering || !collapsed;

  const accepts = (event: DragEvent) => event.dataTransfer.types.includes(DRAG_TYPE);
  function drop(event: DragEvent) {
    setOver(false);
    const raw = event.dataTransfer.getData(DRAG_TYPE);
    if (!raw) return;
    event.preventDefault();
    const dragged = JSON.parse(raw) as { root: string; name: string };
    if (dragged.root !== root.key) return;
    void run(() => call("categories.assign", { root: root.key, name: dragged.name, category: section.id ?? "", ...scope }));
  }

  const menu: MenuEntry[] = [
    { label: t("category.rename"), onSelect: () => openCategory({ mode: "rename", root: root.key, id: section.id!, initial: section.name ?? "", ...scope }) },
    { label: t("category.delete"), danger: true, onSelect: () => setConfirmDelete(true) },
  ];

  return (
    <div className={["section", over && "section-over"].filter(Boolean).join(" ")} onDragOver={(event) => accepts(event) && (event.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
      {showHeader && (
        <div className="section-head section-head-collapsible">
          <button
            type="button"
            className="section-toggle"
            aria-expanded={open}
            onClick={() => toggle(collapseKey)}
          >
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span className="section-name">{named ? section.name : t("category.uncategorized")}</span>
            <span className="group-count num">{section.skills.length}</span>
          </button>
          {named && <Menu trigger={<IconButton label={t("action.more")} icon={<MoreHorizontal size={14} />} style={{ width: 22, height: 22 }} />} items={menu} />}
        </div>
      )}
      {open && (
        <>
          {section.skills.map((skill) => (
            <SkillRow key={skill.name} root={root} skill={skill} workspace={workspace} selected={selection?.root === root.key && selection.name === skill.name} categoryId={section.id} onSelect={onSelect} askTrash={askTrash} openCategory={openCategory} />
          ))}
          {showHeader && section.skills.length === 0 && <div className="section-empty">{t("category.empty")}</div>}
        </>
      )}
      <ConfirmDialog
        open={confirmDelete}
        title={t("category.deleteTitle", { name: section.name })}
        description={t("category.deleteDesc")}
        confirmLabel={t("category.delete")}
        danger
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          void run(() => call("categories.delete", { root: root.key, id: section.id!, ...scope }), t("toast.categoryDeleted"));
        }}
      />
    </div>
  );
}

// ── 技能行 ──────────────────────────────────────────────────────────────────

interface RowProps {
  root: RootView;
  skill: SkillView;
  workspace?: string;
  selected: boolean;
  categoryId: string | null;
  onSelect: (selection: { root: string; name: string }) => void;
  askTrash: (root: RootView, skill: SkillView) => void;
  openCategory: (state: CategoryDialogState) => void;
}

function SkillRow({ root, skill, workspace, selected, categoryId, onSelect, askTrash, openCategory }: RowProps) {
  const t = useT();
  const query = useStore((state) => state.filters.query);
  const run = useStore((state) => state.run);
  const problem = hasProblem(skill);
  const scope = workspace ? { workspace } : {};

  function dropOnRow(event: DragEvent) {
    const raw = event.dataTransfer.getData(DRAG_TYPE);
    if (!raw) return;
    event.preventDefault();
    event.stopPropagation();
    const dragged = JSON.parse(raw) as { root: string; name: string };
    if (dragged.root !== root.key || dragged.name === skill.name) return;
    void run(() => call("categories.move", { root: root.key, name: dragged.name, category: categoryId ?? "", targetName: skill.name, position: "before", ...scope }));
  }

  return (
    <div
      className={["row", selected && "row-selected"].filter(Boolean).join(" ")}
      role="option"
      aria-selected={selected}
      data-key={skillKey(root.key, skill.name)}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ root: root.key, name: skill.name }));
        event.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(event) => event.dataTransfer.types.includes(DRAG_TYPE) && event.preventDefault()}
      onDrop={dropOnRow}
      onClick={() => onSelect({ root: root.key, name: skill.name })}
    >
      <div className="row-main">
        <div className="row-name">
          <span className="row-title">
            <Highlight text={skill.name} query={query} />
          </span>
          {isLinked(root, skill) && (
            <Tip label={t("skill.linkedHint")}>
              <span className="row-icon">
                <Link2 size={12} />
              </span>
            </Tip>
          )}
          {skill.installSource && <Badge>{skill.installSource.owner}/{skill.installSource.name}</Badge>}
          {problem && (
            <Tip label={t("skill.problemHint", { count: Math.max(1, skill.diagnostics.length) })}>
              <span className="row-icon row-warn">
                <TriangleAlert size={13} />
              </span>
            </Tip>
          )}
        </div>
        <div className="row-desc">
          {skill.description ? <Highlight text={skill.description} query={query} /> : <em>{t("skill.noDescription")}</em>}
        </div>
      </div>
      <div className="row-menu" onClick={(event) => event.stopPropagation()}>
        <Menu
          trigger={<IconButton label={t("action.more")} icon={<MoreHorizontal size={15} />} />}
          items={skillMenu({ root, skill, workspace, askTrash, openCategory })}
        />
      </div>
    </div>
  );
}
