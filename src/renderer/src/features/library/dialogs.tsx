import { FileUp, FolderOpen } from "lucide-react";
import { useEffect, useState } from "react";
import type { ImportResult, RootView } from "../../../../shared/types";
import { call } from "../../api";
import { Button, Callout, Field, Modal, Spinner } from "../../components/ui";
import { shortPath } from "../../paths";
import { describe, useStore, useT } from "../../store";
import { rootLabel } from "./model";

/** 创建/导入完成后，把新技能选中。项目级写入的目标来源要从项目视图里找。 */
function selectCreated(name: string, workspace?: string) {
  const { projectViews, select } = useStore.getState();
  const root = workspace ? projectViews[workspace]?.roots.find((item) => item.kind === "project-agents")?.key : "agents";
  if (root) select({ root, name });
}

// ── 新建技能 ────────────────────────────────────────────────────────────────

export function CreateSkillDialog({ workspace, onClose }: { workspace?: string; onClose: () => void }) {
  const t = useT();
  const run = useStore((state) => state.run);
  const destinations = useStore((state) => state.snapshot?.writeDestinations);
  const home = useStore((state) => state.info?.homeDir);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const target = workspace ? `${workspace}/.agents/skills` : destinations?.find((item) => item.key === "agents")?.path;
  const ready = name.trim() !== "" && description.trim() !== "" && body.trim() !== "";

  async function submit() {
    setBusy(true);
    const created = await run(() => call("skills.create", { name, description, body, ...(workspace ? { workspace } : {}) }), (value) => t("toast.created", { name: value.name }));
    setBusy(false);
    if (!created) return;
    onClose();
    selectCreated(created.name, workspace);
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("create.title")}
      description={target ? t("create.where", { path: shortPath(target, home) }) : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button variant="primary" disabled={!ready || busy} onClick={submit}>
            {t("create.submit")}
          </Button>
        </>
      }
    >
      <Field label={t("create.name")} htmlFor="create-name" hint={t("create.nameHint")}>
        <input id="create-name" className="input" value={name} onChange={(event) => setName(event.target.value)} placeholder="code-review-helper" autoFocus />
      </Field>
      <Field label={t("create.description")} htmlFor="create-description" hint={t("create.descriptionHint")}>
        <input id="create-description" className="input" value={description} onChange={(event) => setDescription(event.target.value)} />
      </Field>
      <Field label={t("create.body")} htmlFor="create-body">
        <textarea id="create-body" className="textarea" value={body} onChange={(event) => setBody(event.target.value)} placeholder={t("create.bodyPlaceholder")} />
      </Field>
    </Modal>
  );
}

// ── 导入技能 ────────────────────────────────────────────────────────────────

