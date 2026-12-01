# Changelog

## 2.1.0 - 2026-12-02

- **Plugins**: a dedicated Plugins page with per-agent navigation for Claude Code, Codex, Cursor, Grok Build, MiniMax Code, OpenClaw, Pi, Antigravity, ZCode, Trae and Qoder. List, enable, disable, install, update and uninstall plugins, browse marketplaces, and see real plugin logos. The Update button only appears when a newer version exists.
- **Built-ins cleaned up**: pure built-in skills (`SKILL.md`) stay in the Library; built-in plugins (`plugin.json`) live under Plugins. Nothing is listed twice and plugins are no longer flattened into skills.
- **Collapsible categories** in the Library and in project workspaces.
- **Safer source folders**: only CLI agents with a configurable home folder (Claude Code, Codex, OpenClaw, Pi, Grok Build, OpenCode) can have their skills folder changed. Built-in, legacy and fixed-path sources are locked. System folders, the home folder and the manager's data folder can no longer be added as custom sources or workspaces.
- **Settings redesigned**: while in Settings the sidebar switches to settings pages (General, Skill sources, Trash, Storage and about) with a full-width "Back to app" row. Trash moved into Settings.
- Fix: the sidebar can scroll again when it holds many entries.

## 2.0.0 - 2026-11-09

Agent Skills Manager, a standalone desktop app for macOS and Windows.

- **Interface**: a list and reading pane side by side. `SKILL.md` is typeset as a document next to its frontmatter, location and diagnostics. Search, a "needs attention" filter, per-source categories with drag and drop, light and dark themes, and Chinese and English.
- **Agents in the sidebar**: every agent gets its own second-level entry under Library, with its real logo and skill count; agents with no skills aren't listed. Click one to see only its skills; click Library to see all of them, grouped by agent.
- **Linked skills hidden by default**: skills that are symlinks to another folder (agents often link to the shared Agent folder) are left out of the lists and counts so each skill appears once. A switch in Settings shows them again.
- **Architecture**: Electron + React + TypeScript built with Vite. All business logic lives in `src/core`, split by domain, with no Electron imports. The interface talks to the main process only through a typed IPC contract.
- **Safer by default**: the renderer runs sandboxed with context isolation and a strict CSP. Skill text is rendered as text only, with no raw HTML and no remote images.
- **Import by path**: drop a zip, folder or `SKILL.md` onto the window. A preview shows what will be installed and what already exists before anything is written.
- **Agent-bundled skills as sources**: the built-in and plugin skills of ZCode, Codex and MiniMax Code appear as read-only sources, and Pi and Grok Build are built in. Built-in skills are hidden until you turn them on in Settings.
- **Projects**: register a workspace to manage the skills in its `.agents/skills`.
- Packaging: macOS (Apple Silicon) `.dmg` and Windows `.exe`; CI runs type checks, unit tests and end-to-end tests on both systems.
