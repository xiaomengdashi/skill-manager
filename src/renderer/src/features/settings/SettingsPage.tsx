import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FolderCog,
  FolderOpen,
  Lock,
  Monitor,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import logoUrl from "../../../../../assets/logo.svg";
import type { CustomSourceScan, ScannedCustomSource, Settings } from "../../../../shared/ipc";
import type { RootView } from "../../../../shared/types";
import { call } from "../../api";
import { AgentTile } from "../../components/AgentTile";
import { Badge, Button, Callout, Field, IconButton, Modal, Segmented, Spinner } from "../../components/ui";
import { shortPath } from "../../paths";
import { describe, useStore, useT, visibleRoots, type SettingsTab } from "../../store";
import { SourcePathDialog } from "../library/dialogs";
import { rootLabel } from "../library/model";

type SourceFilter = "all" | "editable" | "custom";

function formatPlatform(platform?: string) {
  if (platform === "darwin") return "macOS";
  if (platform === "win32") return "Windows";
  if (platform === "linux") return "Linux";
  return platform ?? "";
}

function CustomSourceDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const run = useStore((state) => state.run);
  const [folder, setFolder] = useState<string | null>(null);
  const [scan, setScan] = useState<CustomSourceScan | null>(null);
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [label, setLabel] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function pickAndScan() {
    const path = await call("app.pick", { mode: "folder", title: t("custom.pickTitle") }).catch(() => null);
    if (!path) return;
    setFolder(path);
    setScan(null);
    setProblem(null);
    setBusy(true);
    try {
      const result = await call("sources.scanCustom", { path });
      setScan(result);
      setChosen(Object.fromEntries(result.candidates.map((item) => [item.path, !item.conflict && !item.registered])));
    } catch (error) {
      setProblem(describe(lang, error));
    } finally {
      setBusy(false);
    }
  }

  const picked = (scan?.candidates ?? []).filter((item) => chosen[item.path]);

  async function add(sources: { path: string; label: string; group?: string }[]) {
    setBusy(true);
    const done = await run(() => call("sources.addCustom", { sources }), t("toast.sourceAdded", { count: sources.length }));
    setBusy(false);
    if (done) onClose();
  }

  const describeCandidate = (item: ScannedCustomSource) =>
    item.registered ? t("custom.registered") : item.conflict ? t("custom.conflict") : t("count.skills", { count: item.skillCount });

  return (
    <Modal
      open
      wide
      onOpenChange={(open) => !open && onClose()}
      title={t("custom.title")}
      description={t("custom.desc")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button variant="primary" disabled={busy || picked.length === 0} onClick={() => void add(picked.map((item) => ({ path: item.path, label: item.label, group: item.group })))}>
            {t("custom.addSelected", { count: picked.length })}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <Button icon={<FolderOpen size={15} />} onClick={() => void pickAndScan()}>
          {t("custom.pick")}
        </Button>
        {busy && <Spinner />}
      </div>
      {folder && <div className="mono path-box">{folder}</div>}
      {problem && <Callout tone="danger">{problem}</Callout>}
      {scan && scan.candidates.length > 0 && (
        <ul className="plain-list candidates">
          {scan.candidates.map((item) => (
            <li key={item.path}>
              <label className="check">
                <input
                  type="checkbox"
                  disabled={item.registered || item.conflict}
                  checked={!!chosen[item.path]}
                  onChange={(event) => setChosen({ ...chosen, [item.path]: event.target.checked })}
                />
                <span>
                  <span className="choice-title">{item.label}</span>
                  <span className="mono choice-path">{item.path}</span>
                </span>
                <span className="candidate-note">{describeCandidate(item)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {scan && scan.candidates.length === 0 && (
        <>
          <Callout tone="info">{t("custom.noneFound")}</Callout>
          <Field label={t("custom.label")} htmlFor="custom-label" hint={t("custom.labelHint")}>
            <div style={{ display: "flex", gap: 8 }}>
              <input id="custom-label" className="input" value={label} onChange={(event) => setLabel(event.target.value)} placeholder={folder?.split(/[\\/]/).pop()} />
              <Button disabled={busy || !folder} onClick={() => void add([{ path: folder!, label: label.trim() || folder!.split(/[\\/]/).pop() || "Custom" }])}>
                {t("custom.addFolder")}
              </Button>
            </div>
          </Field>
        </>
      )}
    </Modal>
  );
}

function ThemePicker({ value, onChange }: { value: Settings["theme"]; onChange: (theme: Settings["theme"]) => void }) {
  const t = useT();
  const options: { value: Settings["theme"]; label: string; icon: ReactNode }[] = [
    { value: "system", label: t("settings.system"), icon: <Monitor size={13} /> },
    { value: "light", label: t("settings.light"), icon: <Sun size={13} /> },
    { value: "dark", label: t("settings.dark"), icon: <Moon size={13} /> },
  ];

  return (
    <div className="theme-grid" role="tablist" aria-label={t("settings.theme")}>
      {options.map((item) => {
        const selected = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={selected}
            className={["theme-card", selected && "is-selected"].filter(Boolean).join(" ")}
            onClick={() => onChange(item.value)}
          >
            <span className={`theme-preview theme-preview-${item.value}`} aria-hidden="true">
              <span className="theme-preview-pane theme-preview-left">
                <span className="theme-dot" />
                <span className="theme-line theme-line-s" />
                <span className="theme-line theme-line-m" />
                <span className="theme-line theme-line-s" />
              </span>
              <span className="theme-preview-pane theme-preview-right">
                <span className="theme-bar" />
                <span className="theme-line theme-line-l" />
                <span className="theme-line theme-line-m" />
              </span>
            </span>
            <span className="theme-card-foot">
              <span className="theme-card-label">
                {item.icon}
                {item.label}
              </span>
              <span className="theme-card-check" aria-hidden="true">
                {selected && <Check size={11} strokeWidth={2.6} />}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function SourceRow({
  root,
  primary,
  onChange,
}: {
  root: RootView;
  primary?: boolean;
  onChange: (root: RootView) => void;
}) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const run = useStore((state) => state.run);
  const toast = useStore((state) => state.toast);
  const home = useStore((state) => state.info?.homeDir);
  const label = rootLabel(lang, root);
  const skillCount = root.skills.length;

  function copyPath() {
    void navigator.clipboard.writeText(root.path).then(() => toast("info", t("toast.pathCopied")));
  }

  function revealPath() {
    void call("app.reveal", { path: root.path }).catch((error) => toast("error", describe(lang, error)));
  }

  return (
    <li className={["source-row", primary && "source-row-primary"].filter(Boolean).join(" ")}>
      <AgentTile rootKey={root.key} label={label} />
      <div className="source-main">
        <div className="source-name">
          <span className="source-title">{label}</span>
          {skillCount > 0 && <span className="source-count num">{skillCount}</span>}
          {primary && (
            <Badge tone="ok">
              <span className="status-dot" aria-hidden="true" />
              {t("settings.writableNote")}
            </Badge>
          )}
          {root.overridden && <Badge tone="accent">{t("source.customized")}</Badge>}
          {!root.exists && <Badge tone="warn">{t("source.missingShort")}</Badge>}
        </div>
        <div className="mono source-path" title={root.path}>
          {shortPath(root.path, home)}
        </div>
      </div>
      <div className="source-actions">
        {root.pathEditable && (
          <Button size="sm" icon={<FolderCog size={13} />} onClick={() => onChange(root)}>
            {t("source.change")}
          </Button>
        )}
        {root.custom && (
          <Button
            size="sm"
            variant="ghost"
            className="source-remove-btn"
            icon={<Trash2 size={13} />}
            onClick={() => void run(() => call("sources.removeCustom", { id: root.key }), t("toast.sourceRemoved"))}
          >
            {t("source.remove")}
          </Button>
        )}
        <div className="source-icon-actions">
          <IconButton label={t("skill.copyPath")} icon={<Copy size={14} />} onClick={copyPath} />
          <IconButton label={t("source.reveal")} icon={<FolderOpen size={14} />} disabled={!root.exists} onClick={revealPath} />
        </div>
      </div>
    </li>
  );
}

export function SettingsPage({ tab }: { tab: SettingsTab }) {
  const t = useT();
  const settings = useStore((state) => state.settings);
  const setSettings = useStore((state) => state.setSettings);
  const info = useStore((state) => state.info);
  const snapshot = useStore((state) => state.snapshot);
  const toast = useStore((state) => state.toast);
  const lang = useStore((state) => state.lang);
  const showBuiltin = useStore((state) => state.showBuiltin);
  const setShowBuiltin = useStore((state) => state.setShowBuiltin);
  const hideLinked = useStore((state) => state.hideLinked);
  const setHideLinked = useStore((state) => state.setHideLinked);

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [sourceQuery, setSourceQuery] = useState("");
  const [builtinOpen, setBuiltinOpen] = useState(false);
  const [editing, setEditing] = useState<RootView | null>(null);
  const [addingCustom, setAddingCustom] = useState(false);

  const roots = useMemo(
    () => visibleRoots((snapshot?.roots ?? []).filter((root) => root.scope !== "project")),
    [snapshot],
  );

  const primaryRoot = useMemo(() => roots.find((r) => r.key === "agents") ?? null, [roots]);
  const agentRoots = useMemo(() => roots.filter((r) => r.key !== "agents" && !r.custom && !r.builtin), [roots]);
  const customRoots = useMemo(() => roots.filter((r) => r.custom), [roots]);
  const builtinRoots = useMemo(() => roots.filter((r) => r.builtin), [roots]);

  const editableCount = useMemo(() => roots.filter((r) => r.pathEditable).length, [roots]);
  const builtinSkillTotal = useMemo(() => builtinRoots.reduce((sum, r) => sum + r.skills.length, 0), [builtinRoots]);

  const normalizedQuery = sourceQuery.trim().toLowerCase();
  const matchesQuery = (root: RootView) => {
    if (!normalizedQuery) return true;
    const label = rootLabel(lang, root).toLowerCase();
    return label.includes(normalizedQuery) || root.key.toLowerCase().includes(normalizedQuery) || root.path.toLowerCase().includes(normalizedQuery);
  };

  const filteredPrimary = sourceFilter === "all" && primaryRoot && matchesQuery(primaryRoot) ? primaryRoot : null;
  const filteredAgents = useMemo(() => {
    if (sourceFilter === "custom") return [];
    const base = sourceFilter === "editable" ? agentRoots.filter((r) => r.pathEditable) : agentRoots;
    return base.filter(matchesQuery);
  }, [agentRoots, sourceFilter, normalizedQuery, lang]);
  const filteredCustom = useMemo(() => {
    if (sourceFilter === "editable") return [];
    return customRoots.filter(matchesQuery);
  }, [customRoots, sourceFilter, normalizedQuery, lang]);
  const filteredBuiltin = useMemo(() => {
    if (sourceFilter !== "all") return [];
    return builtinRoots.filter(matchesQuery);
  }, [builtinRoots, sourceFilter, normalizedQuery, lang]);

  const hasAnyFilteredSource = Boolean(filteredPrimary) || filteredAgents.length > 0 || filteredCustom.length > 0 || filteredBuiltin.length > 0;
  const showBuiltinList = builtinOpen || (normalizedQuery.length > 0 && filteredBuiltin.length > 0);

  const filterTabs: { id: SourceFilter; label: string; count: number }[] = [
    { id: "all", label: t("settings.sourcesFilterAll"), count: roots.length },
    { id: "editable", label: t("settings.sourcesFilterEditable"), count: editableCount },
    { id: "custom", label: t("settings.sourcesFilterCustom"), count: customRoots.length },
  ];

  const pageTitle =
    tab === "general"
      ? t("settings.tabGeneral")
      : tab === "sources"
        ? t("settings.sources")
        : t("settings.navStorage");

  return (
    <div className="page">
      <header className="page-head">
        <div className="page-title">
          <h1>{pageTitle}</h1>
          {tab === "sources" && roots.length > 0 && (
            <span className="count num">{t("settings.sourcesCount", { count: roots.length })}</span>
          )}
        </div>
        {tab === "sources" && (
          <div className="page-actions">
            <Button variant="primary" icon={<Plus size={15} />} onClick={() => setAddingCustom(true)}>
              {t("custom.add")}
            </Button>
          </div>
        )}
      </header>

      <div className="scroll-page">
        <div key={tab} className="settings-canvas settings-page-body">
          {tab === "general" && (
            <>
              <section className="settings-section">
                <header className="settings-section-head">
                  <div>
                    <h2>{t("settings.navGeneral")}</h2>
                    <p>{t("settings.sectionGeneralDesc")}</p>
                  </div>
                </header>

                <div className="settings-group">
                  <div className="settings-item settings-item-stack">
                    <div className="settings-item-meta">
                      <div className="settings-item-title">{t("settings.theme")}</div>
                      <p className="settings-item-desc">{t("settings.themeHint")}</p>
                    </div>
                    <ThemePicker value={settings.theme} onChange={(theme) => void setSettings({ theme })} />
                  </div>

                  <div className="settings-item">
                    <div className="settings-item-meta">
                      <div className="settings-item-title">{t("settings.language")}</div>
                      <p className="settings-item-desc">{t("settings.languageHint")}</p>
                    </div>
                    <Segmented
                      label={t("settings.language")}
                      value={settings.language}
                      onChange={(language) => void setSettings({ language })}
                      options={[
                        { value: "system", label: t("settings.system") },
                        { value: "zh", label: "中文" },
                        { value: "en", label: "English" },
                      ]}
                    />
                  </div>
                </div>
              </section>

              <section className="settings-section">
                <header className="settings-section-head">
                  <div>
                    <h2>{t("settings.navLibrary")}</h2>
                    <p>{t("settings.sectionLibraryDesc")}</p>
                  </div>
                </header>

                <div className="settings-group">
                  <div className="settings-item">
                    <div className="settings-item-meta">
                      <div className="settings-item-title">{t("settings.builtin")}</div>
                      <p className="settings-item-desc">{t("settings.builtinHint")}</p>
                      {builtinRoots.length > 0 && (
                        <span className="settings-inline-stat">
                          {t("settings.builtinCountHint", { sources: builtinRoots.length, skills: builtinSkillTotal })}
                        </span>
                      )}
                    </div>
                    <Segmented
                      label={t("settings.builtin")}
                      value={showBuiltin ? "show" : "hide"}
                      onChange={(value) => setShowBuiltin(value === "show")}
                      options={[
                        { value: "hide", label: t("action.hide") },
                        { value: "show", label: t("action.show") },
                      ]}
                    />
                  </div>

                  <div className="settings-item">
                    <div className="settings-item-meta">
                      <div className="settings-item-title">{t("settings.linked")}</div>
                      <p className="settings-item-desc">{t("settings.linkedHint")}</p>
                    </div>
                    <Segmented
                      label={t("settings.linked")}
                      value={hideLinked ? "hide" : "show"}
                      onChange={(value) => setHideLinked(value === "hide")}
                      options={[
                        { value: "hide", label: t("action.hide") },
                        { value: "show", label: t("action.show") },
                      ]}
                    />
                  </div>
                </div>
              </section>
            </>
          )}

          {tab === "sources" && (
            <section className="settings-section">
              <p className="settings-lead">{t("settings.sourcesHint")}</p>

              <div className="sources-toolbar">
                <div className="sources-filter-pills" role="group" aria-label={t("settings.sources")}>
                  {filterTabs.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={["sources-pill", sourceFilter === item.id && "is-active"].filter(Boolean).join(" ")}
                      aria-pressed={sourceFilter === item.id}
                      onClick={() => setSourceFilter(item.id)}
                    >
                      <span>{item.label}</span>
                      <span className="sources-pill-count num">{item.count}</span>
                    </button>
                  ))}
                </div>
                <div className="sources-search">
                  <Search size={13} />
                  <input
                    className="sources-search-input"
                    value={sourceQuery}
                    placeholder={t("settings.sourcesSearch")}
                    onChange={(event) => setSourceQuery(event.target.value)}
                    onKeyDown={(event) => event.key === "Escape" && setSourceQuery("")}
                  />
                  {sourceQuery && (
                    <IconButton label={t("search.clear")} icon={<X size={13} />} style={{ width: 20, height: 20 }} onClick={() => setSourceQuery("")} />
                  )}
                </div>
              </div>

              <div className="sources-stack">
                {filteredPrimary && (
                  <div className="source-subblock">
                    <div className="source-subhead">{t("settings.sourcesGroupPrimary")}</div>
                    <ul className="source-list">
                      <SourceRow root={filteredPrimary} primary onChange={setEditing} />
                    </ul>
                  </div>
                )}

                {filteredAgents.length > 0 && (
                  <div className="source-subblock">
                    <div className="source-subhead">
                      <span>{t("settings.sourcesGroupAgents")}</span>
                      <span className="source-subhead-count num">{filteredAgents.length}</span>
                    </div>
                    <ul className="source-list">
                      {filteredAgents.map((root) => (
                        <SourceRow key={root.key} root={root} onChange={setEditing} />
                      ))}
                    </ul>
                  </div>
                )}

                {(filteredCustom.length > 0 || (sourceFilter === "custom" && !normalizedQuery)) && (
                  <div className="source-subblock">
                    <div className="source-subhead">
                      <span>{t("settings.sourcesGroupCustom")}</span>
                      <span className="source-subhead-count num">{filteredCustom.length}</span>
                    </div>
                    {filteredCustom.length > 0 ? (
                      <ul className="source-list">
                        {filteredCustom.map((root) => (
                          <SourceRow key={root.key} root={root} onChange={setEditing} />
                        ))}
                      </ul>
                    ) : (
                      <div className="source-empty-bar">
                        <span>{t("settings.sourcesCustomEmpty")}</span>
                        <Button size="sm" icon={<Plus size={13} />} onClick={() => setAddingCustom(true)}>
                          {t("custom.add")}
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {filteredBuiltin.length > 0 && (
                  <div className="source-subblock">
                    <div className="settings-disclosure">
                      <button
                        type="button"
                        className="settings-disclosure-head"
                        aria-expanded={showBuiltinList}
                        onClick={() => setBuiltinOpen((open) => !open)}
                      >
                        {showBuiltinList ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        <span className="settings-disclosure-title">{t("settings.sourcesGroupBuiltin")}</span>
                        <span className="settings-disclosure-meta num">
                          {t("settings.sourcesBuiltinSummary", {
                            sources: filteredBuiltin.length,
                            skills: filteredBuiltin.reduce((sum, r) => sum + r.skills.length, 0),
                          })}
                        </span>
                        <span className="settings-disclosure-lock">
                          <Lock size={11} />
                          {t("settings.readonlyNote")}
                        </span>
                      </button>
                      {showBuiltinList && (
                        <ul className="source-list source-list-nested">
                          {filteredBuiltin.map((root) => (
                            <SourceRow key={root.key} root={root} onChange={setEditing} />
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {!hasAnyFilteredSource && !(sourceFilter === "custom" && !normalizedQuery) && (
                  <div className="source-empty-bar">
                    <span>{t("settings.sourcesNoMatch")}</span>
                    {(normalizedQuery || sourceFilter !== "all") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setSourceQuery("");
                          setSourceFilter("all");
                        }}
                      >
                        {t("filter.clear")}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}

          {tab === "storage" && (
            <>
              <section className="settings-section">
                <header className="settings-section-head">
                  <div>
                    <h2>{t("settings.data")}</h2>
                    <p>{t("settings.dataHint")}</p>
                  </div>
                </header>

                <div className="settings-group">
                  <div className="settings-item settings-item-stack">
                    {info && (
                      <div className="settings-path-bar">
                        <span className="mono settings-path-value" title={info.dataDir}>
                          {shortPath(info.dataDir, info.homeDir)}
                        </span>
                        <div className="settings-path-actions">
                          <IconButton
                            label={t("skill.copyPath")}
                            icon={<Copy size={14} />}
                            onClick={() => void navigator.clipboard.writeText(info.dataDir).then(() => toast("info", t("toast.pathCopied")))}
                          />
                          <Button
                            size="sm"
                            icon={<FolderOpen size={13} />}
                            onClick={() => void call("app.reveal", { path: info.dataDir }).catch((error) => toast("error", describe(lang, error)))}
                          >
                            {t("source.reveal")}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </section>

              {info && (
                <section className="settings-section">
                  <header className="settings-section-head">
                    <div>
                      <h2>{t("settings.about")}</h2>
                    </div>
                  </header>

                  <div className="settings-group">
                    <div className="settings-about settings-about-standalone">
                      <img className="settings-about-logo" src={logoUrl} alt="" aria-hidden="true" draggable={false} />
                      <div className="settings-about-main">
                        <div className="settings-about-title">
                          <span>{info.name}</span>
                          <Badge>v{info.version}</Badge>
                        </div>
                        <p className="settings-about-sub">{t("settings.aboutSubtitle")}</p>
                      </div>
                      {info.platform && <span className="settings-about-platform mono">{formatPlatform(info.platform)}</span>}
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {editing && <SourcePathDialog root={editing} onClose={() => setEditing(null)} />}
      {addingCustom && <CustomSourceDialog onClose={() => setAddingCustom(false)} />}
    </div>
  );
}
