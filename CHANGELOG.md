# Changelog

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
