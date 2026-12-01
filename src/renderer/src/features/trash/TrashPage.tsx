import { RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import type { TrashItem } from "../../../../shared/types";
import { call } from "../../api";
import { AgentTile } from "../../components/AgentTile";
import { Badge, Button, ConfirmDialog, EmptyState, Tip } from "../../components/ui";
import { formatDate } from "../../i18n";
import { useStore, useT } from "../../store";
import { rootLabel } from "../library/model";

const NONE: TrashItem[] = [];

export function TrashPage() {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const items = useStore((state) => state.snapshot?.trash ?? NONE);
  const workspaces = useStore((state) => state.workspaces);
  const run = useStore((state) => state.run);
  const [purging, setPurging] = useState<TrashItem | "all" | null>(null);

  /** 项目里删掉的技能要带上登记过的工作区路径才能恢复。 */
  function workspaceOf(item: TrashItem) {
    const projectRoot = item.root?.projectRoot;
    if (!projectRoot) return { needed: false as const };
    const row = workspaces.find((candidate) => candidate.projectRoot === projectRoot || candidate.path === projectRoot);
    return row ? { needed: true as const, workspace: row.registeredPaths[0] ?? row.path } : { needed: true as const, workspace: undefined };
  }

  const restore = (item: TrashItem) => {
    const target = workspaceOf(item);
    void run(() => call("trash.restore", { id: item.id, ...(target.workspace ? { workspace: target.workspace } : {}) }), t("toast.restored", { name: item.name }));
  };

  async function purge() {
    const target = purging;
    setPurging(null);
    if (!target) return;
    const list = target === "all" ? items : [target];
    await run(async () => {
      for (const item of list) await call("trash.purge", { id: item.id });
    }, t("toast.purged", { count: list.length }));
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="page-title">
          <h1>{t("nav.trash")}</h1>
          {items.length > 0 && <span className="count num">{t("count.skills", { count: items.length })}</span>}
        </div>
        <div className="page-actions">
          <Button variant="danger" icon={<Trash2 size={15} />} disabled={items.length === 0} onClick={() => setPurging("all")}>
            {t("trash.empty")}
          </Button>
        </div>
      </header>
      <div className="scroll-page">
        <div className="settings-page-body">
          {items.length === 0 ? (
            <EmptyState title={t("trash.emptyTitle")}>{t("trash.emptyHint")}</EmptyState>
          ) : (
            <ul className="trash-list">
              {items.map((item) => {
                const target = workspaceOf(item);
                const blocked = target.needed && !target.workspace;
                return (
                  <li key={item.id} className="trash-row">
                    {item.root ? <AgentTile rootKey={item.root.key} label={rootLabel(lang, item.root)} /> : <span className="tile">?</span>}
                    <div className="trash-main">
                      <div className="trash-name">{item.name}</div>
                      <div className="trash-meta">
                        {item.root && <Badge>{item.root.projectName ? `${item.root.projectName}` : rootLabel(lang, item.root)}</Badge>}
                        <span>{t("trash.deletedAt", { time: formatDate(lang, item.deletedAt) })}</span>
                      </div>
                    </div>
                    <Tip label={blocked ? t("trash.workspaceGone") : t("trash.restoreHint")}>
                      <span>
                        <Button size="sm" icon={<RotateCcw size={14} />} disabled={blocked} onClick={() => restore(item)}>
                          {t("action.restore")}
                        </Button>
                      </span>
                    </Tip>
                    <Button size="sm" variant="ghost" className="btn-danger" onClick={() => setPurging(item)}>
                      {t("trash.purge")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={purging !== null}
        title={purging === "all" ? t("trash.emptyConfirmTitle", { count: items.length }) : t("trash.purgeConfirmTitle", { name: purging?.name })}
        description={t("trash.purgeDesc")}
        confirmLabel={purging === "all" ? t("trash.empty") : t("trash.purge")}
        danger
        onCancel={() => setPurging(null)}
        onConfirm={() => void purge()}
      />
    </div>
  );
}
