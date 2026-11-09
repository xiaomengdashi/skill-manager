// @ts-nocheck —— 由旧版插件的 test/project-root-skills.test.mjs 机械转换而来，作为行为规格保留。
import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSandbox } from "../helpers/sandbox";

import * as core from "../helpers/core-namespace";

test("project-root-skills.test", async () => {


  const temp = await mkdtemp(join(process.env.TMPDIR || tmpdir(), "dssm-root-skills-"));
    const __sbx = await createSandbox(temp);
    const env = __sbx.env;


  for (const key of [
    "Shared Agent", "AGENTS", "CODEX", "CLAUDE", "GEMINI", "OPENCODE", "CURSOR",
    "COPILOT", "WINDSURF", "WINDSURF_USER", "TRAE", "TRAE_CN", "OPENCLAW",
    "CLAWDBOT", "ROO", "CODEBUDDY", "WORKBUDDY", "QODER", "QODER_CN", "LINGMA",
  ]) process.env[`ASM_${key === "Shared Agent" ? "" : key + "_"}HOME`] = join(temp, key);

  async function createSkill(root, name) {
    const directory = join(root, name);
    await mkdir(directory, { recursive: true });
    const path = join(directory, "SKILL.md");
    const content = `---\nname: ${name}\ndescription: 扫描边界回归\n---\n${name} 正文`;
    await writeFile(path, content, "utf8");
    return { path, content, realEntryPath: await realpath(directory), realDocPath: await realpath(path) };
  }

  try {
    const project = join(temp, "project");
    await mkdir(join(project, ".git"), { recursive: true });
    const asset = await createSkill(join(project, "skills"), "release-resource");
    const projectRoot = (await core.projectRoots([project])).find(root => root.kind === "project-agents");

    assert.deepEqual((await core.projectRoots([project])).map(root => root.kind), ["project-agents"], "项目根 skills 不注册为项目来源，即使历史策略曾显式开启");
    const view = await core.state({ projectCwds: [project] });
    assert.equal(view.roots.some(root => root.kind === "project-openclaw" || root.localeKey === "projectSkills"), false, "管理页不展示根 skills 来源");
    assert.equal(view.roots.flatMap(root => root.skills).some(skill => skill.name === "release-resource"), false, "管理页不展示仓库发布资源");
    assert.equal((await core.readManagerState()).writable, true, "合法历史策略不会导致整个配置失败关闭");
    assert.equal(await readFile(asset.path, "utf8"), asset.content, "移除扫描不删除或修改技能资源文件");

    // 无 Git 的普通工作区也不能误扫根 skills。
    const plain = join(temp, "plain");
    await createSkill(join(plain, "skills"), "plain-resource");
    assert.deepEqual((await core.projectRoots([plain])).map(root => root.kind), ["project-agents"]);

    // 保留明确的项目目录与用户级 OpenClaw 来源。
    await createSkill(join(project, ".agents", "skills"), "project-native");
    await createSkill(join(project, ".github", "skills"), "project-agent");
    const openclaw = core.userRoots().find(root => root.key === "openclaw");
    await createSkill(openclaw.path, "global-openclaw");
    const supported = await core.state({ projectCwds: [project] });
    for (const name of ["project-native", "project-agent", "global-openclaw"])
      assert.ok(supported.roots.flatMap(root => root.skills).some(skill => skill.name === name), `保留有效来源 ${name}`);
    console.log("项目根 skills 排除、历史候选拒绝、资源保留与有效来源回归通过");
  } finally {
    await rm(temp, { recursive: true, force: true });
  }

}, 180_000);
