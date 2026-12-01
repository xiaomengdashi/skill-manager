import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { parsePiListOutput } from "../../src/core/plugins/apps/pi";
import { snapshot } from "../../src/core/snapshot";
import { syncMirrors } from "../../src/core/sources/mirrors";
import { parseJsonPayload } from "../../src/core/sources/mirrors/cli";
import { stripJsonc } from "../../src/core/sources/mirrors/shared";
import { createSandbox, writeSkill, type Sandbox } from "../helpers/sandbox";

let sb: Sandbox;
beforeEach(async () => {
  sb = await createSandbox();
});
afterEach(async () => {
  await sb.cleanup();
});

test("Codex 只把 .system 当内置技能；内置插件不以技能形式镜像进技能库", async () => {
  const codex = sb.env.ASM_CODEX_HOME;
  await writeSkill(join(codex, "skills", ".system"), "system-skill");
  await writeSkill(join(codex, "plugins", "cache", "openai-primary-runtime", "documents", "1.0.0", "skills"), "documents-skill");
  await writeFile(join(codex, "config.toml"), '[plugins."documents@openai-primary-runtime"]\nenabled = true\n');

  const view = await snapshot();
  const builtin = view.roots.find((root) => root.key === "mirror:codex-builtin")!;
  expect(builtin).toMatchObject({ builtin: true, kind: "mirror", mutable: false, exists: true });
  expect(builtin.skills.map((skill) => skill.name)).toEqual(["system-skill"]);
  expect(builtin.skills.every((skill) => skill.linked)).toBe(true);
  expect(view.roots.some((root) => root.key.endsWith("-plugins"))).toBe(false);
});

test("没装对应 Agent 时内置镜像不出现，也不会报错；重复同步保持幂等并清理旧版插件镜像目录", async () => {
  const stale = join(sb.data, "mirrors", "minimax-plugins");
  await mkdir(stale, { recursive: true });
  await expect(syncMirrors()).resolves.toBeUndefined();
  const view = await snapshot();
  expect(view.roots.find((root) => root.key === "mirror:codex-builtin")?.exists).toBe(false);
  expect(view.roots.some((root) => root.key === "mirror:minimax-plugins")).toBe(false);

  await writeSkill(join(sb.env.ASM_CODEX_HOME, "skills", ".system"), "again");
  await Promise.all([syncMirrors(), syncMirrors()]);
  await syncMirrors();
  expect(await readdir(join(sb.data, "mirrors", "codex-builtin"))).toEqual(["again"]);
  await expect(readdir(stale)).rejects.toThrow();
});

test("Grok 只镜像 bundled/skills 纯内置技能，插件不进技能库", async () => {
  const grok = join(sb.home, ".grok");
  await writeSkill(join(grok, "bundled", "skills"), "grok-bundled");
  await mkdir(join(grok, "bundled", "skills", "shared"), { recursive: true });
  await writeSkill(join(grok, "installed-plugins", "repo-hello", "skills"), "grok-hello");
  const view = await snapshot();
  expect(view.roots.find((root) => root.key === "mirror:grok-builtin")?.skills.map((skill) => skill.name)).toEqual(["grok-bundled"]);
  expect(view.roots.some((root) => root.skills.some((skill) => skill.name === "grok-hello"))).toBe(false);
});

test("Antigravity 只镜像 builtin/skills 纯内置技能并按名称去重；builtin/plugins 归插件页不进技能库", async () => {
  await writeSkill(join(sb.home, ".gemini", "antigravity-cli", "builtin", "skills"), "run-workflow");
  await writeSkill(join(sb.home, ".gemini", "antigravity", "builtin", "skills"), "run-workflow");
  await writeSkill(join(sb.home, ".gemini", "antigravity", "builtin", "skills"), "conversations");
  await writeSkill(join(sb.home, ".gemini", "antigravity", "builtin", "plugins", "swarm", "skills"), "swarm-plugin-skill");
  await writeSkill(join(sb.home, ".gemini", "config", "plugins", "mine", "skills"), "agy-mine");

  const view = await snapshot();
  const agyBuiltin = view.roots.find((root) => root.key === "mirror:antigravity-builtin");
  expect(agyBuiltin?.builtin).toBe(true);
  expect(agyBuiltin?.skills.map((skill) => skill.name).sort()).toEqual(["conversations", "run-workflow"]);
  expect(view.roots.some((root) => root.skills.some((skill) => skill.name === "swarm-plugin-skill"))).toBe(false);
  expect(view.roots.some((root) => root.skills.some((skill) => skill.name === "agy-mine"))).toBe(false);
});

