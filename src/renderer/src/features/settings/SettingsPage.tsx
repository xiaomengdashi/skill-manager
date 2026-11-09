import { FolderOpen, Plus } from "lucide-react";
import { useState } from "react";
import type { CustomSourceScan, ScannedCustomSource } from "../../../../shared/ipc";
import type { RootView } from "../../../../shared/types";
import { call } from "../../api";
import { AgentTile } from "../../components/AgentTile";
import { Badge, Button, Callout, Field, Modal, Segmented, Spinner } from "../../components/ui";
import { shortPath } from "../../paths";
import { describe, useStore, useT, visibleRoots } from "../../store";
import { SourcePathDialog } from "../library/dialogs";
import { rootLabel } from "../library/model";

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

  const describeCandidate = (item: ScannedCustomSource) => (item.registered ? t("custom.registered") : item.conflict ? t("custom.conflict") : t("count.skills", { count: item.skillCount }));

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
                <input type="checkbox" disabled={item.registered || item.conflict} checked={!!chosen[item.path]} onChange={(event) => setChosen({ ...chosen, [item.path]: event.target.checked })} />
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

function SourceRow({ root, onChange }: { root: RootView; onChange: (root: RootView) => void }) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const run = useStore((state) => state.run);
  const toast = useStore((state) => state.toast);
  const home = useStore((state) => state.info?.homeDir);
  const label = rootLabel(lang, root);
  return (
    <li className="source-row">
      <AgentTile rootKey={root.key} label={label} />
      <div className="source-main">
        <div className="source-name">
          {label}
          {!root.exists && <Badge tone="warn">{t("source.missingShort")}</Badge>}
          {root.overridden && <Badge tone="accent">{t("source.customized")}</Badge>}
          {root.mutable && <Badge>{t("source.writable")}</Badge>}
        </div>
        <div className="mono source-path" title={root.path}>
          {shortPath(root.path, home)}
        </div>
      </div>
      <Button size="sm" variant="ghost" icon={<FolderOpen size={14} />} disabled={!root.exists} onClick={() => void call("app.reveal", { path: root.path }).catch((error) => toast("error", describe(lang, error)))}>
        {t("source.reveal")}
      </Button>
      {root.custom ? (
        <Button size="sm" variant="ghost" onClick={() => void run(() => call("sources.removeCustom", { id: root.key }), t("toast.sourceRemoved"))}>
          {t("source.remove")}
        </Button>
      ) : root.key !== "agents" && root.kind !== "mirror" ? (
        <Button size="sm" onClick={() => onChange(root)}>
          {t("source.change")}
        </Button>
      ) : null}
    </li>
  );
}

export function SettingsPage() {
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
  const [editing, setEditing] = useState<RootView | null>(null);
  const [addingCustom, setAddingCustom] = useState(false);
  const roots = visibleRoots((snapshot?.roots ?? []).filter((root) => root.scope !== "project"));

  return (
    <div className="page">
      <header className="page-head">
        <div className="page-title">
          <h1>{t("nav.settings")}</h1>
        </div>
      </header>
      <div className="scroll-page">
        <div className="settings">
          <section className="setting">
            <div>
              <h2>{t("settings.language")}</h2>
              <p>{t("settings.languageHint")}</p>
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
          </section>
          <section className="setting">
            <div>
              <h2>{t("settings.theme")}</h2>
              <p>{t("settings.themeHint")}</p>
            </div>
            <Segmented
              label={t("settings.theme")}
              value={settings.theme}
              onChange={(theme) => void setSettings({ theme })}
              options={[
                { value: "system", label: t("settings.system") },
                { value: "light", label: t("settings.light") },
                { value: "dark", label: t("settings.dark") },
              ]}
            />
          </section>

          <section className="setting">
            <div>
              <h2>{t("settings.builtin")}</h2>
              <p>{t("settings.builtinHint")}</p>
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
          </section>

          <section className="setting">
            <div>
              <h2>{t("settings.linked")}</h2>
              <p>{t("settings.linkedHint")}</p>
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
          </section>

          <section className="setting setting-block">
            <div className="setting-head">
              <div>
                <h2>{t("settings.sources")}</h2>
                <p>{t("settings.sourcesHint")}</p>
              </div>
              <Button icon={<Plus size={15} />} onClick={() => setAddingCustom(true)}>
                {t("custom.add")}
              </Button>
            </div>
            <ul className="source-list">
              {roots.map((root) => (
                <SourceRow key={root.key} root={root} onChange={setEditing} />
              ))}
            </ul>
          </section>

          <section className="setting setting-block">
            <div>
              <h2>{t("settings.data")}</h2>
              <p>{t("settings.dataHint")}</p>
            </div>
            {info && (
              <div className="pathline">
                <span className="mono pathline-text" title={info.dataDir}>{shortPath(info.dataDir, info.homeDir)}</span>
                <Button size="sm" icon={<FolderOpen size={14} />} onClick={() => void call("app.reveal", { path: info.dataDir }).catch((error) => toast("error", describe(lang, error)))}>
                  {t("source.reveal")}
                </Button>
              </div>
            )}
            {info && (
              <p className="about">
                {info.name} {info.version}
              </p>
            )}
          </section>
        </div>
      </div>
      {editing && <SourcePathDialog root={editing} onClose={() => setEditing(null)} />}
      {addingCustom && <CustomSourceDialog onClose={() => setAddingCustom(false)} />}
    </div>
  );
}
