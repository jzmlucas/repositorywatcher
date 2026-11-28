# Contributing

Thank you for helping improve Repository Watcher. Contributions should preserve local repositories and credentials while keeping the app's behavior and documentation accurate.

## Before you start

- For a larger change, open or join an issue to discuss the expected behavior and scope before implementation.
- Do not include access tokens, private repository URLs, or private repository data in issues, examples, fixtures, screenshots, or commits.
- Update tests and documentation when changing user-visible behavior.
- Keep changes focused. Do not run destructive Git commands against a developer's repositories or working tree.

## Development environment

Use Windows 10/11 with WebView2 Runtime and Microsoft C++ Build Tools. Install Node.js 22.5 or newer and Rust stable 1.90 or newer with the `x86_64-pc-windows-msvc` target.

```powershell
npm ci
npm run dev:desktop
```

## Validation

Run the checks relevant to your change. Before opening a pull request, run the full project checks:

```powershell
npm run check
npm test
cargo fmt --manifest-path src-tauri\Cargo.toml -- --check
cargo test --manifest-path src-tauri\Cargo.toml
npm run build
npm run build:windows
```

The Windows installer is written to `src-tauri\target\release\bundle\nsis\`. The combined Windows script `.\scripts\build-windows.ps1` installs dependencies, runs the type check and frontend and Rust tests, builds the NSIS installer, and prints its SHA-256 hash. It does not run `cargo fmt`; run the formatting command separately.

## Tests and code conventions

- Frontend tests live beside the modules they cover in `src\lib`.
- Keep tests near existing service boundaries. Mock native Tauri and persistence adapters when testing service behavior; use the built-in SQLite engine for database migrations.
- Rust safety tests should use temporary local Git repositories and must not access the network or modify a developer's repositories.
- API response tests should use a local HTTP server and must not call the public GitHub API.
- Never write to the real Windows Credential Manager from automated tests. Use the in-memory credential store; manual Windows checks are still needed for the OS integration.
- Prefer deterministic fixtures and assertions about observable behavior, errors, persistence, or repository state.
- Use strict TypeScript, keep React components focused, and put integration logic in `src/lib` where practical.
- Validate Tauri command inputs and keep Rust code `rustfmt` compliant.
- Keep SQLite migrations incremental. Do not edit a migration that may already have shipped; add a new migration instead.
- Never log credentials or private repository contents.
- Keep repository updates fast-forward-only. Refuse to update clones with uncommitted changes or local-only commits.
- Use Semantic Versioning and keep the versions in `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json` aligned for releases.

## Pull requests

Describe the user problem, the behavior change, the validation commands you ran, and any remaining limitations or risks. Include screenshots when the interface changes. Mark commands that were not run; do not report them as passing.

## Release process

The `release.yml` workflow runs on tags matching `v*`. It builds the NSIS installer and portable ZIP, calculates SHA-256 checksums, and creates a draft GitHub Release. A maintainer reviews and publishes the draft. Do not attach credentials or private repository data to release notes or artifacts.
