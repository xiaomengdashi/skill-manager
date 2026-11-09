import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { snapshot } from "../../src/core/snapshot";
import { syncMirrors } from "../../src/core/sources/mirrors";
import { createSandbox, writeSkill, type Sandbox } from "../helpers/sandbox";

let sb: Sandbox;
beforeEach(async () => {
  sb = await createSandbox();
});
afterEach(async () => {
  await sb.cleanup();
});

test("Codex 的内置与插件技能被镜像成只读来源；config.toml 里停用的插件不出现", async () => {
  const codex = sb.env.ASM_CODEX_HOME;
  await writeSkill(join(codex, "skills", ".system"), "system-skill");
  // 已启用的本地市场插件 → 内置
  await writeSkill(join(codex, "plugins", "cache", "market", "alpha", "1.0.0", "skills"), "alpha-skill");
  // 被停用的插件 → 不出现
  await writeSkill(join(codex, "plugins", "cache", "market", "beta", "1.0.0", "skills"), "beta-skill");
  // 账号下的远程插件 → 插件目录
  await writeSkill(join(codex, "plugins", "cache", "openai-curated-remote", "gamma", "2.0.0", "skills"), "gamma-skill");
  await writeSkill(join(codex, "memories", "skills"), "memory-skill");
  await writeFile(join(codex, "config.toml"), ['[plugins."alpha@market"]', "enabled = true", "", '[plugins."beta@market"]', "enabled = false", ""].join("\n"));

  const view = await snapshot();
  const builtin = view.roots.find((root) => root.key === "mirror:codex-builtin")!;
  const plugins = view.roots.find((root) => root.key === "mirror:codex-plugins")!;
  expect(builtin).toMatchObject({ builtin: true, kind: "mirror", mutable: false, exists: true });
  expect(builtin.skills.map((skill) => skill.name).sort()).toEqual(["alpha-skill", "system-skill"]);
  expect(plugins.builtin).toBeUndefined();
  expect(plugins.skills.map((skill) => skill.name).sort()).toEqual(["gamma-skill", "memory-skill"]);
  expect(builtin.skills.every((skill) => skill.linked)).toBe(true);
});

test("MiniMax Code：内置目录直接读取，插件技能向下两层收集后镜像", async () => {
  const minimax = join(sb.home, ".minimax");
  await writeSkill(join(minimax, ".builtin-skills"), "mm-builtin");
  await writeSkill(join(minimax, "skills"), "mm-user");
  await writeSkill(join(minimax, "v2", "plugin-cache", "hash123", "skills"), "mm-plugin");
  const view = await snapshot();
  expect(view.roots.find((root) => root.key === "minimax-builtin")?.skills.map((skill) => skill.name)).toEqual(["mm-builtin"]);
  expect(view.roots.find((root) => root.key === "mirror:minimax-plugins")?.skills.map((skill) => skill.name).sort()).toEqual(["mm-plugin", "mm-user"]);
});

test("没装对应 Agent 时镜像不出现，也不会报错；重复同步保持幂等", async () => {
  await expect(syncMirrors()).resolves.toBeUndefined();
  const view = await snapshot();
  for (const key of ["mirror:codex-builtin", "mirror:zcode-plugins", "mirror:minimax-plugins"]) {
    expect(view.roots.find((root) => root.key === key)?.exists).toBe(false);
  }
  await writeSkill(join(sb.env.ASM_CODEX_HOME, "skills", ".system"), "again");
  await Promise.all([syncMirrors(), syncMirrors()]);
  await syncMirrors();
  expect(await readdir(join(sb.data, "mirrors", "codex-builtin"))).toEqual(["again"]);
});

test("ZCode 已安装插件按它自己的开关决定是否镜像", async () => {
  const cli = join(sb.home, ".zcode", "cli");
  await mkdir(join(cli, "plugins"), { recursive: true });
  const on = join(sb.root, "plugins", "on");
  const off = join(sb.root, "plugins", "off");
  await writeSkill(join(on, "skills"), "zc-on");
  await writeSkill(join(off, "skills"), "zc-off");
  await writeFile(join(cli, "config.json"), JSON.stringify({ plugins: { enabledPlugins: { "off@x": false } } }));
  await writeFile(join(cli, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: [{ id: "on@x", installPath: on }, { id: "off@x", installPath: off }] }));
  await writeSkill(join(sb.home, ".zcode", "skills"), "zc-user");
  const view = await snapshot();
  expect(view.roots.find((root) => root.key === "mirror:zcode-plugins")?.skills.map((skill) => skill.name).sort()).toEqual(["zc-on", "zc-user"]);
});
