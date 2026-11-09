// @ts-nocheck —— 由旧版插件的 test/categories.test.mjs 机械转换而来，作为行为规格保留。
import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createSandbox } from "../helpers/sandbox";
import { createCategory, renameCategory, deleteCategory, assignSkillCategory, moveSkillInCategory } from "../../src/core/categories";
import { readManagerState } from "../../src/core/store";
import { snapshot as state } from "../../src/core/snapshot";
import { projectRoots } from "../../src/core/workspaces";
import { deleteSkill, restoreTrash, permanentlyDeleteTrash } from "../../src/core/trash";


// 已删除或改名、需手工处理的旧导出: setCategoryEnabled
test("categories.test", async () => {


  const temporary = await mkdtemp(join(await realpath(tmpdir()), "dssm-cat-"));
    const __sbx = await createSandbox(temporary);
    const env = __sbx.env;




  const skillText = (name) => `---\nname: ${name}\ndescription: 测试技能\n---\n正文\n`;
  const writeSkill = async (root, name, text = skillText(name)) => {
    const dir = join(root, name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "SKILL.md"), text);
    return join(dir, "SKILL.md");
  };

  const agentsHome = join(env.ASM_AGENTS_HOME, "skills");
  const codex = join(env.ASM_CODEX_HOME, "skills");
  const kept = await writeSkill(agentsHome, "kept-skill");
  await writeSkill(agentsHome, "broken-skill", "没有 frontmatter\n");
  await writeSkill(codex, "codex-skill");
  const before = await readFile(kept, "utf8");

  const created = await createCategory("agents", "工作");
  assert.equal(created.ok, undefined);
  assert.equal(created.root, "agents");
  assert.equal(created.category.name, "工作");
  const assigned = await assignSkillCategory("agents", "kept-skill", created.category.id);
  assert.equal(assigned.ok, undefined);
  assert.equal(await readFile(kept, "utf8"), before, "归类不改技能文件");

  const view = await state();
  const agentsRoot = view.roots.find((root) => root.key === "agents");
  const codexRoot = view.roots.find((root) => root.key === "codex");
  assert.deepEqual(agentsRoot.categories.map((item) => item.name), ["工作"]);
  assert.equal(agentsRoot.skills.find((item) => item.name === "kept-skill").categoryId, created.category.id);
  assert.equal(codexRoot.categories.length, 0, "分类不跨来源");
  assert.equal(codexRoot.skills.find((item) => item.name === "codex-skill").categoryId, null);

  const duplicate = await createCategory("agents", "工作");
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.code, "error.category.duplicate");


  const broken = await assignSkillCategory("agents", "broken-skill", created.category.id);
  assert.equal(broken.ok, undefined);

  await writeSkill(agentsHome, "loose-skill");

  const renamed = await renameCategory("agents", created.category.id, "科研");
  assert.equal(renamed.category.name, "科研");
  const removed = await deleteCategory("agents", created.category.id);
  assert.equal(removed.ok, undefined);
  const afterDelete = (await state()).roots.find((root) => root.key === "agents");
  assert.equal(afterDelete.categories.length, 0);
  assert.equal(afterDelete.skills.find((item) => item.name === "kept-skill").categoryId, null);
  assert.equal(await readFile(kept, "utf8"), before, "删除分类不搬文件");

  const stored = await readManagerState();
  assert.equal(stored.writable, true, "分类写入后状态文件仍可写");

  const ghost = await createCategory("agents", "幽灵");
  const missing = await assignSkillCategory("agents", "no-such-skill", ghost.category.id);
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "error.skill.notFound", "归类不存在的技能必须失败");
  assert.equal((await readManagerState()).state.categoryMembers.agents?.["no-such-skill"], undefined, "失败的归类不能落盘");

  const fakeKey = "project-agents:0123456789abcdef";
  for (const result of [
    await createCategory(fakeKey, "假项目分类"),
    await renameCategory(fakeKey, "deadbeefdeadbeef", "改名"),
    await deleteCategory(fakeKey, "deadbeefdeadbeef"),
    await assignSkillCategory(fakeKey, "alpha", ""),
  ]) {
    assert.equal(result.ok, false);
    assert.equal(result.code, "error.category.root", "未登记的项目来源不能写入分类");
  }
  assert.equal((await readManagerState()).state.categories[fakeKey], undefined, "伪造项目键不能留下分类");

  const project = join(temporary, "workspace");
  await mkdir(join(project, ".git"), { recursive: true });
  await writeSkill(join(project, ".agents", "skills"), "alpha");
  const projectRoot = (await projectRoots([project])).find((item) => item.kind === "project-agents");
  assert.ok(projectRoot, "测试工作区应解析出项目 Shared Agent 来源");
  const unbound = await createCategory(projectRoot.key, "无作用域");
  assert.equal(unbound.code, "error.category.root", "没有工作区作用域时不能写项目分类");
  const projectCategory = await createCategory(projectRoot.key, "项目分类", undefined, { projectCwds: [project] });
  assert.equal(projectCategory.ok, undefined);
  const projectAssigned = await assignSkillCategory(projectRoot.key, "alpha", projectCategory.category.id, undefined, { projectCwds: [project] });
  assert.equal(projectAssigned.categoryId, projectCategory.category.id);

  await writeSkill(agentsHome, "purge-skill");
  const purgeCategory = await createCategory("agents", "待清");
  await assignSkillCategory("agents", "purge-skill", purgeCategory.category.id);
  const trashed = await deleteSkill(agentsHome, "purge-skill");
  assert.equal((await readManagerState()).state.categoryMembers.agents["purge-skill"], purgeCategory.category.id, "进回收站时保留分类");
  await restoreTrash(trashed.id);
  assert.equal((await state()).roots.find((root) => root.key === "agents").skills.find((item) => item.name === "purge-skill").categoryId, purgeCategory.category.id, "恢复后仍在原分类");
  const trashedAgain = await deleteSkill(agentsHome, "purge-skill");
  await permanentlyDeleteTrash(trashedAgain.id);
  assert.equal((await readManagerState()).state.categoryMembers.agents?.["purge-skill"], undefined, "永久删除清掉分类成员");
  await writeSkill(agentsHome, "purge-skill");
  assert.equal((await state()).roots.find((root) => root.key === "agents").skills.find((item) => item.name === "purge-skill").categoryId, null, "同名新建不继承已删除技能的分类");

  for (const name of ["order-alpha", "order-beta", "order-gamma"]) await writeSkill(agentsHome, name);
  const orderCategory = await createCategory("agents", "排序");
  for (const name of ["order-alpha", "order-beta", "order-gamma"]) await assignSkillCategory("agents", name, orderCategory.category.id);
  const reordered = await moveSkillInCategory("agents", "order-gamma", orderCategory.category.id, "order-alpha", "before");
  assert.deepEqual(reordered.order, ["order-gamma", "order-alpha", "order-beta"], "支持在同分类内移动到指定技能之前");
  assert.deepEqual((await readManagerState()).state.categoryOrder.agents[orderCategory.category.id], reordered.order, "排序顺序写入状态文件");
  const movedToLoose = await moveSkillInCategory("agents", "order-alpha", "", "loose-skill", "after");
  assert.deepEqual(movedToLoose.order, ["broken-skill", "kept-skill", "loose-skill", "order-alpha", "purge-skill"], "技能跨分类后接入目标分类现有顺序");
  assert.equal((await state()).roots.find((root) => root.key === "agents").skills.find((item) => item.name === "order-alpha").categoryId, null, "排序落点同时更新分类归属");

  // 边界测试：空分类名、纯空白、前后空格 trim 以及重名冲突
  const emptyName = await createCategory("agents", "   ");
  assert.equal(emptyName.code, "error.category.name", "纯空白分类名应被拒绝");
  const trimmedCategory = await createCategory("agents", "  去空格分类  ");
  assert.equal(trimmedCategory.category.name, "去空格分类", "分类名应自动 trim 掉首尾空格");
  const duplicateName = await createCategory("agents", "去空格分类");
  assert.equal(duplicateName.code, "error.category.duplicate", "同来源下已存在的同名分类应报错拒绝");
  const selfRename = await renameCategory("agents", trimmedCategory.category.id, "去空格分类");
  assert.equal(selfRename.category.name, "去空格分类", "重命名为自身名称保持幂等");

  await rm(temporary, { recursive: true, force: true });
  console.log("categories ok");

}, 180_000);
