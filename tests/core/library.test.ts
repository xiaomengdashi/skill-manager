import { mkdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createSkill } from "../../src/core/library/create";
import { importArchiveFile } from "../../src/core/library/entries";
import { importSkill } from "../../src/core/library/import";
import { skillDetail } from "../../src/core/skills/detail";
import { entryPath, scanEntries } from "../../src/core/skills/scan";
import { snapshot } from "../../src/core/snapshot";
import { userRoots } from "../../src/core/sources/agents";
import { deleteSkill, listTrash, permanentlyDeleteTrash, restoreTrash } from "../../src/core/trash";
import { createSandbox, skillText, writeSkill, type Sandbox } from "../helpers/sandbox";

let sb: Sandbox;
beforeEach(async () => {
  sb = await createSandbox();
});
afterEach(async () => {
  await sb.cleanup();
});

const agents = () => userRoots().find((root) => root.key === "agents")!;
const agentsDir = () => join(sb.env.ASM_AGENTS_HOME, "skills");
const exists = (path: string) => stat(path).then(() => true, () => false);

describe("扫描", () => {
  test("bundle 与 flat 都能识别，缺 frontmatter 的技能给出诊断", async () => {
    await writeSkill(agentsDir(), "good-skill");
    await writeSkill(agentsDir(), "bad-skill", "没有 frontmatter\n");
    await writeFile(join(agentsDir(), "flat-skill.md"), skillText("flat-skill"));
    const scan = await scanEntries(agents());
    const byName = Object.fromEntries(scan.entries.map((entry) => [entry.name, entry]));
    expect(Object.keys(byName).sort()).toEqual(["bad-skill", "flat-skill", "good-skill"]);
    expect(byName["good-skill"].loadable).toBe(true);
    expect(byName["flat-skill"].kind).toBe("flat");
    expect(byName["bad-skill"].loadable).toBe(false);
    expect(byName["bad-skill"].diagnostics.map((item) => item.code)).toContain("diagnostic.frontmatter.missing");
  });

  test("声明名称无法规整成 kebab-case（如纯中文）时给出诊断并标记不可加载", async () => {
    await writeSkill(agentsDir(), "weird", skillText("文案排版"));
    const entry = (await scanEntries(agents())).entries.find((item) => item.name === "weird")!;
    expect(entry.diagnostics.map((item) => item.code)).toContain("diagnostic.name.invalid");
    expect(entry.loadable).toBe(false);
  });

  test("同一个技能被多个 Agent 目录链接时，每个来源各列一行并标记 linked", async () => {
    const real = join(sb.root, "elsewhere");
    await writeSkill(real, "shared-one");
    for (const home of [sb.env.ASM_CODEX_HOME, sb.env.ASM_CLAUDE_HOME]) {
      await mkdir(join(home, "skills"), { recursive: true });
      await symlink(join(real, "shared-one"), join(home, "skills", "shared-one"), process.platform === "win32" ? "junction" : undefined);
    }
    const view = await snapshot();
    for (const key of ["codex", "claude"]) {
      const skill = view.roots.find((root) => root.key === key)!.skills.find((item) => item.name === "shared-one");
      expect(skill, `${key} 来源应列出链接的技能`).toBeTruthy();
      expect(skill!.linked).toBe(true);
    }
  });

  test("路径安全：拒绝穿越、隐藏名和带分隔符的名称", () => {
    const root = agentsDir();
    expect(entryPath(root, "ok-name")).toBe(join(root, "ok-name"));
    for (const bad of ["..", ".hidden", "a/b", "a\\b", "", "con", "trailing."]) expect(entryPath(root, bad), bad).toBeNull();
  });
});

describe("详情", () => {
  test("返回正文与 frontmatter，公共 Agent 可写、其它来源只读", async () => {
    await writeSkill(agentsDir(), "detail-skill", `---\nname: detail-skill\ndescription: 详情测试\n---\n# 标题\n正文\n`);
    await writeSkill(join(sb.env.ASM_CODEX_HOME, "skills"), "codex-skill");
    const own = await skillDetail("agents", "detail-skill");
    expect(own).toMatchObject({ name: "detail-skill", description: "详情测试", sourceReadOnly: false, loadable: true });
    expect((own as { body: string }).body).toContain("# 标题");
    expect((own as { frontmatter: Record<string, string> }).frontmatter.name).toBe("detail-skill");
    expect(await skillDetail("codex", "codex-skill")).toMatchObject({ sourceReadOnly: true });
    expect(await skillDetail("agents", "missing")).toMatchObject({ ok: false, code: "error.skill.notFound" });
  });
});

