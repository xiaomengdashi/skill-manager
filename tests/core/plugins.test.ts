import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { listInstalledPlugins, listPluginCatalog, listPluginMarketplaces, setPluginEnabled } from "../../src/core/plugins";
import { hasDifferentCommitSha, hasNewerVersion } from "../../src/core/plugins/shared";
import { createSandbox, type Sandbox } from "../helpers/sandbox";

let sb: Sandbox;
beforeEach(async () => {
  sb = await createSandbox();
});
afterEach(async () => {
  await sb.cleanup();
});

// 用无扩展名的 node 脚本伪装 CLI，Windows 无法直接执行，只在类 Unix 系统上验证。
test.skipIf(process.platform === "win32")("MiniMax 插件管理返回与 cc-switch 一致的已安装与可用列表", async () => {
  const binDir = join(sb.home, ".minimax-code", "bin");
  await mkdir(binDir, { recursive: true });
  const list = {
    installed: [
      {
        pluginId: "browser-use@official",
        name: "browser-use",
        displayName: "浏览器控制",
        marketplaceName: "official",
        version: "1.0.22",
        description: "Browser control",
        installed: true,
        enabled: true,
      },
      {
        pluginId: "minimax-bot@official",
        name: "minimax-bot",
        displayName: "MiniMax Bot",
        marketplaceName: "official",
        version: "0.7.37",
        installed: true,
        enabled: false,
      },
    ],
    available: [
      { pluginId: "browser-use@official", name: "browser-use", installed: true },
      { pluginId: "pdf@official", name: "pdf", displayName: "PDF", marketplaceName: "official", installed: false },
    ],
  };
  await writeFile(join(binDir, "mcode"), `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(JSON.stringify(list))});\n`);
  await chmod(join(binDir, "mcode"), 0o755);

  const installed = await listInstalledPlugins("mcode");
  expect(installed.map((p) => ({ id: p.id, displayName: p.displayName, enabled: p.enabled }))).toEqual([
    { id: "browser-use@official", displayName: "浏览器控制", enabled: true },
    { id: "minimax-bot@official", displayName: "MiniMax Bot", enabled: false },
  ]);

  const catalog = await listPluginCatalog("mcode");
  expect(catalog.map((p) => p.id)).toEqual(["pdf@official"]);
});

test("Codex 区分内置与已安装插件，且开关直接原位更新 ~/.codex/config.toml", async () => {
  const codexDir = join(sb.home, ".codex");
  await mkdir(codexDir, { recursive: true });
  await writeFile(
    join(codexDir, "config.toml"),
    '[plugins."hello@ccs"]\nenabled = false\n\n[plugins."browser@openai-bundled"]\nenabled = true\n\n[plugins."pdf@openai-primary-runtime"]\nenabled = true\n',
  );

  const res = await setPluginEnabled("codex", "hello@ccs", true);
  expect(res.changed).toBe(true);
  const updated = await readFile(join(codexDir, "config.toml"), "utf8");
  expect(updated).toContain("enabled = true");

  // 模拟 codex CLI 失败时走 config.toml 回退，验证 builtin 与 removable 区分
  const binDir = join(sb.home, ".local", "bin");
  await mkdir(binDir, { recursive: true });
  await writeFile(join(binDir, "codex"), "#!/usr/bin/env node\nprocess.exit(1);\n");
  await chmod(join(binDir, "codex"), 0o755);
  const installed = await listInstalledPlugins("codex");
  expect(installed.map((p) => ({ id: p.id, builtin: p.builtin, removable: p.removable }))).toEqual([
    { id: "hello@ccs", builtin: false, removable: true },
    { id: "browser@openai-bundled", builtin: true, removable: false },
    { id: "pdf@openai-primary-runtime", builtin: true, removable: false },
  ]);
});

