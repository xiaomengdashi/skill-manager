import { useState, type ReactNode } from "react";
import { Button, Modal } from "../../components/ui";
import { shortPath } from "../../paths";
import { useStore, useT } from "../../store";

/** 选择安装位置：公共 Agent，或某个已登记工作区的 .agents/skills。 */
export function InstallDialog({
  title,
  description,
  onClose,
  install,
}: {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  /** 返回 undefined 表示失败（错误已由 store 弹出），弹窗保持打开。 */
  install: (workspace?: string) => Promise<unknown>;
}) {
  const t = useT();
  const workspaces = useStore((state) => state.workspaces);
  const destinations = useStore((state) => state.snapshot?.writeDestinations);
  const home = useStore((state) => state.info?.homeDir);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);

  const options = [
    { value: "", label: t("install.shared"), path: destinations?.find((item) => item.key === "agents")?.path ?? "~/.agents/skills" },
    ...workspaces.filter((row) => row.available).map((row) => ({ value: row.registeredPaths[0] ?? row.path, label: t("install.project", { name: row.name }), path: `${row.path}/.agents/skills` })),
  ];

  async function submit() {
    setBusy(true);
    const done = await install(target || undefined);
    setBusy(false);
    if (done !== undefined) onClose();
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button variant="primary" disabled={busy} onClick={submit}>
            {t("action.install")}
          </Button>
        </>
      }
    >
      <div className="field-label">{t("install.where")}</div>
      <div className="choices" role="radiogroup" aria-label={t("install.where")}>
        {options.map((option) => (
          <label key={option.value || "shared"} className={["choice", target === option.value && "choice-on"].filter(Boolean).join(" ")}>
            <input type="radio" name="install-target" checked={target === option.value} onChange={() => setTarget(option.value)} />
            <span>
              <span className="choice-title">{option.label}</span>
              <span className="mono choice-path">{shortPath(option.path, home)}</span>
            </span>
          </label>
        ))}
      </div>
    </Modal>
  );
}