describe("创建", () => {
  test("名称被规整成 kebab-case，并写出带 frontmatter 的 SKILL.md", async () => {
    const result = await createSkill({ name: "My New Skill", description: "做一件事", body: "步骤一" });
    expect(result).toMatchObject({ name: "my-new-skill" });
    const text = await readFile(join(agentsDir(), "my-new-skill", "SKILL.md"), "utf8");
    expect(text).toContain("description:");
    expect(text).toContain("步骤一");
  });

  test("同名、缺简介、缺正文都返回编码错误且不写盘", async () => {
    await createSkill({ name: "dup-skill", description: "d", body: "b" });
    expect(await createSkill({ name: "dup-skill", description: "d", body: "b" })).toMatchObject({ ok: false, code: "error.create.conflict" });
    expect(await createSkill({ name: "no-desc", description: "", body: "b" })).toMatchObject({ code: "error.create.descriptionRequired" });
    expect(await createSkill({ name: "no-body", description: "d", body: "" })).toMatchObject({ code: "error.create.bodyRequired" });
    expect(await exists(join(agentsDir(), "no-desc"))).toBe(false);
  });
});

describe("导入", () => {
  test("导入技能文件夹，同名默认跳过、overwrite 才覆盖", async () => {
    const source = join(sb.root, "incoming", "imported-folder");
    await writeSkill(join(sb.root, "incoming"), "imported-folder");
    const first = await importSkill(source);
    expect(first.imported?.map((item) => item.name)).toEqual(["imported-folder"]);
    expect(await exists(join(agentsDir(), "imported-folder", "SKILL.md"))).toBe(true);

    const second = await importSkill(source);
    expect(second.imported ?? []).toHaveLength(0);
    expect(second.skipped?.map((item) => item.name)).toEqual(["imported-folder"]);

    await writeFile(join(source, "SKILL.md"), skillText("imported-folder", "新版本"));
    const third = await importSkill(source, undefined, { conflict: "overwrite" });
    expect(third.imported?.[0]).toMatchObject({ name: "imported-folder", overwritten: true });
    expect(await readFile(join(agentsDir(), "imported-folder", "SKILL.md"), "utf8")).toContain("新版本");
  });

  test("导入 zip 压缩包；dryRun 只预检不写盘", async () => {
    const archive = join(sb.root, "pack.zip");
    await mkdir(sb.root, { recursive: true });
    await writeFile(archive, zipSync({ "zipped-skill/SKILL.md": strToU8(skillText("zipped-skill")), "zipped-skill/notes.txt": strToU8("附件") }));
    const dry = await importArchiveFile(archive, undefined, { dryRun: true });
    expect(dry.pending?.map((item) => item.name)).toEqual(["zipped-skill"]);
    expect(await exists(join(agentsDir(), "zipped-skill"))).toBe(false);

    const real = await importArchiveFile(archive);
    expect(real.imported?.map((item) => item.name)).toEqual(["zipped-skill"]);
    expect(await readFile(join(agentsDir(), "zipped-skill", "notes.txt"), "utf8")).toBe("附件");
  });
});

describe("回收站", () => {
  test("移入回收站、恢复、永久删除的完整往返", async () => {
    await writeSkill(agentsDir(), "doomed-skill");
    const trashed = await deleteSkill(agents(), "doomed-skill");
    expect(trashed).not.toMatchObject({ ok: false });
    expect(await exists(join(agentsDir(), "doomed-skill"))).toBe(false);

    const [item] = await listTrash();
    expect(item).toMatchObject({ name: "doomed-skill", root: { key: "agents" } });

    expect(await restoreTrash(item.id)).not.toMatchObject({ ok: false });
    expect(await exists(join(agentsDir(), "doomed-skill", "SKILL.md"))).toBe(true);
    expect(await listTrash()).toHaveLength(0);

    await deleteSkill(agents(), "doomed-skill");
    const [again] = await listTrash();
    expect(await permanentlyDeleteTrash(again.id)).not.toMatchObject({ ok: false });
    expect(await listTrash()).toHaveLength(0);
    expect(await exists(join(agentsDir(), "doomed-skill"))).toBe(false);
  });

  test("公共 Agent 里指向外部目录的链接不允许被回收", async () => {
    const outside = join(sb.root, "outside");
    await writeSkill(outside, "external-skill");
    await mkdir(agentsDir(), { recursive: true });
    await symlink(join(outside, "external-skill"), join(agentsDir(), "alias"), process.platform === "win32" ? "junction" : undefined);
    expect(await deleteSkill(agents(), "alias")).toMatchObject({ ok: false, code: "error.root.unsafe" });
    expect(await exists(join(outside, "external-skill", "SKILL.md"))).toBe(true);
  });

  test("只读来源不能删除技能", async () => {
    await writeSkill(join(sb.env.ASM_CODEX_HOME, "skills"), "codex-only");
    const codex = userRoots().find((root) => root.key === "codex")!;
    expect(await deleteSkill(codex, "codex-only")).toMatchObject({ ok: false, code: "error.root.readonly" });
  });
});
