<div align="center">

<img src="assets/logo.svg" alt="Agent Skills Manager logo" width="88" height="88">

# Agent Skills Manager

**一个桌面应用，统一管理本机所有 AI 编程 Agent 的 Skills。**

  [English](README.md) · [更新日志](CHANGELOG.zh-CN.md) · [Apache-2.0](LICENSE)

</div>

Claude Code、Codex、Cursor、Copilot、Gemini 以及十几个其它 Agent，各自把技能放在不同的文件夹里。Agent Skills Manager 把它们集中到一处，让你看清每个技能到底给 Agent 写了什么，并帮你整理、安装和更新。

![浅色模式下的技能库](assets/screenshots/library.png)

## 你可以做什么

- **按 Agent 看，也可以一次看全部。** 侧栏「技能库」下，每个 Agent 都有自己的二级目录，带 logo 和技能数（没有技能的 Agent 不列出）：点它只看这个 Agent 的技能，点「技能库」则按 Agent 分组看全部。可以按名称或简介搜索，也可以只看需要处理的技能（缺 frontmatter、名称无效等）。软链接指向别处的技能（比如各 Agent 目录里指向公共 Agent 的链接）默认隐藏，免得同一个技能重复出现，可以在「设置」里打开。
- **像 Agent 一样阅读技能。** `SKILL.md` 被排成一页文档，frontmatter、磁盘位置和诊断信息就在旁边。需要时可以切到源文件。
- **按项目管理。** 登记一个项目文件夹，就能把它的 `.agents/skills` 和全局技能分开管理。
- **整理但不搬文件。** 在来源里建分类，把技能拖进去。分类只记在管理器里。
- **创建与导入。** 新建技能，或导入压缩包、技能文件夹、单个 `SKILL.md`。把文件拖进窗口就会开始导入。
- **发现与安装。** 浏览 ClawHub 和 skills.sh，或订阅公开的 GitHub 仓库。更新前先预览文件变化，自动备份旧版本，随时可以回滚。
- **误删可恢复。** 删除的技能进入回收站，可以恢复到原来的位置。

![深色模式下的技能库](assets/screenshots/library-dark.png)

## 安全设计

- 其它 Agent（Codex、Claude Code、Cursor 等）的技能**只读**，管理器不会改动它们的文件。
- 唯一可写的位置是 `~/.agents/skills`，以及你登记过的项目里的 `.agents/skills`。
- 技能文本来自互联网，所以只按文本渲染：不解析原始 HTML，不加载远程图片，只有 `https` 链接会交给浏览器打开。
- 窗口开启了上下文隔离和沙盒，界面只能通过类型化的 IPC 契约与主进程通信。

## 安装

到 [Releases](../../releases) 页面下载对应系统的安装包：macOS（Apple Silicon）是 `.dmg`，Windows 是 `.exe`。

目前的安装包还没有代码签名。macOS 上第一次打开请右键选择「打开」；Windows 上请在 SmartScreen 里选择「仍要运行」。

### 从源码构建

需要 Node.js 22.19 或更新版本，以及 [pnpm](https://pnpm.io)。

```bash
pnpm install
pnpm dev            # 热更新开发
pnpm verify         # 类型检查、单元测试和生产构建
pnpm test:e2e       # 端到端测试：用一份临时 HOME 启动真正的应用
pnpm screenshots    # 重新生成本 README 里的截图
pnpm dist:mac       # 打 .dmg（需在 macOS 上运行）
pnpm dist:win       # 打安装程序（需在 Windows 上运行）
```

## 数据保存在哪里

分类、已登记的项目、回收站、更新备份和日志都保存在应用的数据目录（macOS 是 `~/Library/Application Support/Agent Skills Manager`，Windows 是 `%APPDATA%\Agent Skills Manager`），可以在「设置」里打开。你的技能文件从不存放在这里。

## 支持的 Agent

| Agent | 全局目录 | 项目目录 |
| --- | --- | --- |
| 公共 Agent（可写） | `~/.agents/skills` | `<项目>/.agents/skills` |
| Claude Code | `~/.claude/skills` | `<项目>/.claude/skills` |
| Codex | `~/.codex/skills` | `<项目>/.codex/skills` |
| Cursor | `~/.cursor/skills` | `<项目>/.cursor/skills` |
| GitHub Copilot | `~/.copilot/skills` | `<项目>/.github/skills` |
| Gemini | `~/.gemini/skills` | `<项目>/.gemini/skills` |
| OpenCode | `~/.config/opencode/skills` | `<项目>/.opencode/skills` |
| Windsurf | `~/.codeium/windsurf/skills`、`~/.windsurf/skills` | `<项目>/.windsurf/skills` |
| Trae、Trae 国内版 | `~/.trae/skills`、`~/.trae-cn/skills` | `<项目>/.trae/skills`、`.trae-cn/skills` |
| Roo | `~/.roo/skills` | `<项目>/.roo/skills` |
| CodeBuddy、WorkBuddy | `~/.codebuddy/skills`、`~/.workbuddy/skills` | `<项目>/.codebuddy/skills`、`.workbuddy/skills` |
| Qoder、Qoder 国内版 | `~/.qoder/skills`、`~/.qoder-cn/skills`、`~/.lingma/skills` | `<项目>/.qoder/skills`、`.lingma/skills` |
| Google Antigravity | `~/.gemini/config/skills` | `<项目>/.agents/skills` |
| OpenClaw | `~/.openclaw/skills`、`~/.clawdbot/skills` | — |
| Pi、Grok Build、CC Switch | `~/.pi/agent/skills`、`~/.grok/skills`、`~/.cc-switch/skills` | — |

ZCode、Claude Code、Codex、Grok Build、Pi、OpenClaw、Antigravity 和 MiniMax Code 里已经安装并启用的插件技能，会按各应用自己的安装记录镜像成只读来源。随应用附带的内置技能默认隐藏，可在「设置」里打开。其它任意文件夹都可以在「设置」里添加为自定义来源。

## 架构

```
src/
  main/       Electron 主进程：窗口、菜单、设置、IPC 注册
  preload/    contextBridge，页面与主进程之间唯一的门
  renderer/   React 界面
  core/       全部业务逻辑，按领域拆分；不依赖 Electron
  shared/     类型与 IPC 契约
tests/        core 的单元测试（Vitest）与端到端测试（Playwright）
```

`core` 从不 import Electron，渲染端只 import `shared`。`core` 不读环境变量：用 `createCore({ homeDir, dataDir })` 创建，所以测试完全在临时目录里运行。

## 参与贡献

提交 PR 前请运行 `pnpm verify` 和 `pnpm test:e2e`。端到端测试会针对一个一次性的 home 目录启动真实的应用。报告问题时，请附上应用版本、复现步骤，界面问题最好带一张截图。

## 许可证

[Apache License 2.0](LICENSE)
