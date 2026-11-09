import { Copy, FolderOpen, FolderPlus, Tag, Trash2 } from "lucide-react";
import type { RootView, SkillView } from "../../../../shared/types";
import { call } from "../../api";
import type { MenuEntry } from "../../components/ui";
import { describe, useStore } from "../../store";
import type { CategoryDialogState } from "./dialogs";

export interface SkillActionContext {
  root: RootView;
  skill: SkillView;
  workspace?: string;
  askTrash: (root: RootView, skill: SkillView) => void;
  openCategory: (state: CategoryDialogState) => void;
}

/** 把某个技能能做的事整理成菜单：列表行的「⋯」和详情页的操作栏共用。 */
export function skillMenu({ root, skill, workspace, askTrash, openCategory }: SkillActionContext): MenuEntry[] {
  const { t, toast, run, lang } = useStore.getState();
  const scope = workspace ? { workspace } : {};
  const assign = (category: string) => () => void run(() => call("categories.assign", { root: root.key, name: skill.name, category, ...scope }));
  const canTrash = root.mutable && !skill.linked;

  const categoryItems: MenuEntry[] = root.categories.map((category) => ({
    label: category.name,
    checked: skill.categoryId === category.id,
    onSelect: assign(category.id),
  }));
  if (skill.categoryId) categoryItems.push({ label: t("category.uncategorized"), onSelect: assign("") });
  if (categoryItems.length > 0) categoryItems.push({ type: "separator" });
  categoryItems.push({
    label: t("category.new"),
    icon: <FolderPlus size={15} />,
    onSelect: () => openCategory({ mode: "create", root: root.key, assign: skill.name, ...scope }),
  });

  return [
    { label: t("skill.reveal"), icon: <FolderOpen size={15} />, onSelect: () => void call("app.reveal", { path: skill.path }).catch((error) => toast("error", describe(lang, error))) },
    {
      label: t("skill.copyPath"),
      icon: <Copy size={15} />,
      onSelect: () => void navigator.clipboard.writeText(skill.path).then(() => toast("info", t("toast.pathCopied"))),
    },
    { type: "separator" },
    { type: "sub", label: t("skill.moveToCategory"), icon: <Tag size={15} />, items: categoryItems },
    { type: "separator" },
    { label: t("skill.trash"), icon: <Trash2 size={15} />, danger: true, disabled: !canTrash, onSelect: () => askTrash(root, skill) },
  ];
}
