<div align="center">

<img src="assets/logo.svg" alt="Agent Skills Manager logo" width="88" height="88">

# Agent Skills Manager

**One desktop library for the Skills of every AI coding agent on your machine.**

  [简体中文](README.zh-CN.md) · [Changelog](CHANGELOG.md) · [Apache-2.0](LICENSE)

</div>

Claude Code, Codex, Cursor, Copilot, Gemini and a dozen other agents each keep their skills in a different folder. Agent Skills Manager reads all of them in one place, shows you exactly what each skill tells its agent, and helps you organise, install and update them.

![Library in light mode](assets/screenshots/library.png)

## What you can do

- **Browse by agent, or everything at once.** Each agent has its own entry under Library in the sidebar, with its logo and skill count (agents with no skills aren't listed): click one to see only its skills, or click Library to see all of them grouped by agent. Search by name or description, or show only the skills that need attention (missing frontmatter, invalid name). Skills that are symlinks into another folder, such as the links agents keep to the shared Agent folder, are hidden by default so each skill appears once; turn them on in Settings.
- **Read a skill the way an agent will.** `SKILL.md` is rendered as a document, with the frontmatter, the location on disk and any diagnostics next to it. Switch to the raw source when you need it.
- **Work per project.** Register a project folder and manage the skills in its `.agents/skills` separately from your global ones.
- **Organise without moving files.** Create categories inside a source and drag skills between them. Categories live in the manager only.
- **Create and import.** Write a new skill, or import a zip, a skill folder or a single `SKILL.md`. Drop a file onto the window to start an import.
- **Discover and install.** Browse ClawHub and skills.sh, or subscribe to a public GitHub repository. Updates show the file changes first, back up the old version, and can be rolled back.
- **Recover from mistakes.** Deleted skills go to Trash and can be restored to where they were.

![Library in dark mode](assets/screenshots/library-dark.png)

## Safe by design

- Skills of other agents (Codex, Claude Code, Cursor, …) are **read only**. The manager never edits their files.
- The only writable places are `~/.agents/skills` and the `.agents/skills` folder of a project you registered.
- Skill text comes from the internet, so it is rendered as text: no raw HTML, no remote images, and only `https` links open (in your browser).
- The window runs with context isolation and the sandbox on. The interface talks to the main process only through a typed IPC contract.

## Install

Download the installer for your system from the [Releases](../../releases) page: a `.dmg` for macOS (Apple Silicon) or an `.exe` for Windows.

The builds are not code signed yet. On macOS, right-click the app and choose Open the first time; on Windows, choose “Run anyway” in SmartScreen.

### Build from source

Requires Node.js 22.19 or newer and [pnpm](https://pnpm.io).

```bash
pnpm install
pnpm dev            # run with hot reload
pnpm verify         # type check, unit tests and a production build
pnpm test:e2e       # end-to-end tests: launches the real app against a throwaway HOME
pnpm screenshots    # regenerate the screenshots in this README
pnpm dist:mac       # build the .dmg  (run on macOS)
pnpm dist:win       # build the installer  (run on Windows)
```

## Where your data lives

Categories, registered projects, the trash, update backups and logs are stored in the app's data folder (`~/Library/Application Support/Agent Skills Manager` on macOS, `%APPDATA%\Agent Skills Manager` on Windows). Open **Settings** to reveal it. Your skill files are never stored there.

## Supported agents

| Agent | Global folder | Project folder |
| --- | --- | --- |
| Shared Agent (writable) | `~/.agents/skills` | `<project>/.agents/skills` |
| Claude Code | `~/.claude/skills` | `<project>/.claude/skills` |
| Codex | `~/.codex/skills` | `<project>/.codex/skills` |
| Cursor | `~/.cursor/skills` | `<project>/.cursor/skills` |
| GitHub Copilot | `~/.copilot/skills` | `<project>/.github/skills` |
| Gemini | `~/.gemini/skills` | `<project>/.gemini/skills` |
| OpenCode | `~/.config/opencode/skills` | `<project>/.opencode/skills` |
| Windsurf | `~/.codeium/windsurf/skills`, `~/.windsurf/skills` | `<project>/.windsurf/skills` |
| Trae, Trae CN | `~/.trae/skills`, `~/.trae-cn/skills` | `<project>/.trae/skills`, `.trae-cn/skills` |
| Roo | `~/.roo/skills` | `<project>/.roo/skills` |
| CodeBuddy, WorkBuddy | `~/.codebuddy/skills`, `~/.workbuddy/skills` | `<project>/.codebuddy/skills`, `.workbuddy/skills` |
| Qoder, Qoder CN | `~/.qoder/skills`, `~/.qoder-cn/skills`, `~/.lingma/skills` | `<project>/.qoder/skills`, `.lingma/skills` |
| Google Antigravity | `~/.gemini/config/skills` | `<project>/.agents/skills` |
| OpenClaw | `~/.openclaw/skills`, `~/.clawdbot/skills` | — |
| Pi, Grok Build, CC Switch | `~/.pi/agent/skills`, `~/.grok/skills`, `~/.cc-switch/skills` | — |

Skills from plugins that are installed and enabled in ZCode, Claude Code, Codex, Grok Build, Pi, OpenClaw, Antigravity and MiniMax Code are mirrored as read-only sources, using each app's own install records. Built-in skills stay hidden until you turn them on in Settings. Any other folder can be added from Settings as a custom source.

## Architecture

```
src/
  main/       Electron main process: window, menu, settings, IPC registration
  preload/    contextBridge, the only door between the page and the main process
  renderer/   React interface
  core/       all business logic, split by domain; no Electron imports
  shared/     types and the IPC contract
tests/        unit tests for core (Vitest) and end-to-end tests (Playwright)
```

`core` never imports Electron and the renderer only imports `shared`. `core` reads nothing from the environment: it is created with `createCore({ homeDir, dataDir })`, so tests run entirely inside a temporary folder.

## Contributing

Run `pnpm verify` and `pnpm test:e2e` before opening a pull request. The end-to-end suite launches the real application against a throwaway home folder. Bug reports are most useful with your app version, the steps to reproduce, and a screenshot for interface problems.

## License

[Apache License 2.0](LICENSE)
