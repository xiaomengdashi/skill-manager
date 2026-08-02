# Skill Manager

跨平台本机 AI Skills 管理桌面应用（Tauri 2 + Vue 3 + Rust）。

扫描并管理本机用户级全局 skills：Claude Code、Codex、ZCode、Cursor、Trae、Agents、Gemini、AionUi 等。

## 功能

- 按**来源工具**与**安装形态**（用户目录 / 符号链接 / 插件缓存 / 内置 / 系统）分组查看
- 查看 `SKILL.md` 全文与附属文件树
- 用户可写目录：新建 / 编辑 / 删除
- 符号链接：仅解除链接，不删除目标
- 插件缓存、内置、系统 skills：只读

## 开发

### 依赖

- Node.js 18+
- Rust stable
- 系统依赖见 [Tauri Prerequisites](https://v2.tauri.app/start/prerequisites/)

### 启动

```bash
npm install
npm run tauri dev
```

### 构建

```bash
npm run tauri build
```

## 扫描路径（用户级全局）

| 路径 | 来源 | 写权限 |
|------|------|--------|
| `~/.claude/skills` | Claude | 可写 |
| `~/.claude/plugins/cache\|marketplaces/**/skills` | Claude | 只读 |
| `~/.zcode/skills` | ZCode | 可写（常为 symlink） |
| `~/.zcode/cli/plugins/cache/**/skills` | ZCode | 只读 |
| `~/.agents/skills` | Agents | 可写 |
| `~/.codex/skills` | Codex | 可写 |
| `~/.codex/skills/.system` | Codex | 只读 |
| `~/.codex/plugins/cache/**/skills` | Codex | 只读 |
| `~/.trae/skills` | Trae | 可写 |
| `~/.trae/builtin_skills` | Trae | 只读 |
| `~/.cursor/skills` | Cursor | 可写 |
| `~/.cursor/skills-cursor` | Cursor | 只读 |
| `~/.cursor/plugins/**/skills` | Cursor | 只读 |
| `~/.gemini/**/skills` | Gemini | 只读 |
| `~/.aionui/builtin-skills` | AionUi | 只读 |

配置文件位于各平台 config 目录下的 `skill-manager/config.json`。

## 安全策略

- 写操作限制在已注册的用户可写根目录内，带路径穿越校验
- 删除符号链接只 unlink，不跟随删除目标
- 本版不扫描项目级 `.claude/skills`
