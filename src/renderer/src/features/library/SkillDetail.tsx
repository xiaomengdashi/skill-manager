import { Copy, FolderOpen, Link2, Lock, MoreHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import type { SkillDetail as Detail } from "../../../../shared/ipc";
import type { RootView, SkillView } from "../../../../shared/types";
import { call } from "../../api";
import { AgentTile } from "../../components/AgentTile";
import { Markdown } from "../../components/Markdown";
import { Badge, Callout, IconButton, Menu, Segmented, Spinner } from "../../components/ui";
import { explain, hasKey } from "../../i18n";
import { shortPath } from "../../paths";
import { describe, useStore, useT } from "../../store";
import { skillMenu, type SkillActionContext } from "./actions";
import { isLinked, rootLabel } from "./model";

interface Props {
  root: RootView;
  skill: SkillView;
  workspace?: string;
  askTrash: SkillActionContext["askTrash"];
  openCategory: SkillActionContext["openCategory"];
}

/** 文件系统路径放进一个可点的小条：点击复制，旁边的按钮在文件夹里显示。 */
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

export function SkillDetail({ root, skill, workspace, askTrash, openCategory }: Props) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const version = useStore((state) => state.version);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [view, setView] = useState<"read" | "source">("read");

  useEffect(() => {
    let cancelled = false;
    setFailure(null);
    call("skills.detail", { root: root.key, name: skill.name, ...(workspace ? { workspace } : {}) })
      .then((value) => !cancelled && setDetail(value))
      .catch((error) => {
        if (cancelled) return;
        setDetail(null);
        setFailure(describe(lang, error));
      });
    return () => {
      cancelled = true;
    };
  }, [root.key, skill.name, workspace, version, lang]);

  // 切换技能时回到阅读视图，避免上一个技能的状态残留
  useEffect(() => setView("read"), [root.key, skill.name]);

  const current = detail && detail.root === root.key && detail.name === skill.name ? detail : null;
  const category = root.categories.find((item) => item.id === skill.categoryId);
  const extra = Object.entries(current?.frontmatter ?? {}).filter(([key]) => key !== "name" && key !== "description");
  const menu = skillMenu({ root, skill, workspace, askTrash, openCategory });

  return (
    <article className="detail">
      <header className="detail-head">
        <AgentTile rootKey={root.key} label={rootLabel(lang, root)} />
        <div className="detail-titles">
          <h1 className="detail-name">{skill.name}</h1>
          <div className="detail-badges">
            <Badge>{rootLabel(lang, root)}</Badge>
            {category && <Badge tone="accent">{category.name}</Badge>}
            {isLinked(root, skill) && (
              <Badge title={t("skill.linkedHint")}>
                <Link2 size={12} />
                {t("skill.linked")}
              </Badge>
            )}
            {!root.mutable && (
              <Badge title={t("skill.readonlyHint")}>
                <Lock size={12} />
                {t("skill.readonly")}
              </Badge>
            )}
            {skill.installSource && (
              <Badge title={skill.installSource.commit ?? undefined}>
                {skill.installSource.owner}/{skill.installSource.name}
              </Badge>
            )}
          </div>
        </div>
        <div className="detail-actions">
          <Menu trigger={<IconButton label={t("action.more")} icon={<MoreHorizontal size={16} />} />} items={menu} />
        </div>
      </header>

      {skill.description && <p className="detail-desc">{skill.description}</p>}

      {skill.diagnostics.map((item, index) => (
        <Callout key={index}>
          {item.code && hasKey(lang, item.code) ? explain(lang, item) : item.error}
        </Callout>
      ))}
      {!skill.loadable && skill.diagnostics.length === 0 && (
        <Callout>
          {t("skill.notLoadable")}
        </Callout>
      )}
      {failure && <Callout tone="danger">{failure}</Callout>}

      {!current && !failure && (
        <div className="inline-status" style={{ padding: "24px 0" }}>
          <Spinner /> {t("state.loading")}
        </div>
      )}

      {current && (
        <>
          <dl className="facts">
            <dt>{t("skill.path")}</dt>
            <dd>
              <PathLine path={current.path} />
            </dd>
            {extra.map(([key, value]) => (
              <div key={key} className="facts-row">
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>

          <div className="detail-tabs">
            <Segmented
              label={t("skill.view")}
              value={view}
              onChange={setView}
              options={[
                { value: "read", label: t("skill.viewRead") },
                { value: "source", label: t("skill.viewSource") },
              ]}
            />
          </div>

          {view === "read" ? (
            current.body ? (
              <Markdown source={current.body} />
            ) : (
              <p className="field-hint">{t("skill.emptyBody")}</p>
            )
          ) : (
            <pre className="source mono">{current.document}</pre>
          )}
        </>
      )}
    </article>
  );
}
