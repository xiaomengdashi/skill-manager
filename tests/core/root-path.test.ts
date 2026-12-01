// @ts-nocheck —— 由旧版插件的 test/root-path.test.mjs 机械转换而来，作为行为规格保留。
import { test } from "vitest";
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createSandbox } from "../helpers/sandbox";
import { userRoots } from "../../src/core/sources/agents";
import { setRootPath, addCustomSources, scanCustomSourceCandidates, reloadRootPathOverrides, rootPathConfigPath } from "../../src/core/sources/config";
import { OVERRIDABLE_PRESET_ROOT_KEYS } from "../../src/core/sources/keys";
import { snapshot as state } from "../../src/core/snapshot";
import { scanEntries } from "../../src/core/skills/scan";
import { managerHomePath } from "../../src/core/paths";


// 已删除或改名、需手工处理的旧导出: apply
test("root-path.test", async () => {


  let passed = 0;
  let failed = 0;
  function ok(cond, msg) {
    if (cond) passed++;
    else {
      failed++;
      console.error("✗ " + msg);
    }
  }
  function eq(actual, expected, msg) {
    ok(
      actual === expected,
      msg +
        " (got " +
        JSON.stringify(actual) +
        ", want " +
        JSON.stringify(expected) +
        ")",
    );
  }

  async function makeSkill(root, name) {
    const dir = join(root, name);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "SKILL.md"),
      `---\nname: ${name}\ndescription: ${name} skill.\n---\nbody`,
      "utf8",
    );
    return dir;
  }
  async function writeConfig(value) {
    await mkdir(managerHomePath(), { recursive: true });
    await writeFile(rootPathConfigPath(), typeof value === "string" ? value : JSON.stringify(value), "utf8");
    return reloadRootPathOverrides();
  }
  async function clearConfig() {
    await rm(rootPathConfigPath(), { force: true });
    return reloadRootPathOverrides();
  }

  const tmp = await mkdtemp(join(await realpath(tmpdir()), "dssm-root-path-"));
    const __sbx = await createSandbox(tmp);
    const env = __sbx.env;
  try {
    const testHome = join(tmp, "home");






    await mkdir(join(env.ASM_CODEX_HOME, "skills"), { recursive: true });
    await clearConfig();

    const codexDefault = join(env.ASM_CODEX_HOME, "skills");
    const claudeDefault = join(env.ASM_CLAUDE_HOME, "skills");
    const customCodex = join(tmp, "custom-codex");
    await makeSkill(customCodex, "only-skill");

    // ── 默认状态 ──
    const initial = userRoots().find((root) => root.key === "codex");
    eq(initial.path, codexDefault, "没有配置时使用环境变量推导的默认目录");
    eq(initial.defaultPath, undefined, "未覆盖时不带 defaultPath");
    eq(userRoots().find((root) => root.key === "claude").path, claudeDefault, "其它来源保持默认");

    // ── 保存覆盖 ──
    const saved = await setRootPath("codex", customCodex);
    eq(saved.ok, true, "外部来源可以改写目录");
    const codex = userRoots().find((root) => root.key === "codex");
    eq(codex.path, customCodex, "userRoots 立即使用新目录");
    eq(codex.defaultPath, codexDefault, "覆盖后保留默认目录供恢复");
    eq(userRoots().find((root) => root.key === "claude").path, claudeDefault, "改一个来源不影响其它来源");

    const stored = JSON.parse(await readFile(rootPathConfigPath(), "utf8"));
    eq(stored.version, 1, "roots.json 带版本号");
    eq(stored.paths.codex, customCodex, "roots.json 保存最终 skills 目录");

    const scanned = await scanEntries(userRoots().find((root) => root.key === "codex"));
    eq(scanned.exists, true, "扫描跟随自定义目录");
    eq(scanned.entries.length, 1, "自定义目录里的技能被发现");
    eq(scanned.entries[0].name, "only-skill", "发现的是新目录里的技能");

    const snapshot = await state();
    const view = snapshot.roots.find((root) => root.key === "codex");
    eq(view.path, customCodex, "state 返回自定义目录");
    eq(view.overridden, true, "state 标记该来源已自定义");
    eq(view.defaultPath, codexDefault, "state 回带默认目录");
    eq(view.skills.length, 1, "state 按新目录列出技能");
    eq(snapshot.roots.find((root) => root.key === "claude").overridden, undefined, "未覆盖的来源没有标记");

    // ── 优先级：roots.json > 环境变量 ──

    eq(userRoots().find((root) => root.key === "codex").path, customCodex, "roots.json 优先于 ASM_CODEX_HOME");

    // ── 恢复默认 ──
    const reset = await setRootPath("codex", null);
    eq(reset.ok, true, "path=null 恢复默认");
    eq(userRoots().find((root) => root.key === "codex").path, codexDefault, "恢复后回到默认目录");
    eq(userRoots().find((root) => root.key === "codex").defaultPath, undefined, "恢复后不再带 defaultPath");
    eq((await state()).roots.find((root) => root.key === "codex").overridden, undefined, "恢复后 state 不再标记");
    eq(JSON.parse(await readFile(rootPathConfigPath(), "utf8")).paths.codex, undefined, "恢复默认清除持久化条目");

    // 空字符串等价于恢复默认；与默认值相同的保存也归一成“未覆盖”。
    await setRootPath("codex", customCodex);
    await setRootPath("codex", "");
    eq(userRoots().find((root) => root.key === "codex").defaultPath, undefined, "空字符串也恢复默认");
    await setRootPath("codex", customCodex);
    await setRootPath("codex", codexDefault);
    eq(userRoots().find((root) => root.key === "codex").defaultPath, undefined, "保存默认值等于恢复默认");

    // ── 保存校验 ──
    async function rejects(key, value, code, message) {
      const result = await setRootPath(key, value);
      if (result.ok === false) {
        eq(result.code, code, message + "（错误码）");
        ok(typeof result.error === "string" && result.error.length > 0, message + "（中文错误原文）");
      } else {
        ok(false, message + " 应当被拒绝");
      }
    }

    // ── 持久化失败时内存配置不应被修改 ──
    const { promises: nodeFs } = await import("node:fs");
    const origRename = nodeFs.rename;
    try {
      nodeFs.rename = async (from, to) => {
        if (String(to).endsWith("roots.json")) {
          const err = new Error("EACCES: permission denied, rename");
          err.code = "EACCES";
          throw err;
        }
        return origRename(from, to);
      };
      let threw = false;
      try {
        await setRootPath("codex", customCodex);
      } catch (e) {
        threw = true;
        eq(e.code, "EACCES", "写入抛出 EACCES");
      }
      ok(threw, "持久化异常向外抛出");
      eq(userRoots().find((r) => r.key === "codex").path, codexDefault, "持久化失败后内存路径保持默认，不被提前污染");
      eq(userRoots().find((r) => r.key === "codex").defaultPath, undefined, "持久化失败后不带 defaultPath");
    } finally {
      nodeFs.rename = origRename;
    }
    const plainFile = join(tmp, "plain.txt");
    await writeFile(plainFile, "not a directory", "utf8");
    await mkdir(managerHomePath(), { recursive: true });
    await mkdir(join(env.ASM_AGENTS_HOME, "skills"), { recursive: true });

    await rejects("codex", "relative/path", "error.rootPath.absolute", "相对路径被拒绝");
    await rejects("codex", join(tmp, "missing-dir"), "error.rootPath.notFound", "不存在的目录被拒绝");
    await rejects("codex", plainFile, "error.rootPath.notDirectory", "文件路径被拒绝");
    await rejects("codex", join(tmp, "x".repeat(1100)), "error.rootPath.tooLong", "超长路径被拒绝");
    await rejects("codex", join(env.ASM_AGENTS_HOME, "skills"), "error.rootPath.overlap", "与 Shared Agent 技能目录重叠被拒绝");
    await rejects("codex", managerHomePath(), "error.rootPath.reserved", "与状态目录重叠被拒绝");
    await rejects("codex", 42, "error.rootPath.invalid", "非文本路径被拒绝");
    await rejects("agents", customCodex, "error.rootPath.unsupported", "Shared Agent 目录不开放修改");
    await rejects("agents", customCodex, "error.rootPath.unsupported", "公共 Agent 目录不开放修改");
    await rejects("project-agents:0000000000000000", customCodex, "error.rootPath.unsupported", "项目来源不开放修改");
    await rejects("nope", customCodex, "error.rootPath.unsupported", "未知来源被拒绝");
    for (const locked of [
      "minimax-builtin",
      "cursor",
      "trae",
      "trae-cn",
      "windsurf",
      "windsurf-user",
      "clawdbot",
      "qoder",
      "qoder-cn",
      "lingma",
      "antigravity",
      "gemini",
      "copilot",
      "ccswitch",
      "zcode-builtin",
      "codex-builtin",
      "cursor-builtin",
    ]) {
      await rejects(locked, customCodex, "error.rootPath.unsupported", `固定/内置/兼容来源 ${locked} 禁止修改目录`);
    }

    // 系统目录、根目录、用户主目录均拒绝作为覆盖目录或自定义来源
    const protectedDirs = process.platform === "win32" ? [__sbx.home] : ["/", __sbx.home, "/usr"];
    for (const badDir of protectedDirs) {
      await rejects("codex", badDir, "error.rootPath.system", `受保护目录 ${badDir} 不能作为覆盖目录`);
      const badCustom = await addCustomSources({ label: "Bad", path: badDir });
      eq(badCustom.ok, false, `受保护目录 ${badDir} 不能登记为自定义来源`);
      eq(badCustom.code, "error.rootPath.system", `受保护目录 ${badDir} 自定义来源给出 system 错误码`);
      const badScan = await scanCustomSourceCandidates(badDir);
      eq(badScan.ok, false, `受保护目录 ${badDir} 拒绝扫描候选`);
      eq(badScan.code, "error.rootPath.system", `受保护目录 ${badDir} 扫描给出 system 错误码`);
    }

    // snapshot 中的 pathEditable 严格与 6 个可配 HOME 的 CLI 白名单一致
    const snapEditable = (await state()).roots.filter((r) => r.pathEditable).map((r) => r.key).sort();
    eq(
      JSON.stringify(snapEditable),
      JSON.stringify([...OVERRIDABLE_PRESET_ROOT_KEYS].sort()),
      "snapshot 仅对 6 个可配 HOME 的 CLI 预设来源标记 pathEditable",
    );
    ok((await stat(customCodex)).isDirectory(), "校验失败不会改动任何目录");

    // ── 损坏 / 混合配置 ──
    let config = await writeConfig("{ not json");
    eq(Object.keys(config.paths).length, 0, "损坏的 JSON 回退到默认目录");
    eq(config.warnings.length, 1, "损坏的 JSON 给出一条告警");
    eq(config.warnings[0].code, "warning.rootPath.corrupt", "损坏文件使用 corrupt 告警码");
    ok((await state()).warnings.some((warning) => warning.code === "warning.rootPath.corrupt"), "state 暴露损坏告警");
    eq(userRoots().find((root) => root.key === "codex").path, codexDefault, "损坏配置不影响默认目录");

    config = await writeConfig({
      version: 1,
      paths: { codex: customCodex, claude: "relative", gemini: 5, nope: customCodex },
    });
    eq(config.paths.codex, customCodex, "合法条目照常生效");
    eq(config.paths.claude, undefined, "相对路径条目被忽略");
    eq(config.paths.gemini, undefined, "非文本条目被忽略");
    eq(config.paths.nope, undefined, "未登记来源被忽略");
    eq(config.warnings.filter((warning) => warning.code === "warning.rootPath.invalid").length, 3, "非法与未知条目都给出 invalid 告警");
    eq(userRoots().find((root) => root.key === "claude").path, claudeDefault, "被忽略的条目保持默认");

    // ── 自定义目录消失：来源仍保留，并给出 warning ──
    const gone = join(tmp, "gone");
    await writeConfig({ version: 1, paths: { codex: gone } });
    const missingSnapshot = await state();
    const missingView = missingSnapshot.roots.find((root) => root.key === "codex");
    eq(missingView.exists, false, "目录不存在时来源仍然返回");
    eq(missingView.overridden, true, "目录不存在时仍标记为自定义，界面上才能改回去");
    ok(
      missingSnapshot.warnings.some((warning) => warning.code === "warning.rootPath.missing"),
      "目录不存在时 state 给出 warning.rootPath.missing",
    );
    await clearConfig();
    eq(userRoots().find((root) => root.key === "codex").path, codexDefault, "清理配置后回到默认");

  } finally {
    await rm(tmp, { recursive: true, force: true });
  }

  if (failed > 0) {
    console.error(`${passed} passed, ${failed} failed`);
    throw new Error(`${passed} passed, ${failed} failed`);
  }
  console.log(`自定义技能目录: ${passed} passed, 0 failed`);

}, 180_000);
