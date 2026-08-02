# Repository Guidelines

## Project Structure & Module Organization

This is a Tauri 2 desktop app with a Vue 3/TypeScript frontend and a Rust backend.

- `src/` contains the frontend: `components/` for reusable UI, `views/` for screens, `stores/` for Pinia state, `types/` for shared TypeScript models, and `styles/` for global CSS.
- `src-tauri/src/commands/` contains Tauri IPC commands; `src-tauri/src/scanner/` discovers and models skills; `src-tauri/src/fsutil.rs` contains filesystem safety helpers.
- `src-tauri/icons/`, `public/`, and `src/assets/` hold assets. `src-tauri/tauri.conf.json` and `src-tauri/capabilities/` define packaging and permissions.
- Do not edit generated/build output such as `dist/` or `src-tauri/target/` directly.

## Build, Test, and Development Commands

Run from the repository root:

```bash
npm install                 # Install frontend and Tauri CLI dependencies
npm run dev                 # Start the Vite frontend only
npm run tauri dev           # Run the complete desktop app with hot reload
npm run build               # Type-check Vue/TypeScript and create a Vite build
npm run tauri build         # Build distributable Tauri bundles
cargo fmt --manifest-path src-tauri/Cargo.toml
cargo check --manifest-path src-tauri/Cargo.toml
```

There is currently no JavaScript test script or repository test suite. Use `cargo test --manifest-path src-tauri/Cargo.toml` when Rust tests are added.

## Coding Style & Naming Conventions

Use two spaces in Vue/TypeScript and four spaces in Rust, matching existing files. Keep TypeScript semicolons and double quotes; use `PascalCase` for Vue component filenames, `camelCase` for variables/functions, and `snake_case` for Rust modules/functions. Prefer small components and typed Pinia state. Run `cargo fmt` before Rust changes; `npm run build` is the available frontend type-safety check.

## Testing Guidelines

There is no enforced coverage threshold. For UI changes, manually exercise scanning, read-only versus writable skills, editing, deletion, and symlink handling in `npm run tauri dev`. For filesystem or IPC changes, add focused Rust unit tests and run `cargo test`.

## Commit & Pull Request Guidelines

No local Git history is available in this checkout, so existing commit conventions cannot be verified. Use short imperative messages, preferably `type: summary` (for example, `fix: protect symlink deletion`). PRs should explain behavior changes, list validation commands, link an issue when applicable, and include screenshots or recordings for UI changes. Call out any change affecting skill paths, permissions, or deletion safety.

## Security & Configuration Tips

Preserve the backend’s path-traversal checks and writable-root restrictions. Never follow a symlink when deleting a skill. Treat user skill content and platform paths as untrusted input, and keep configuration changes compatible with the per-platform `skill-manager/config.json` location.
