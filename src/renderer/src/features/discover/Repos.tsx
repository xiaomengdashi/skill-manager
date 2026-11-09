import { ChevronDown, ChevronRight, Download, GitBranch, MoreHorizontal, Plus, RefreshCw, Undo2 } from "lucide-react";
import { useState } from "react";
import type { RepositoryInstallation, RepositorySkillView, RepositoryView, UpdatePreview } from "../../../../shared/ipc";
import type { WorkspaceRow } from "../../../../shared/types";
import { call } from "../../api";
import { Badge, Button, Callout, ConfirmDialog, EmptyState, Field, IconButton, Menu, Modal, Spinner } from "../../components/ui";
import { explain, formatDate } from "../../i18n";
import { describe, useStore, useT } from "../../store";
import { InstallDialog } from "./InstallDialog";

const STATUS_TONE: Record<string, "ok" | "accent" | "warn" | "danger" | undefined> = { installed: "ok", update: "accent", conflict: "warn", invalid: "danger" };

/** 安装记录里存的是项目根；管理操作要用已登记的工作区路径。 */
function registeredFor(workspaces: WorkspaceRow[], projectRoot?: string) {
  if (projectRoot === undefined) return { ok: true as const, workspace: undefined };
  const row = workspaces.find((item) => item.projectRoot === projectRoot || item.path === projectRoot);
  return row ? { ok: true as const, workspace: row.registeredPaths[0] ?? row.path } : { ok: false as const, workspace: undefined };
}

interface UpdateState {
  repo: RepositoryView;
  skill: RepositorySkillView;
  installation: RepositoryInstallation;
  workspace?: string;
  rollback: boolean;
  preview?: UpdatePreview;
  error?: string;
}

