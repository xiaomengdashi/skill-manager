// @ts-nocheck —— 由旧版插件的 test/workspace-list.test.mjs 机械转换而来，作为行为规格保留。
import { test } from "vitest";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, realpath, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createSandbox } from "../helpers/sandbox";
import { createCore } from "../../src/core";

import * as core from "../helpers/core-namespace";

// 已删除或改名、需手工处理的旧导出: apply
test("workspace-list.test", async () => {


  // git 项目根按 realpath 返回，沙箱同步解析 macOS /var 链接，避免 registeredPaths 前缀对不上。
  const temporary = await mkdtemp(join(await realpath(tmpdir()), "dssm-ws-list-"));
    const __sbx = await createSandbox(temporary);
    const env = __sbx.env;



  const write = async (dir, name, description = "项目技能") => {
    await mkdir(join(dir, name), { recursive: true });
    await writeFile(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\n正文\n`);
  };
  const gitProject = join(temporary, "work", "git-project");
  const nested = join(gitProject, "packages", "web");
  const plain = join(temporary, "work", "plain");
  const ghost = join(temporary, "work", "ghost");
  for (const dir of [join(gitProject, ".git"), nested, plain]) await mkdir(dir, { recursive: true });
  await write(join(gitProject, ".agents", "skills"), "git-skill");
  await write(join(gitProject, ".claude", "skills"), "claude-skill");
  await write(join(plain, ".agents", "skills"), "plain-skill");
  await write(join(env.ASM_AGENTS_HOME, "skills"), "global-skill");
  await write(join(plain, ".agents", "skills"), "global-skill", "项目同名");

  // 只登记了子目录的项目：折叠行展示项目根，但请求必须用登记过的子目录路径。
  const subOnlyRoot = join(temporary, "work", "sub-only");
  const subOnlyDir = join(subOnlyRoot, "apps", "api");
  await mkdir(join(subOnlyRoot, ".git"), { recursive: true });
  await mkdir(subOnlyDir, { recursive: true });
  await write(join(subOnlyRoot, ".agents", "skills"), "sub-skill");

  let registered = [
    { id: "a", title: "git-project", path: gitProject },
    { id: "b", title: "web", path: nested },
    { id: "c", title: "plain", path: plain },
    { id: "d", title: "ghost", path: ghost },
    { id: "e", title: "api", path: subOnlyDir },
  ];
  const core2 = createCore({ homeDir: __sbx.home, dataDir: __sbx.data });
  const setRegistered = async (list) => {
    await mkdir(__sbx.data, { recursive: true });
    await writeFile(join(__sbx.data, "state.json"), JSON.stringify({ version: 1, workspaces: (list || []).map((item) => item.path) }));
  };
  await setRegistered(registered);
  const respond = (result) => {
    const failed = !!result && result.ok === false;
    return { status: failed ? 400 : 200, json: async () => (failed ? result : { ok: true, data: result }), clone() { return this; }, text: async () => JSON.stringify(result) };
  };
  const call = async (channel, body) => {
    try { return respond(await core2.handlers[channel](body)); }
    catch (error) { return respond({ ok: false, code: error.code, params: error.params, error: error.message }); }
  };
  const routes = { "/workspace-skills": "workspaces.skills", "/detail": "skills.detail", "/delete": "skills.trash", "/trash-restore": "trash.restore" };
  const get = async (path) => {
    if (path === "/workspaces") return core2.handlers["workspaces.list"]();
    if (path === "/state") return core2.handlers["snapshot.get"]();
    throw new Error("未知 GET " + path);
  };
  const post = (path, body) => call(routes[path], body);

  try {
    // 1. 工作区列表：每个登记项一行，只含名称、路径、技能数量，不带技能正文。
    const list = await get("/workspaces");
    assert.equal(list.items.length, 4, "子目录与仓库根合并成一个项目，失效路径单独成行");
    const gitRow = list.items.find((item) => item.projectRoot === resolve(gitProject));
    assert.deepEqual(gitRow.registeredPaths.map((p) => resolve(p)).sort(), [resolve(gitProject), resolve(nested)].sort());
    assert.equal(gitRow.name, "git-project");
    assert.equal(gitRow.skillCount, 2, ".agents 与 .claude 两个来源共两个技能");
    assert.equal(gitRow.available, true);
    assert.equal("skills" in gitRow, false, "折叠行不带技能内容");
    const plainRow = list.items.find((item) => item.projectRoot === resolve(plain));
    assert.equal(plainRow.skillCount, 2);
    const ghostRow = list.items.find((item) => item.available === false);
    assert.equal(resolve(ghostRow.path), resolve(ghost), "目录不存在时标不可用并保留路径");
    assert.equal(ghostRow.errorCode, "ENOENT", "不可用工作区保留具体错误码");
    assert.equal(ghostRow.skillCount, 0);

    const subRow = list.items.find((item) => item.projectRoot === resolve(subOnlyRoot));
    assert.equal(resolve(subRow.path), resolve(subOnlyRoot), "展示的是项目根");
    assert.deepEqual(subRow.registeredPaths.map((p) => resolve(p)), [resolve(subOnlyDir)], "同时给出真正登记过的路径");
    let subResponse = await post("/workspace-skills", { workspace: subRow.registeredPaths[0] });
    assert.equal(subResponse.status, 200, "用登记路径展开可以读到项目技能");
    assert.deepEqual((await subResponse.json()).data.roots.find((r) => r.kind === "project-agents").skills.map((s) => s.name), ["sub-skill"]);
    subResponse = await post("/workspace-skills", { workspace: subRow.path });
    assert.equal(subResponse.status, 400, "未登记的项目根不能直接当作入口");

    // 2. 没有登记服务时返回空列表，不抛错、不回退到当前会话。
    registered = null; await setRegistered(registered);
    const none = await get("/workspaces");
    assert.deepEqual(none.items, []);
    registered = [{ id: "a", title: "git-project", path: gitProject }, { id: "b", title: "web", path: nested }, { id: "c", title: "plain", path: plain }, { id: "d", title: "ghost", path: ghost }, { id: "e", title: "api", path: subOnlyDir }]; await setRegistered(registered);

    // 3. 展开：只扫描所选项目，返回该项目的来源与技能，并按该项目算覆盖关系。
    let response = await post("/workspace-skills", { workspace: plain });
    assert.equal(response.status, 200);
    const detail = (await response.json()).data;
    assert.equal(detail.project.root, resolve(plain));
    const projectAgentsRoot = detail.roots.find((root) => root.kind === "project-agents");
    assert.deepEqual(projectAgentsRoot.skills.map((s) => s.name).sort(), ["global-skill", "plain-skill"]);
    assert.equal(detail.roots.every((root) => root.projectRoot === resolve(plain)), true, "不混入其他项目的来源");
    assert.equal(JSON.stringify(detail).includes("git-skill"), false);

    // 4. 展开请求同样只认登记路径。
    for (const workspace of [join(temporary, "work", "unregistered"), "relative", 42, undefined]) {
      response = await post("/workspace-skills", { workspace });
      assert.equal(response.status, 400, `拒绝 ${String(workspace)}`);
      assert.equal((await response.json()).code, "error.workspace.unregistered");
    }
    response = await post("/workspace-skills", { workspace: ghost });
    assert.equal(response.status, 400);
    const ghostErr = await response.json();
    assert.equal(ghostErr.code, "error.workspace.unavailable");
    assert.equal(ghostErr.params?.code, "ENOENT", "工作区不可用错误保留具体错误码");

    const root = detail.roots.find((item) => item.kind === "project-agents");
    // 7. 展开后的详情、回收站、来源开关都以所选工作区为准，不依赖当前会话。
    response = await post("/detail", { workspace: plain, root: root.key, name: "plain-skill" });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).data.name, "plain-skill");
    response = await post("/detail", { workspace: join(temporary, "work", "unregistered"), root: root.key, name: "plain-skill" });
    assert.equal(response.status, 400);
    response = await post("/delete", { workspace: plain, root: root.key, name: "plain-skill" });
    assert.equal(response.status, 200, await response.clone().text());
    const afterDelete = (await (await post("/workspace-skills", { workspace: plain })).json()).data;
    assert.equal(afterDelete.roots.find((item) => item.kind === "project-agents").skills.some((s) => s.name === "plain-skill"), false, "已移入回收站");
    // 回收站：被删技能能凭其原项目路径恢复，不要求该项目是当前会话。
    const trashed = (await get("/state")).trash.find((item) => item.name === "plain-skill");
    assert.ok(trashed, "项目技能进入回收站");
    assert.equal(trashed.root.projectRoot, resolve(plain), "条目记着原项目根");
    const savedRegistered = registered;
    registered = []; await setRegistered(registered);
    response = await post("/trash-restore", { id: trashed.id });
    assert.equal(response.status, 400, "原项目撤销登记后，省略 workspace 也无法恢复");
    registered = savedRegistered; await setRegistered(registered);
    response = await post("/trash-restore", { id: trashed.id, workspace: join(temporary, "work", "unregistered") });
    assert.equal(response.status, 400, "未登记工作区不能用来恢复");
    response = await post("/trash-restore", { id: trashed.id, workspace: gitProject });
    assert.equal(response.status, 400, "其他项目的作用域不能恢复这个条目");
    response = await post("/trash-restore", { id: trashed.id, workspace: plain });
    assert.equal(response.status, 200, await response.clone().text());
    const restored = (await (await post("/workspace-skills", { workspace: plain })).json()).data;
    assert.equal(restored.roots.find((item) => item.kind === "project-agents").skills.some((s) => s.name === "plain-skill"), true, "已恢复回原项目");
    response = await post("/delete", { workspace: plain, root: root.key, name: "plain-skill" });
    assert.equal(response.status, 200);

    response = await post("/delete", { workspace: join(temporary, "work", "unregistered"), root: root.key, name: "global-skill" });
    assert.equal(response.status, 400, "未登记工作区不能删除");

    console.log("工作区列表：折叠行轻量、按项目展开、合并子目录、失效路径、登记校验与项目内启停均通过");
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }

}, 180_000);
