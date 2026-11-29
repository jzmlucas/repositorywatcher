# Changelog

Notable user-facing changes are recorded here. The project is currently at version `0.1.2`; changes not yet included in a published release belong under **Unreleased**.

## [Unreleased]

## [0.1.2] - 2026-11-29

### Changed

- Standardized semantic version tags and release automation.
- Corrected the release version across all application manifests.
- Expanded release documentation with installation, verification, and publishing guidance.

## [0.1.1] - 2026-11-29

### Changed

- Redesigned the overview dashboard while keeping repository data and actions connected to the existing application flows.
- Applied the GitHub Dark palette across the desktop interface.
- Reworked project documentation to match the current features, limitations, and Windows release workflow.

## [0.1.0] - 2026-11-27

### Added

- Windows desktop application built with Tauri 2, React, TypeScript, Vite, Rust, and libgit2.
- GitHub repository registration, metadata lookup, and release and commit monitoring.
- Optional local clones stored under `owner/repository` in a configurable download directory.
- Local version detection, repository size calculation, and reporting of remote commits, local-only commits, and uncommitted changes.
- Safe fast-forward-only clone updates; updates are blocked when local changes or local-only commits could be overwritten.
- SQLite storage for repository registrations, settings, and detected events; Windows Credential Manager storage for the GitHub token.
- Automatic monitoring while the app is open, with synchronization progress, per-repository failures, retry support, queued-work cancellation, and a concurrency limit of three.
- Bulk repository synchronization, pause/resume, safe updates, registration removal, and CSV export.
- Repository search, saved list preferences, status and favorite filters, sorting, owner grouping, and pinned favorites.
- Windows notifications, system tray behavior, and optional startup with Windows.
- Windows CI and tag-triggered release workflows for the NSIS installer, portable ZIP, and SHA-256 checksums.

### Known limitations

- Pull request, review or merge, and tag monitoring are not available in the interface.
- Per-repository polling intervals cannot be configured in the interface.
- Clone progress is not reported by bytes transferred.
- Release assets are not downloaded or installed automatically, and the app has no self-updater.
- Persistent API rate-limit backoff and conditional-request caching are not implemented.
- Monitoring runs only while the application process is open; it is not a Windows service.