// 用无扩展名的 node 脚本伪装 CLI，Windows 无法直接执行，只在类 Unix 系统上验证。
test.skipIf(process.platform === "win32")("Antigravity 插件管理读取 JSONC 清单、补充磁盘内置插件（如 swarm）并区分 builtin", async () => {
  const binDir = join(sb.home, ".local", "bin");
  await mkdir(binDir, { recursive: true });
  const userDir = join(sb.home, ".gemini", "config", "plugins", "my-plugin");
  const builtinDir = join(sb.home, ".gemini", "antigravity", "builtin", "plugins", "core-plugin");
  const swarmDir = join(sb.home, ".gemini", "antigravity-cli", "builtin", "plugins", "swarm");
  await mkdir(userDir, { recursive: true });
  await mkdir(builtinDir, { recursive: true });
  await mkdir(swarmDir, { recursive: true });
  await writeFile(join(userDir, "plugin.json"), '{\n  // comment\n  "displayName": "My Plugin",\n  "description": "Desc",\n}');
  await writeFile(join(swarmDir, "plugin.json"), JSON.stringify({ name: "swarm", displayName: "Swarm", description: "Agent swarms" }));

  const agyOut = [
    { name: "my-plugin", enabled: true, version: "1.0.0", source: "antigravity-plugins-official", path: userDir },
    { name: "core-plugin", enabled: true, version: "0.1.0", source: "antigravity", path: builtinDir },
  ];
  await writeFile(join(binDir, "agy"), `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(JSON.stringify(agyOut))});\n`);
  await chmod(join(binDir, "agy"), 0o755);

  const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ plugins: [{ name: "my-plugin", version: "1.0.0" }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  try {
    const installed = await listInstalledPlugins("agy");
    expect(installed).toHaveLength(3);
    expect(installed[0]).toMatchObject({ id: "my-plugin", displayName: "My Plugin", description: "Desc", builtin: false, removable: true, updateAvailable: false });
    expect(installed[1]).toMatchObject({ id: "core-plugin", builtin: true, removable: false, updateAvailable: false });
    expect(installed[2]).toMatchObject({ id: "swarm", displayName: "Swarm", description: "Agent swarms", builtin: true, removable: false, enabled: true });
  } finally {
    fetchSpy.mockRestore();
  }
});

test("ZCode 插件管理读取 installed_plugins.json、bundled-marketplace.json（含中文化、过滤内部与 suppressed）并支持启停", async () => {
  const cliDir = join(sb.home, ".zcode", "cli");
  const installDir = join(cliDir, "plugins", "cache", "official", "typst", "0.2.0");
  const officialMkt = join(cliDir, "plugins", "marketplaces", "zcode-plugins-official");
  await mkdir(join(installDir, ".claude-plugin"), { recursive: true });
  await mkdir(officialMkt, { recursive: true });
  await writeFile(join(installDir, ".claude-plugin", "plugin.json"), JSON.stringify({
    name: "typst",
    displayName: "Typst Workbench",
    description: "Typst editing",
  }));
  await writeFile(join(officialMkt, "marketplace.json"), JSON.stringify({
    plugins: [{
      name: "typst",
      displayName: "Typst Workbench",
      displayName_i18n: { "zh-CN": "Typst 工作台" },
      description_i18n: { "zh-CN": "实时预览 Typst 文档" },
    }],
  }));
  await writeFile(join(officialMkt, "bundled-marketplace.json"), JSON.stringify({
    manifest: {
      name: "zcode-plugins-official",
      plugins: [
        { name: "pdf", version: "0.2.11", displayName: "PDF", displayName_i18n: { "zh-CN": "PDF" }, description_i18n: { "zh-CN": "创建、编辑与审阅PDF（PDF）。" } },
        { name: "node-repl-host", version: "0.7.1", description: "Not user-facing" },
        { name: "zcode-guide", version: "0.1.0", displayName_i18n: { "zh-CN": "ZCode 使用指南" } },
      ],
    },
  }));
  await writeFile(join(cliDir, "plugins", "installed_plugins.json"), JSON.stringify({
    version: 1,
    plugins: [{ id: "typst@zcode-plugins-official", name: "typst", marketplace: "zcode-plugins-official", version: "0.2.0", installPath: installDir, scope: "user" }],
  }));
  await writeFile(join(cliDir, "plugins", "known_marketplaces.json"), JSON.stringify({
    version: 1,
    marketplaces: [{ id: "zcode-plugins-official", name: "zcode-plugins-official", source: { source: "url", url: "https://example.com/marketplace.json" } }],
  }));
  await writeFile(join(cliDir, "config.json"), JSON.stringify({
    plugins: {
      enabledPlugins: { "typst@zcode-plugins-official": true },
      suppressedBuiltins: ["zcode-guide@zcode-plugins-official"],
    },
  }));

  const installed = await listInstalledPlugins("zcode");
  expect(installed.map((p) => ({ id: p.id, displayName: p.displayName, builtin: p.builtin, enabled: p.enabled }))).toEqual([
    { id: "typst@zcode-plugins-official", displayName: "Typst 工作台", builtin: false, enabled: true },
    { id: "pdf@zcode-plugins-official", displayName: "PDF", builtin: true, enabled: true },
  ]);

  const toggle = await setPluginEnabled("zcode", "typst@zcode-plugins-official", false);
  expect(toggle.changed).toBe(true);
  const after = await listInstalledPlugins("zcode");
  expect(after.find((p) => p.id === "typst@zcode-plugins-official")?.enabled).toBe(false);
});

test("Trae 与 Qoder 插件管理支持中文化清单、隐藏项过滤、内置区分与启停开关", async () => {
  const traeCn = join(sb.home, ".trae-cn");
  const traePluginDir = join(traeCn, "plugins", "hyperframes");
  await mkdir(join(traePluginDir, ".trae-plugin"), { recursive: true });
  await writeFile(join(traePluginDir, ".trae-plugin", "plugin.json"), JSON.stringify({
    name: "hyperframes",
    interface: { displayName: "HyperFrames by HeyGen", category: "Creativity", logo: "./assets/icon.svg" },
    i18n: { display_name: { "zh-cn": "视频渲染" }, description: { "zh-cn": "用 HTML 渲染视频。" } },
  }));
  await mkdir(join(traePluginDir, "assets"), { recursive: true });
  await writeFile(join(traePluginDir, "assets", "icon.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"></svg>');
  await writeFile(join(traeCn, "installed-plugins.json"), JSON.stringify({
    code: 0,
    data: {
      marketplaces: [{
        marketplace: { name: "trae-remote-official" },
        plugins: [{
          plugin_id: "trae-remote-official:hyperframes",
          registry: "trae-remote-official",
          origin_plugin_name: "hyperframes",
          description: "Video tool",
          version: "0.1.2",
          source: { type: "trae", path: traePluginDir },
        }],
      }],
    },
  }));
  await writeFile(join(traeCn, "plugin-config.json"), JSON.stringify({
    plugins: { "trae-remote-official:hyperframes": { user_enabled: true } },
  }));

  const traeList = await listInstalledPlugins("trae");
  expect(traeList).toHaveLength(1);
  expect(traeList[0]).toMatchObject({
    id: "trae-remote-official:hyperframes",
    displayName: "视频渲染",
    description: "用 HTML 渲染视频。",
    category: "Creativity",
    enabled: true,
  });
  expect(traeList[0].icon?.startsWith("data:image/svg+xml;base64,")).toBe(true);
  await setPluginEnabled("trae", "trae-remote-official:hyperframes", false);
  expect((await listInstalledPlugins("trae"))[0].enabled).toBe(false);

  const qoder = join(sb.home, ".qoder");
  const qInstall = join(qoder, "plugins", "cache", "qoder-bundler", "harness");
  const qHidden = join(qoder, "plugins", "cache", "qoder-bundler", "create-plugin");
  const qInternal = join(qoder, "plugins", "cache", "qoderapp-bundler", "qoder-memory");
  const qMarket = join(qoder, "plugins", "cache", "qoder-marketplace", "excel");
  await mkdir(join(qInstall, ".qoder-plugin"), { recursive: true });
  await mkdir(qHidden, { recursive: true });
  await mkdir(qInternal, { recursive: true });
  await mkdir(join(qMarket, ".qoder-plugin"), { recursive: true });
  await writeFile(join(qInstall, ".qoder-plugin", "plugin.json"), JSON.stringify({
    name: "harness",
    displayName: "Better Harness",
    description: "English desc",
    descriptionZh: "中文简介",
  }));
  await writeFile(join(qHidden, "plugin.json"), JSON.stringify({ name: "create-plugin", visibility: "hidden" }));
  await writeFile(join(qInternal, "plugin.json"), JSON.stringify({ name: "qoder-memory", displayName: "Qoder Memory" }));
  await writeFile(join(qMarket, ".qoder-plugin", "plugin.json"), JSON.stringify({ name: "excel" }));
  await writeFile(join(qoder, "plugins", "installed_plugins_v2.json"), JSON.stringify({
    version: 2,
    plugins: {
      "harness@qoder-bundler": [{ scope: "user", installPath: qInstall, version: "0.2.9", displayName: "Better Harness", enabled: false }],
      "create-plugin@qoder-bundler": [{ scope: "user", installPath: qHidden, version: "0.1.0", enabled: true }],
      "qoder-memory@qoderapp-bundler": [{ scope: "user", installPath: qInternal, version: "0.1.3", displayName: "Qoder Memory", userVisible: false }],
      "excel@qoder-marketplace": [{ scope: "user", installPath: qMarket, version: "0.1.2", marketId: "office-excel", enabled: true }],
    },
  }));
  await writeFile(join(qoder, "settings.json"), JSON.stringify({
    enabledPlugins: { "harness@qoder-bundler": true, "excel@qoder-marketplace": true },
  }));

  // 模拟 Qoder 客户端的 main.sqlite 与本地缓存图标（market-assets/icons/v1）
  const qoderAppDir =
    process.platform === "darwin"
      ? join(sb.home, "Library", "Application Support", "com.qoder.app.stable")
      : process.platform === "win32"
        ? join(process.env.APPDATA ?? join(sb.home, "AppData", "Roaming"), "com.qoder.app.stable")
        : join(sb.home, ".config", "com.qoder.app.stable");
  const iconUuidDir = join(qoderAppDir, "market-assets", "icons", "v1", "uuid-excel");
  await mkdir(iconUuidDir, { recursive: true });
  await writeFile(
    join(iconUuidDir, "icon.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path d="M10 10H30V30H10Z" fill="#73B78E"/></svg>',
  );
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(qoderAppDir, "main.sqlite"));
  try {
    db.exec(`
      CREATE TABLE extension_installations (installation_id TEXT, kind TEXT, domain_key TEXT);
      CREATE TABLE marketplace_bindings (installation_id TEXT, item_kind TEXT, market_item_id TEXT);
      CREATE TABLE marketplace_installation_presentations (installation_id TEXT, local_icon_key TEXT, market_icon_url TEXT);
      CREATE TABLE marketplace_installation_names (installation_id TEXT, market_name TEXT, market_name_zh TEXT);
      INSERT INTO extension_installations VALUES ('uuid-excel', 'plugin', 'excel@qoder-marketplace');
      INSERT INTO marketplace_bindings VALUES ('uuid-excel', 'plugin', 'office-excel');
      INSERT INTO marketplace_installation_presentations VALUES ('uuid-excel', 'uuid-excel/icon.svg', 'https://example.com/excel.svg');
      INSERT INTO marketplace_installation_names VALUES ('uuid-excel', 'Excel', '电子表格');
    `);
  } finally {
    db.close();
  }

  const qoderList = await listInstalledPlugins("qoder");
  expect(qoderList.map((p) => ({ id: p.id, displayName: p.displayName, desc: p.description, builtin: p.builtin, enabled: p.enabled }))).toEqual([
    { id: "harness@qoder-bundler", displayName: "Better Harness", desc: "中文简介", builtin: true, enabled: true },
    { id: "excel@qoder-marketplace", displayName: "电子表格", desc: null, builtin: false, enabled: true },
  ]);
  expect(qoderList.find((p) => p.id === "excel@qoder-marketplace")?.icon?.startsWith("data:image/svg+xml;base64,")).toBe(true);
  await setPluginEnabled("qoder", "harness@qoder-bundler", false);
  expect((await listInstalledPlugins("qoder")).find((p) => p.id === "harness@qoder-bundler")?.enabled).toBe(false);
});

test("Trae 插件遇到无图标或纯文字白底占位 SVG 时自动回退官方市场图标与中文名并本地缓存", async () => {
  const traeCn = join(sb.home, ".trae-cn");
  const officeDir = join(traeCn, "plugins", "office-plugin-mac");
  const designDir = join(traeCn, "plugins", "trae-design");
  await mkdir(join(officeDir, ".trae-plugin"), { recursive: true });
  await mkdir(join(officeDir, "assets"), { recursive: true });
  await mkdir(join(designDir, ".trae-plugin"), { recursive: true });
  await writeFile(join(officeDir, ".trae-plugin", "plugin.json"), JSON.stringify({
    name: "office-plugin-mac",
    interface: { displayName: "office-plugin-mac", logo: "./assets/icon.svg" },
  }));
  // 白底纯文字占位 SVG，应被跳过并回退市场真实图标
  await writeFile(
    join(officeDir, "assets", "icon.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#FFFFFF"/><text x="256" y="256">office-plugin</text></svg>',
  );
  await writeFile(join(designDir, ".trae-plugin", "plugin.json"), JSON.stringify({
    name: "trae-design",
    interface: { displayName: "设计画布" },
  }));
  await writeFile(join(traeCn, "installed-plugins.json"), JSON.stringify({
    code: 0,
    data: {
      marketplaces: [{
        marketplace: { name: "trae-remote-official" },
        plugins: [
          { plugin_id: "trae-remote-official:office-plugin-mac", registry: "trae-remote-official", origin_plugin_name: "office-plugin-mac", version: "0.1.0", source: { path: officeDir } },
          { plugin_id: "trae-remote-official:trae-design", registry: "trae-remote-official", origin_plugin_name: "trae-design", version: "0.1.3", source: { path: designDir } },
        ],
      }],
    },
  }));

  const realSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M4 4H28V28H4Z" fill="#3B82F6"/></svg>';
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/extensions/api/-/plugin/list")) {
      return new Response(JSON.stringify({
        data: {
          plugins: [
            {
              name: "trae-remote-official:office-plugin-mac",
              origin_plugin_name: "office-plugin-mac",
              display_name: "Office Document Processing",
              i18n: { display_name: { "zh-cn": "办公文档处理" } },
              icon_url: "https://cdn.example.com/office-real.svg",
            },
            {
              name: "trae-remote-official:trae-design",
              origin_plugin_name: "trae-design",
              display_name: "设计画布",
              icon_url: "https://cdn.example.com/design-real.svg",
            },
          ],
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(realSvg, { status: 200, headers: { "content-type": "image/svg+xml" } });
  });

  try {
    const list = await listInstalledPlugins("trae");
    const office = list.find((p) => p.id === "trae-remote-official:office-plugin-mac");
    const design = list.find((p) => p.id === "trae-remote-official:trae-design");
    expect(office?.displayName).toBe("办公文档处理");
    expect(office?.icon?.startsWith("data:image/svg+xml;base64,")).toBe(true);
    expect(design?.displayName).toBe("设计画布");
    expect(design?.icon?.startsWith("data:image/svg+xml;base64,")).toBe(true);
  } finally {
    fetchSpy.mockRestore();
  }
});

// 用无扩展名的 node 脚本伪装 CLI，Windows 无法直接执行，只在类 Unix 系统上验证。
test.skipIf(process.platform === "win32")("版本比较与插件更新检测仅在存在更新版本时标记 updateAvailable", async () => {
  expect(hasNewerVersion("1.0.0", "1.0.0")).toBe(false);
  expect(hasNewerVersion("1.2.0", "1.1.9")).toBe(false);
  expect(hasNewerVersion("1.0.0", "1.0.1")).toBe(true);
  expect(hasNewerVersion("v1.0.0-beta.1", "v1.0.0")).toBe(true);
  expect(hasNewerVersion("1.0.0", "1.0.0-beta.1")).toBe(false);
  expect(hasNewerVersion("f75f5b25ae94", "1.0.0")).toBe(false);
  expect(hasDifferentCommitSha("22f0b463e7a5", "22f0b463e7a5123456")).toBe(false);
  expect(hasDifferentCommitSha("22f0b463e7a5", "99aa11bb22cc")).toBe(true);

  // Claude 本地市场版本比对：同版本不提示更新，新 semver 或新 commit SHA 才提示更新
  const binDir = join(sb.home, ".local", "bin");
  await mkdir(binDir, { recursive: true });
  const mktDir = join(sb.home, ".claude", "plugins", "marketplaces", "official");
  await mkdir(join(mktDir, ".claude-plugin"), { recursive: true });
  await mkdir(join(mktDir, "plugins", "up-to-date", ".claude-plugin"), { recursive: true });
  await mkdir(join(mktDir, "plugins", "outdated", ".claude-plugin"), { recursive: true });
  await writeFile(join(mktDir, "plugins", "up-to-date", ".claude-plugin", "plugin.json"), JSON.stringify({ name: "up-to-date", version: "1.0.0" }));
  await writeFile(join(mktDir, "plugins", "outdated", ".claude-plugin", "plugin.json"), JSON.stringify({ name: "outdated", version: "1.2.0" }));
  await writeFile(join(mktDir, ".claude-plugin", "marketplace.json"), JSON.stringify({
    plugins: [
      { name: "up-to-date", source: "./plugins/up-to-date" },
      { name: "outdated", source: "./plugins/outdated" },
      { name: "sha-moved", source: { source: "url", sha: "99aa11bb22cc33dd" } },
      { name: "sha-same", source: { source: "url", sha: "22f0b463e7a51111" } },
    ],
  }));
  await writeFile(join(sb.home, ".claude", "plugins", "known_marketplaces.json"), JSON.stringify({
    official: { installLocation: mktDir },
  }));
  await writeFile(join(sb.home, ".claude", "plugins", "installed_plugins.json"), JSON.stringify({
    plugins: {
      "sha-moved@official": [{ gitCommitSha: "22f0b463e7a5" }],
      "sha-same@official": [{ gitCommitSha: "22f0b463e7a5" }],
    },
  }));
  const claudeOut = [
    { id: "up-to-date@official", version: "1.0.0", scope: "user", enabled: true },
    { id: "outdated@official", version: "1.0.0", scope: "user", enabled: true },
    { id: "sha-moved@official", version: "7.0.2", scope: "user", enabled: true },
    { id: "sha-same@official", version: "7.0.2", scope: "user", enabled: true },
  ];
  await writeFile(join(binDir, "claude"), `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(JSON.stringify(claudeOut))});\n`);
  await chmod(join(binDir, "claude"), 0o755);

  const claudeList = await listInstalledPlugins("claude");
  expect(claudeList.map((p) => ({ id: p.id, updateAvailable: p.updateAvailable, latestVersion: p.latestVersion }))).toEqual([
    { id: "up-to-date@official", updateAvailable: false, latestVersion: null },
    { id: "outdated@official", updateAvailable: true, latestVersion: "1.2.0" },
    { id: "sha-moved@official", updateAvailable: true, latestVersion: "99aa11bb" },
    { id: "sha-same@official", updateAvailable: false, latestVersion: null },
  ]);

  // Antigravity 远端目录版本比对：目录有新版时标记 updateAvailable
  const agyDir = join(sb.home, ".gemini", "config", "plugins", "gemini-api");
  await mkdir(agyDir, { recursive: true });
  const agyOut = [{ name: "gemini-api", enabled: true, version: "2.9.0", source: "antigravity-plugins-official", path: agyDir }];
  await writeFile(join(binDir, "agy"), `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(JSON.stringify(agyOut))});\n`);
  await chmod(join(binDir, "agy"), 0o755);
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ plugins: [{ name: "gemini-api", version: "2.10.0" }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  try {
    const agyList = await listInstalledPlugins("agy");
    expect(agyList[0]).toMatchObject({ id: "gemini-api", version: "2.9.0", latestVersion: "2.10.0", updateAvailable: true });
  } finally {
    fetchSpy.mockRestore();
  }
});

test("Cursor 插件管理扫描缓存插件、本地插件、市场清单，过滤非 Cursor 客户端插件并加载本地与远程图标", async () => {
  const pluginsRoot = join(sb.home, ".cursor", "plugins");
  const figmaDir = join(pluginsRoot, "cache", "cursor-public", "figma", "15599e7177ea9c605e750d865f28a5639ad6c891");
  const supabaseDir = join(pluginsRoot, "cache", "cursor-public", "supabase", "release_v0.1.4");
  const financeDir = join(pluginsRoot, "cache", "cursor-public", "finance", "43fc4fd5");
  const baoyuDir = join(pluginsRoot, "cache", "baoyu-skills", "baoyu-skills", "31d728b505d3521c301257f95fbee2591a802bcd");
  const localDir = join(pluginsRoot, "local", "my-cursor-plugin");
  const mktDir = join(pluginsRoot, "marketplaces", "github.com", "anthropics", "claude-plugins-official", "104d39be");
  const baoyuMktDir = join(pluginsRoot, "marketplaces", "github.com", "jimliu", "baoyu-skills", "31d728b5");
  const context7Dir = join(pluginsRoot, "cache", "claude-plugins-official", "context7", "104d39be");

  await mkdir(join(figmaDir, ".cursor-plugin"), { recursive: true });
  await mkdir(join(supabaseDir, ".cursor-plugin"), { recursive: true });
  await mkdir(join(financeDir, ".cursor-plugin"), { recursive: true });
  await mkdir(join(baoyuDir, ".claude-plugin"), { recursive: true });
  await mkdir(join(localDir, ".cursor-plugin"), { recursive: true });
  await mkdir(join(mktDir, ".claude-plugin"), { recursive: true });
  await mkdir(join(baoyuMktDir, ".claude-plugin"), { recursive: true });
  await mkdir(join(context7Dir, ".claude-plugin"), { recursive: true });

  await writeFile(join(figmaDir, ".cache-complete"), "");
  await writeFile(join(figmaDir, "logo.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#0ACF83"/></svg>');
  await writeFile(join(figmaDir, ".cursor-plugin", "plugin.json"), JSON.stringify({
    name: "figma",
    displayName: "Figma",
    version: "2.2.0",
    description: "Figma plugin",
    logo: "./logo.svg",
  }));

  await writeFile(join(supabaseDir, ".cache-complete"), "");
  await writeFile(join(supabaseDir, ".cursor-plugin", "plugin.json"), JSON.stringify({
    name: "supabase",
    version: "0.1.4",
    description: "Supabase plugin",
    logo: "https://supabase.com/favicon/favicon.svg",
  }));

  await writeFile(join(financeDir, ".cache-complete"), "");
  await writeFile(join(financeDir, ".cursor-plugin", "plugin.json"), JSON.stringify({
    name: "finance",
    displayName: "Finance",
    minClientVersions: { cursor: "never", grokbot: "0.49.0" },
  }));

  await writeFile(join(baoyuDir, ".cache-complete"), "");
  await writeFile(join(baoyuDir, ".claude-plugin", "marketplace.json"), JSON.stringify({
    name: "baoyu-skills",
    metadata: { version: "1.112.0" },
    plugins: [{ name: "baoyu-skills", description: "Baoyu skills bundle" }],
  }));

  await writeFile(join(localDir, ".cursor-plugin", "plugin.json"), JSON.stringify({
    name: "my-cursor-plugin",
    displayName: "My Local Plugin",
    version: "0.1.0",
  }));

  await writeFile(join(mktDir, ".claude-plugin", "marketplace.json"), JSON.stringify({
    name: "claude-plugins-official",
    plugins: [{ name: "context7", description: "Upstash Context7" }],
  }));
  await writeFile(join(baoyuMktDir, ".claude-plugin", "marketplace.json"), JSON.stringify({
    name: "baoyu-skills",
    plugins: [{ name: "baoyu-skills", description: "Baoyu skills bundle" }],
  }));
  await writeFile(join(context7Dir, ".cache-complete"), "");
  await writeFile(join(context7Dir, ".claude-plugin", "plugin.json"), JSON.stringify({
    name: "context7",
    description: "Context7 MCP",
  }));

  const fakePng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 1]);
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "https://cursor.com/marketplace") {
      return new Response(
        '{"id":"73501007","name":"context7","displayName":"Context7","logoUrl":"https://marketplace.cursor-cdn.com/context7.png"}',
        { status: 200, headers: { "content-type": "text/html" } },
      );
    }
    if (url.endsWith(".svg")) {
      return new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2 2H14V14H2Z" fill="#3ECF8E"/></svg>', {
        status: 200,
        headers: { "content-type": "image/svg+xml" },
      });
    }
    return new Response(fakePng, { status: 200, headers: { "content-type": "image/png" } });
  });

  try {
    const installed = await listInstalledPlugins("cursor");
    expect(installed.map((p) => p.id).sort()).toEqual([
      "baoyu-skills@baoyu-skills",
      "context7@claude-plugins-official",
      "figma@cursor-public",
      "my-cursor-plugin@local",
      "supabase@cursor-public",
    ]);
    expect(installed.find((p) => p.id === "figma@cursor-public")).toMatchObject({
      displayName: "Figma",
      version: "2.2.0",
      manageable: false,
    });
    expect(installed.find((p) => p.id === "figma@cursor-public")?.icon?.startsWith("data:image/svg+xml;base64,")).toBe(true);
    expect(installed.find((p) => p.id === "supabase@cursor-public")?.icon?.startsWith("data:image/svg+xml;base64,")).toBe(true);
    expect(installed.find((p) => p.id === "context7@claude-plugins-official")).toMatchObject({ displayName: "Context7" });
    expect(installed.find((p) => p.id === "context7@claude-plugins-official")?.icon?.startsWith("data:image/png;base64,")).toBe(true);
    expect(installed.find((p) => p.id === "baoyu-skills@baoyu-skills")).toMatchObject({
      version: "1.112.0",
      description: "Baoyu skills bundle",
    });
    expect(installed.find((p) => p.id === "baoyu-skills@baoyu-skills")?.icon?.startsWith("data:image/png;base64,")).toBe(true);

    const markets = await listPluginMarketplaces("cursor");
    expect(markets.map((m) => ({ name: m.name, source: m.source })).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: "baoyu-skills", source: "github.com/jimliu/baoyu-skills" },
      { name: "claude-plugins-official", source: "github.com/anthropics/claude-plugins-official" },
    ]);

    const catalog = await listPluginCatalog("cursor");
    expect(catalog.map((p) => p.id).sort()).toEqual(["baoyu-skills@baoyu-skills", "context7@claude-plugins-official"]);
  } finally {
    fetchSpy.mockRestore();
  }
});
