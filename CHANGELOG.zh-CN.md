# 更新日志

## 2.0.0 - 2026-11-09

Agent Skills Manager，macOS 与 Windows 上的独立桌面应用。

- **界面**：列表与阅读区并排。`SKILL.md` 被排成一页文档，frontmatter、位置和诊断就在旁边。支持搜索、「有问题」筛选、按来源分类与拖拽整理、浅色与深色主题、中文与英文。
- **Agent 进了侧栏**：「技能库」下，每个 Agent 都有自己的二级目录，带真实的 logo 和技能数，没有技能的 Agent 不列出。点它只看这个 Agent 的技能，点「技能库」则按 Agent 分组看全部。
- **默认不显示链接的技能**：软链接指向别处的技能（各 Agent 常常链接到公共 Agent 目录）不进列表和计数，同一个技能只出现一次；在「设置」里有开关可以重新显示。
- **架构**：Electron + React + TypeScript，用 Vite 构建。全部业务逻辑在 `src/core` 里按领域拆分，不依赖 Electron；界面只通过类型化的 IPC 契约与主进程通信。
- **默认更安全**：渲染进程开启沙盒、上下文隔离和严格 CSP；技能正文只按文本渲染，不解析原始 HTML，不加载远程图片。
- **按路径导入**：把压缩包、文件夹或 `SKILL.md` 拖进窗口即可。写入之前先预览将安装什么、哪些已存在。
- **Agent 自带技能作为来源**：ZCode、Codex、MiniMax Code 的内置与插件技能以只读来源出现，Pi 与 Grok Build 已内置。内置技能默认隐藏，可在「设置」里打开。
- **项目**：登记一个工作区，就能管理它 `.agents/skills` 里的技能。
- 打包：macOS（Apple Silicon）`.dmg` 与 Windows `.exe`；CI 在两个系统上运行类型检查、单元测试和端到端测试。

[English](CHANGELOG.md)