function UpdateDialog({ state, onClose }: { state: UpdateState; onClose: () => void }) {
  const t = useT();
  const run = useStore((store) => store.run);
  const [busy, setBusy] = useState(false);
  const { preview } = state;
  const request = { id: state.repo.id, path: state.skill.path, ...(state.workspace ? { workspace: state.workspace } : {}) };

  async function apply() {
    if (!preview) return;
    setBusy(true);
    const channel = state.rollback ? "repositories.rollback" : "repositories.update";
    const done = await run(() => call(channel, { ...request, token: preview.token }), t(state.rollback ? "toast.rolledBack" : "toast.updated", { name: state.skill.name }));
    await useStore.getState().loadRepos().catch(() => undefined);
    setBusy(false);
    if (done) onClose();
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(state.rollback ? "repo.rollbackTitle" : "repo.updateTitle", { name: state.skill.name })}
      description={t(state.rollback ? "repo.rollbackDesc" : "repo.updateDesc")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button variant="primary" disabled={!preview || busy || preview.changes.length === 0} onClick={apply}>
            {t(state.rollback ? "repo.rollback" : "repo.update")}
          </Button>
        </>
      }
    >
      {state.error && <Callout tone="danger">{state.error}</Callout>}
      {!preview && !state.error && (
        <div className="inline-status">
          <Spinner /> {t("state.loading")}
        </div>
      )}
      {preview?.localModified && <Callout>{t("repo.localModified")}</Callout>}
      {preview && preview.changes.length === 0 && <div className="field-hint">{t("repo.noChanges")}</div>}
      {preview && preview.changes.length > 0 && (
        <ul className="changes">
          {preview.changes.map((change) => (
            <li key={change.path}>
              <Badge tone={change.kind === "added" ? "ok" : change.kind === "removed" ? "danger" : "accent"}>{t(`repo.change.${change.kind}`)}</Badge>
              <span className="mono">{change.path}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function SkillBlock({ repo, skill }: { repo: RepositoryView; skill: RepositorySkillView }) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const workspaces = useStore((state) => state.workspaces);
  const run = useStore((state) => state.run);
  const [installing, setInstalling] = useState(false);
  const [updating, setUpdating] = useState<UpdateState | null>(null);
  const [uninstalling, setUninstalling] = useState<{ installation: RepositoryInstallation; workspace?: string } | null>(null);
  const refreshRepos = () => useStore.getState().loadRepos().catch(() => undefined);

  async function openUpdate(installation: RepositoryInstallation, rollback: boolean) {
    const resolved = registeredFor(workspaces, installation.installedWorkspace);
    const base: UpdateState = { repo, skill, installation, workspace: resolved.workspace, rollback };
    setUpdating(base);
    if (!resolved.ok) return setUpdating({ ...base, error: t("repo.workspaceGone") });
    try {
      const preview = await call("repositories.preview", { id: repo.id, path: skill.path, rollback, ...(resolved.workspace ? { workspace: resolved.workspace } : {}) });
      setUpdating({ ...base, preview });
    } catch (error) {
      setUpdating({ ...base, error: describe(lang, error) });
    }
  }

  const locationName = (installation: RepositoryInstallation) => {
    if (installation.installedWorkspace === undefined) return t("install.shared");
    const row = workspaces.find((item) => item.projectRoot === installation.installedWorkspace || item.path === installation.installedWorkspace);
    return t("install.project", { name: row?.name ?? installation.installedWorkspace });
  };

  const canInstall = skill.status === "available" || skill.status === "installed" || skill.status === "update";

  return (
    <li className="repo-skill">
      <div className="repo-skill-main">
        <div className="catalog-title">
          <span>{skill.name || skill.path}</span>
          {skill.status !== "available" && <Badge tone={STATUS_TONE[skill.status]}>{t(`repo.status.${skill.status}`)}</Badge>}
        </div>
        {skill.description && <p className="catalog-summary">{skill.description}</p>}
        <div className="mono catalog-sub">{skill.path || "/"}</div>
        {skill.installations.map((installation, index) => (
          <div key={index} className="installation">
            <span>{t("repo.installedAt", { where: locationName(installation) })}</span>
            {installation.updateAvailable && <Badge tone="accent">{t("repo.status.update")}</Badge>}
            <span className="installation-actions">
              {installation.updateAvailable && (
                <Button size="sm" variant="primary" onClick={() => void openUpdate(installation, false)}>
                  {t("repo.reviewUpdate")}
                </Button>
              )}
              {installation.canRollback && (
                <Button size="sm" icon={<Undo2 size={13} />} onClick={() => void openUpdate(installation, true)}>
                  {t("repo.rollback")}
                </Button>
              )}
              {installation.canUninstall && (
                <Button size="sm" variant="ghost" onClick={() => setUninstalling({ installation, workspace: registeredFor(workspaces, installation.installedWorkspace).workspace })}>
                  {t("repo.uninstall")}
                </Button>
              )}
            </span>
          </div>
        ))}
      </div>
      {canInstall && (
        <Button size="sm" icon={<Download size={14} />} onClick={() => setInstalling(true)}>
          {t("action.install")}
        </Button>
      )}

      {installing && (
        <InstallDialog
          title={t("install.title", { name: skill.name })}
          onClose={() => setInstalling(false)}
          install={(workspace) =>
            run(() => call("repositories.install", { id: repo.id, path: skill.path, ...(workspace ? { workspace } : {}) }), (value) => t("toast.installed", { name: value.name })).then(async (value) => {
              if (value) await refreshRepos();
              return value;
            })
          }
        />
      )}
      {updating && <UpdateDialog state={updating} onClose={() => setUpdating(null)} />}
      <ConfirmDialog
        open={!!uninstalling}
        title={t("repo.uninstallTitle", { name: skill.name })}
        description={t("repo.uninstallDesc")}
        confirmLabel={t("repo.uninstall")}
        danger
        onCancel={() => setUninstalling(null)}
        onConfirm={() => {
          const target = uninstalling;
          setUninstalling(null);
          if (!target) return;
          void run(() => call("repositories.uninstall", { id: repo.id, path: skill.path, ...(target.workspace ? { workspace: target.workspace } : {}) }), t("toast.uninstalled", { name: skill.name })).then(refreshRepos);
        }}
      />
    </li>
  );
}

function RepoBlock({ repo }: { repo: RepositoryView }) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const run = useStore((state) => state.run);
  const [open, setOpen] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const refreshRepos = () => useStore.getState().loadRepos().catch(() => undefined);

  async function refresh() {
    setRefreshing(true);
    await run(() => call("repositories.refresh", { id: repo.id }), t("toast.repoRefreshed", { name: repo.name }), { refresh: false });
    await refreshRepos();
    setRefreshing(false);
  }

  return (
    <section className="repo">
      <header className="repo-head">
        <button className="group-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <GitBranch size={15} />
          <span className="repo-name">
            {repo.owner}/{repo.name}
          </span>
        </button>
        <div className="repo-meta num">
          {repo.ref && <Badge>{repo.ref}</Badge>}
          {repo.commit && <span className="mono">{repo.commit.slice(0, 7)}</span>}
          {repo.refreshedAt && <span>{t("repo.refreshedAt", { time: formatDate(lang, repo.refreshedAt) })}</span>}
        </div>
        <IconButton label={t("repo.refresh")} icon={refreshing ? <Spinner /> : <RefreshCw size={15} />} onClick={() => void refresh()} disabled={refreshing} />
        <Menu trigger={<IconButton label={t("action.more")} icon={<MoreHorizontal size={15} />} />} items={[{ label: t("repo.remove"), danger: true, onSelect: () => setRemoving(true) }]} />
      </header>
      {repo.error && (
        <div style={{ padding: "0 12px 8px" }}>
          <Callout tone="danger">{explain(lang, repo.error)}</Callout>
        </div>
      )}
      {open && (
        <ul className="repo-skills">
          {repo.skills.length === 0 && !repo.error && <li className="group-note">{repo.refreshedAt ? t("repo.noSkills") : t("repo.notRefreshed")}</li>}
          {repo.skills.map((skill) => (
            <SkillBlock key={`${skill.path}:${skill.name}`} repo={repo} skill={skill} />
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing}
        title={t("repo.removeTitle", { name: `${repo.owner}/${repo.name}` })}
        description={t("repo.removeDesc")}
        confirmLabel={t("repo.remove")}
        danger
        onCancel={() => setRemoving(false)}
        onConfirm={() => {
          setRemoving(false);
          void run(() => call("repositories.remove", { id: repo.id }), t("toast.repoRemoved")).then(refreshRepos);
        }}
      />
    </section>
  );
}

function AddRepoDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const run = useStore((state) => state.run);
  const [url, setUrl] = useState("");
  const [ref, setRef] = useState("");
  const [subdirectory, setSubdirectory] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    const added = await run(
      async () => {
        const repo = await call("repositories.add", { url: url.trim(), ...(ref.trim() ? { ref: ref.trim() } : {}), ...(subdirectory.trim() ? { subdirectory: subdirectory.trim() } : {}) });
        await call("repositories.refresh", { id: repo.id });
        return repo;
      },
      (repo) => t("toast.repoAdded", { name: `${repo.owner}/${repo.name}` }),
      { refresh: false },
    );
    await useStore.getState().loadRepos().catch(() => undefined);
    setBusy(false);
    if (added) onClose();
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("repo.addTitle")}
      description={t("repo.addDesc")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button variant="primary" disabled={!url.trim() || busy} onClick={submit}>
            {busy ? t("state.adding") : t("repo.add")}
          </Button>
        </>
      }
    >
      <Field label={t("repo.url")} htmlFor="repo-url" hint={t("repo.urlHint")}>
        <input id="repo-url" className="input mono" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="owner/name" autoFocus />
      </Field>
      <Field label={t("repo.ref")} htmlFor="repo-ref" hint={t("repo.refHint")}>
        <input id="repo-ref" className="input mono" value={ref} onChange={(event) => setRef(event.target.value)} placeholder="main" />
      </Field>
      <Field label={t("repo.subdirectory")} htmlFor="repo-sub" hint={t("repo.subdirectoryHint")}>
        <input id="repo-sub" className="input mono" value={subdirectory} onChange={(event) => setSubdirectory(event.target.value)} placeholder="skills" />
      </Field>
    </Modal>
  );
}

export function ReposTab() {
  const t = useT();
  const repos = useStore((state) => state.repos);
  const [adding, setAdding] = useState(false);
  const warnings = repos?.catalogWarnings ?? [];

  return (
    <div className="discover-body">
      <div className="discover-bar">
        <p className="field-hint" style={{ margin: 0 }}>
          {t("repo.intro")}
        </p>
        <Button variant="primary" icon={<Plus size={15} />} onClick={() => setAdding(true)}>
          {t("repo.add")}
        </Button>
      </div>
      {warnings.map((item) => (
        <Callout key={item.id}>{item.error}</Callout>
      ))}
      {!repos && (
        <div className="inline-status">
          <Spinner /> {t("state.loading")}
        </div>
      )}
      {repos && repos.repositories.length === 0 && (
        <EmptyState title={t("repo.empty")}>
          {t("repo.emptyHint")}
        </EmptyState>
      )}
      {repos?.repositories.map((repo) => <RepoBlock key={repo.id} repo={repo} />)}
      {adding && <AddRepoDialog onClose={() => setAdding(false)} />}
    </div>
  );
}