test("ZCode、Trae 与 Cursor 只镜像纯内置技能目录，不拆解内置插件", async () => {
  // ZCode: 仅 bundled-skills/skills 进技能库，*-plugin 归插件页
  if (process.platform === "darwin") {
    const pkgs = join(sb.root, "Applications", "ZCode.app", "Contents", "Resources", "glm", "packages");
    await writeSkill(join(pkgs, "bundled-skills", "skills"), "dynamic-workflows");
    await mkdir(join(pkgs, "pdf-plugin", ".zcode-plugin"), { recursive: true });
    await writeFile(join(pkgs, "pdf-plugin", ".zcode-plugin", "plugin.json"), JSON.stringify({ name: "pdf" }));
    await writeSkill(join(pkgs, "pdf-plugin", "skills"), "pdf-skill-inside-plugin");
  }

  // Trae: 合并 builtin_skills 与 baseline/global/skills，跳过无 SKILL.md 的 _shared
  await writeSkill(join(sb.home, ".trae-cn", "builtin_skills"), "TRAE-code-review");
  await mkdir(join(sb.home, ".trae-cn", "builtin_skills", "_shared"), { recursive: true });
  await writeSkill(join(sb.home, ".trae-cn", "builtin", "baseline", "global", "skills"), "TRAE-doctor");
  await writeSkill(join(sb.home, ".trae", "builtin_skills"), "TRAE-code-review");

  // Cursor: ~/.cursor/skills-cursor
  await writeSkill(join(sb.home, ".cursor", "skills-cursor"), "create-rule");

  const view = await snapshot();
  if (process.platform === "darwin") {
    expect(view.roots.find((r) => r.key === "mirror:zcode-builtin")?.skills.map((s) => s.name)).toEqual(["dynamic-workflows"]);
    expect(view.roots.some((r) => r.skills.some((s) => s.name === "pdf-skill-inside-plugin"))).toBe(false);
  }
  expect(view.roots.find((r) => r.key === "mirror:trae-builtin")?.skills.map((s) => s.name).sort()).toEqual([
    "TRAE-code-review",
    "TRAE-doctor",
  ]);
  expect(view.roots.find((r) => r.key === "mirror:cursor-builtin")?.skills.map((s) => s.name)).toEqual(["create-rule"]);
});

test("JSONC、CLI 混合输出与 pi list 解析符合预期", () => {
  const jsonc = `{
    // line comment
    "name": "demo",
    /* block comment with "url": "https://a/b" */
    "skills": ["skills/a",],
  }`;
  expect(JSON.parse(stripJsonc(jsonc))).toEqual({ name: "demo", skills: ["skills/a"] });

  const noisy = "WARNING: experimental\n[{\"id\":\"a@b\"}]\n";
  expect(parseJsonPayload(noisy)).toEqual([{ id: "a@b" }]);

  const piOut = [
    "\x1B[1mUser packages:\x1B[0m",
    "  git:github.com/example/pi-ext",
    "    /tmp/pi/git/github.com/example/pi-ext",
    "  ./local-pkg (filtered)",
    "    /tmp/local-pkg",
    "Project packages:",
    "  npm:ignored-project-pkg",
  ].join("\n");
  expect(parsePiListOutput(piOut)).toEqual([
    { source: "git:github.com/example/pi-ext", dir: "/tmp/pi/git/github.com/example/pi-ext" },
    { source: "./local-pkg", dir: "/tmp/local-pkg" },
  ]);
});
