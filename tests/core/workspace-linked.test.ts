import { mkdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createCore } from "../../src/core";
import type { WorkspaceRow } from "../../src/shared/types";
import { createSandbox, writeSkill, type Sandbox } from "../helpers/sandbox";

let sb: Sandbox;
beforeEach(async () => {
  sb = await createSandbox();
});
afterEach(async () => {
  await sb.cleanup();
});

test("工作区折叠行单独统计软链接指向别处的技能，界面隐藏链接时据此扣除", async () => {
  const project = join(sb.root, "work", "app");
  await mkdir(join(project, ".git"), { recursive: true });
  await writeSkill(join(project, ".agents", "skills"), "real-skill");
  await writeSkill(join(project, ".claude", "skills"), "claude-only");
  // .claude 里还有一条指向 .agents 里同一个技能的链接
  await symlink(join(project, ".agents", "skills", "real-skill"), join(project, ".claude", "skills", "real-skill"), process.platform === "win32" ? "junction" : undefined);

  const core = createCore({ homeDir: sb.home, dataDir: sb.data, appsDir: join(sb.root, "Applications") });
  await core.handlers["workspaces.add"]({ path: project });
  const { items } = (await core.handlers["workspaces.list"]()) as { items: WorkspaceRow[] };

  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ available: true, skillCount: 3, linkedCount: 1 });
});

test("登记之后目录被删掉的工作区：标为不可用，技能数与链接数都是 0", async () => {
  const core = createCore({ homeDir: sb.home, dataDir: sb.data, appsDir: join(sb.root, "Applications") });
  const ghost = join(sb.root, "work", "ghost");
  await mkdir(ghost, { recursive: true });
  await core.handlers["workspaces.add"]({ path: ghost });
  await rm(ghost, { recursive: true, force: true });
  const { items } = (await core.handlers["workspaces.list"]()) as { items: WorkspaceRow[] };
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ available: false, skillCount: 0, linkedCount: 0 });
});

test("工作区登记拒绝系统目录、根目录、用户主目录和管理器数据目录", async () => {
  const core = createCore({ homeDir: sb.home, dataDir: sb.data, appsDir: join(sb.root, "Applications") });
  await mkdir(sb.data, { recursive: true });
  const targets = process.platform === "win32" ? [sb.home, sb.data] : ["/", sb.home, sb.data, "/usr"];
  for (const dir of targets) {
    const res = (await core.handlers["workspaces.add"]({ path: dir })) as { ok?: boolean; code?: string };
    expect(res.ok).toBe(false);
    expect(res.code).toBe("error.workspace.protected");
  }
});
