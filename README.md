# Repository Watcher

[![CI](https://github.com/jzmlucas/repositorywatcher/actions/workflows/ci.yml/badge.svg)](https://github.com/jzmlucas/repositorywatcher/actions/workflows/ci.yml)
[![Windows Release](https://github.com/jzmlucas/repositorywatcher/actions/workflows/release.yml/badge.svg)](https://github.com/jzmlucas/repositorywatcher/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Repository Watcher is a Windows desktop app for organizing GitHub repositories, optionally keeping local clones, and monitoring upstream releases and commits.

**Current version:** `0.1.2`
**Platform:** Windows 10/11 (x64)
**Interface languages:** English, Spanish, and Brazilian Portuguese
**Source:** https://github.com/jzmlucas/repositorywatcher

## What it does

- Add public or private GitHub repositories by HTTPS URL. Public repositories can be added without a token; private repositories require a GitHub token.
- Save repository registrations locally and optionally clone their source under an `owner/repository` directory.
- Check for new releases and upstream commits. Monitoring runs while the app is open, including when it is minimized to the system tray.
- Compare remote and local commit state, detect uncommitted changes, show repository size, and detect versions from common project manifests.
- Update local clones only when a fast-forward is safe. Updates are blocked when the working tree has changes or the local branch has commits that are not on the remote.
- Search, filter, sort, group, and favorite repositories. Save list preferences locally.
- Select several repositories to synchronize, pause or resume monitoring, safely update eligible clones, remove their registrations, or export a CSV file.
- Review synchronization progress and failures, retry failed checks, or cancel queued checks. Up to three repositories are checked concurrently.
- Receive Windows notifications for detected updates and optionally start the app with Windows.

Removing a repository registration removes its record and event history from the app. It does not delete the local clone. Changing the default download directory affects future clones; it does not move existing ones.

## Current limitations

- Monitoring covers releases and commits. Pull requests, review or merge status, and tag timelines are not shown.
- The polling interval defaults to five minutes. Per-repository intervals are stored internally but cannot be changed in the interface.
- Clone progress is not reported by bytes transferred.
- Release assets are not downloaded or installed by the app. There is no self-updater.
- API rate-limit backoff and persistent conditional-request caching are not implemented. Failures appear in the app and can be retried.
- Monitoring stops when the application process exits; it is not a Windows service.

## Installers and release artifacts

The `release.yml` workflow runs only for semantic version tags in `vMAJOR.MINOR.PATCH` format. It validates that the tag matches `package.json`, `Cargo.toml`, and `tauri.conf.json`, runs the automated checks, builds the Windows NSIS installer and portable ZIP, calculates SHA-256 checksums, and creates a **draft** GitHub Release.

Download published builds from [GitHub Releases](https://github.com/jzmlucas/repositorywatcher/releases). Verify downloaded files against `SHA256SUMS.txt`. Publish a release draft only after reviewing the generated installer and portable package.

The portable ZIP contains the app executable and a short readme. Windows must have the Microsoft Edge WebView2 Runtime installed. Application data and the SQLite database are stored in the current Windows user profile; the ZIP is not a self-contained data package.

## Development setup

Use Windows 10/11 with WebView2 Runtime and Microsoft C++ Build Tools. Install:

- Node.js 22.5 or newer. The SQLite migration tests use the built-in `node:sqlite` module.
- Rust stable 1.90 or newer with the `x86_64-pc-windows-msvc` target.
- Git for working with the source repository. The app manages clones through libgit2.

Install the locked dependencies and run the desktop app:

```powershell
npm ci
npm run dev:desktop
```

Useful commands:

```powershell
# Type-check the frontend
npm run check

# Run frontend tests
npm test

# Check Rust formatting and run Rust tests
cargo fmt --manifest-path src-tauri\Cargo.toml -- --check
cargo test --manifest-path src-tauri\Cargo.toml

# Build the frontend or the Windows NSIS installer
npm run build
npm run build:windows
```

The NSIS installer is written to `src-tauri\target\release\bundle\nsis\`. On Windows, `.\scripts\build-windows.ps1` installs frontend dependencies, runs the type check and frontend and Rust tests, then builds the installer and prints its SHA-256 hash.

## Tests

Frontend tests in `src/lib` cover formatting, repository filtering and sorting, CSV export, duplicate-event handling, repository registration conflicts, SQLite migrations, and native token-command dispatch. Rust tests cover GitHub API responses, credential command behavior with an in-memory credential store, and safe update behavior using temporary local Git repositories.

Automated token tests do not write to the real Windows Credential Manager. They verify command dispatch and native behavior against a test store; that does not replace a manual check of the Windows credential-store integration.

## GitHub authentication and local data

Public repository checks do not require a token. To use private repositories or increase the GitHub API allowance, configure a fine-grained personal access token with read-only access to the repositories the app needs to inspect. Grant only the minimum permissions GitHub requires for repository contents and metadata.

The token is stored with the Windows Credential Manager. Repository records, preferences, and detected events are stored locally in SQLite. The app does not store the token in SQLite or log it. Never add credentials, private repository URLs, or private repository data to issues, commits, screenshots, or test fixtures.

## Architecture

```text
React + TypeScript + Vite
        |
        | Tauri invoke and plugin APIs
        v
Tauri 2 (Rust)
  +- GitHub API client (reqwest)
  +- Git engine (libgit2)
  +- repository and download manager
  +- version detection and safe fast-forward updates
  +- directory-size scanner
  +- Windows Credential Manager integration
  +- tray, notifications, and startup integration
  +- SQLite (tauri-plugin-sql)
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for component responsibilities and data flow.

## Publishing a release

The release workflow is tag-triggered and creates a draft release. The approved versioning and publishing procedure is:

1. Update `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json` to the same semantic version.
2. Add the matching section to `CHANGELOG.md`.
3. Commit the release preparation changes with a conventional commit, for example `chore(release): prepare v0.1.2`.
4. Run the validation commands above and verify the Windows build.
5. Create and push an annotated semantic tag, for example `git tag -a v0.1.2 -m "Repository Watcher v0.1.2"; git push origin v0.1.2`.
6. Wait for the release workflow, inspect the draft release and checksums, then publish it from GitHub.

Use only `vMAJOR.MINOR.PATCH` tags for product releases. Validation, branch, or build identifiers do not belong in release tags.

## License

MIT. See [LICENSE](LICENSE).