export function ImportDialog({ workspace, initialSource, onClose }: { workspace?: string; initialSource?: string; onClose: () => void }) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const run = useStore((state) => state.run);
  const [source, setSource] = useState<string | null>(initialSource ?? null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [overwrite, setOverwrite] = useState(false);

  // 选好来源就先预检一遍：展示将安装什么、哪些同名、哪些不合格。
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    setChecking(true);
    setPreview(null);
    setProblem(null);
    call("skills.import", { source, dryRun: true, ...(workspace ? { workspace } : {}) })
      .then((result) => !cancelled && setPreview(result))
      .catch((error) => !cancelled && setProblem(describe(lang, error)))
      .finally(() => !cancelled && setChecking(false));
    return () => {
      cancelled = true;
    };
  }, [source, workspace, lang]);

  async function pick(mode: "file" | "folder") {
    const chosen = await call("app.pick", { mode, title: t(mode === "file" ? "import.pickFile" : "import.pickFolder") }).catch(() => null);
    if (chosen) setSource(chosen);
  }

  async function install() {
    if (!source) return;
    setBusy(true);
    const result = await run(
      () => call("skills.import", { source, conflict: overwrite ? "overwrite" : "skip", ...(workspace ? { workspace } : {}) }),
      (value) => t("toast.imported", { count: value.imported?.length ?? 0 }),
    );
    setBusy(false);
    if (!result) return;
    onClose();
    const first = result.imported?.[0]?.name;
    if (first) selectCreated(first, workspace);
  }

  const pending = preview?.pending ?? [];
  const conflicts = preview?.conflicts ?? [];
  const failed = preview?.failed ?? [];
  const installable = pending.length + (overwrite ? conflicts.length : 0);

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("import.title")}
      description={t("import.desc")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button variant="primary" disabled={!preview || installable === 0 || busy} onClick={install}>
            {t("import.submit")}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", gap: 8 }}>
        <Button icon={<FileUp size={15} />} onClick={() => pick("file")}>
          {t("import.pickFile")}
        </Button>
        <Button icon={<FolderOpen size={15} />} onClick={() => pick("folder")}>
          {t("import.pickFolder")}
        </Button>
      </div>
      <div className="field-hint">{t("import.dropHint")}</div>
      {source && <div className="mono path-box">{source}</div>}
      {checking && (
        <div className="inline-status">
          <Spinner /> {t("import.checking")}
        </div>
      )}
      {problem && <Callout tone="danger">{problem}</Callout>}
      {preview && (
        <div className="import-preview">
          {pending.length > 0 && (
            <section>
              <div className="field-label">{t("import.willInstall", { count: pending.length })}</div>
              <ul className="plain-list">
                {pending.map((item) => (
                  <li key={item.name} className="mono">
                    {item.name}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {conflicts.length > 0 && (
            <section>
              <div className="field-label">{t("import.conflicts", { count: conflicts.length })}</div>
              <ul className="plain-list">
                {conflicts.map((item) => (
                  <li key={item.name} className="mono">
                    {item.name}
                  </li>
                ))}
              </ul>
              <label className="check">
                <input type="checkbox" checked={overwrite} onChange={(event) => setOverwrite(event.target.checked)} />
                {t("import.overwrite")}
              </label>
            </section>
          )}
          {failed.map((item) => (
            <Callout key={`${item.source}${item.code}`} tone="danger">
              <span className="mono">{item.source}</span>
              <div>{item.code ? t(item.code, item.params as Record<string, string>) : item.error}</div>
            </Callout>
          ))}
        </div>
      )}
      {!source && <div className="field-hint">{t("import.note")}</div>}
    </Modal>
  );
}

// ── 分类 ────────────────────────────────────────────────────────────────────

export interface CategoryDialogState {
  mode: "create" | "rename";
  root: string;
  id?: string;
  initial?: string;
  workspace?: string;
  /** 新建后立刻把这个技能归进去。 */
  assign?: string;
}

export function CategoryDialog({ state, onClose }: { state: CategoryDialogState; onClose: () => void }) {
  const t = useT();
  const run = useStore((store) => store.run);
  const [name, setName] = useState(state.initial ?? "");
  const [busy, setBusy] = useState(false);
  const scope = state.workspace ? { workspace: state.workspace } : {};

  async function submit() {
    setBusy(true);
    const done = await run(async () => {
      if (state.mode === "rename") return call("categories.rename", { root: state.root, id: state.id!, name, ...scope });
      const created = await call("categories.create", { root: state.root, name, ...scope });
      if (state.assign) await call("categories.assign", { root: state.root, name: state.assign, category: created.category.id, ...scope });
      return created;
    });
    setBusy(false);
    if (done) onClose();
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(state.mode === "create" ? "category.createTitle" : "category.renameTitle")}
      description={t("category.note")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button variant="primary" disabled={name.trim() === "" || busy} onClick={submit}>
            {t(state.mode === "create" ? "action.create" : "action.save")}
          </Button>
        </>
      }
    >
      <Field label={t("category.name")} htmlFor="category-name">
        <input
          id="category-name"
          className="input"
          value={name}
          maxLength={24}
          autoFocus
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && name.trim() && !busy && void submit()}
        />
      </Field>
    </Modal>
  );
}

// ── 修改来源目录 ────────────────────────────────────────────────────────────

export function SourcePathDialog({ root, onClose }: { root: RootView; onClose: () => void }) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const run = useStore((state) => state.run);
  const [path, setPath] = useState(root.path);
  const [busy, setBusy] = useState(false);

  async function save(next: string | null) {
    setBusy(true);
    const done = await run(() => call("sources.setPath", { key: root.key, path: next }), t(next === null ? "toast.pathReset" : "toast.pathSaved"));
    setBusy(false);
    if (done) onClose();
  }

  async function browse() {
    const chosen = await call("app.pick", { mode: "folder", title: t("source.pickTitle") }).catch(() => null);
    if (chosen) setPath(chosen);
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("source.changeTitle", { name: rootLabel(lang, root) })}
      description={t("source.changeDesc")}
      footer={
        <>
          {root.overridden && (
            <Button variant="ghost" disabled={busy} onClick={() => save(null)} style={{ marginRight: "auto" }}>
              {t("source.reset")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button variant="primary" disabled={busy || path.trim() === "" || path === root.path} onClick={() => save(path.trim())}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <Field label={t("source.folder")} htmlFor="source-path" hint={root.defaultPath ? t("source.defaultHint", { path: root.defaultPath }) : undefined}>
        <div style={{ display: "flex", gap: 8 }}>
          <input id="source-path" className="input mono" value={path} onChange={(event) => setPath(event.target.value)} />
          <Button onClick={browse}>{t("action.browse")}</Button>
        </div>
      </Field>
    </Modal>
  );
}

// ── 全局对话框（菜单与快捷键触发） ──────────────────────────────────────────

export function DialogHost() {
  const dialog = useStore((state) => state.dialog);
  const close = useStore((state) => state.closeDialog);
  if (!dialog) return null;
  if (dialog.type === "create") return <CreateSkillDialog workspace={dialog.workspace} onClose={close} />;
  return <ImportDialog workspace={dialog.workspace} initialSource={dialog.source} onClose={close} />;
}
