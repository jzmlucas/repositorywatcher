# Repository Watcher Architecture

## 1. Purpose

Repository Watcher is a Windows desktop application for keeping a persistent list of GitHub repositories, cloning projects into selected directories, and detecting upstream releases and commits.

The application separates three concepts:

1. **Remote registration:** repository metadata and status on GitHub.
2. **Local clone:** a Git working copy stored on the user's computer.
3. **Published version:** a release published by the project, which may not correspond to the local source code.

A new tag or commit is not automatically treated as an available installer.

## 2. Technology stack

| Layer | Technology | Responsibility |
|---|---|---|
| Desktop runtime | Tauri 2 | Window, tray, permissions, and native integration |
| UI | React + TypeScript | Views, forms, and user experience |
| Frontend build | Vite | Development server and web bundle |
| Styling | Tailwind CSS + CSS | GitHub Dark design system |
| Backend | Rust | Local operations and system integration |
| Git | libgit2 (`git2`) | Clone, fetch, status, commits, and fast-forward |
| HTTP | `reqwest` | GitHub REST API |
| Database | SQLite | Repositories, settings, events, and migrations |
| Credentials | Windows Credential Manager (`keyring`) | GitHub token storage |

Vite targets Chrome 105 for Windows builds (WebView2) and Safari 13 for other targets. Debug builds can disable minification and generate source maps.

## 3. Responsibility boundaries

### Frontend

- Renders persisted application state.
- Requests native operations through Tauri commands.
- Does not execute arbitrary shell commands.
- Does not store the GitHub token in `localStorage` or SQLite.
- Requests confirmation before removing a registration or applying an update.

### Rust backend

- Validates GitHub URLs.
- Queries the GitHub API.
- Clones and fetches repositories through libgit2.
- Calculates directory size without following symbolic links.
- Detects versions in known project manifests.
- Performs a fast-forward only when the working tree is clean and the local branch has no commits that are absent from the remote.
- Stores tokens in Windows Credential Manager.

### SQLite

The local database is managed by `tauri-plugin-sql` and upgraded through numbered migrations. The plugin creates the database in the application's data directory.

Main tables:

- `repositories`: registrations, local paths, versions, commits, and synchronization state.
- `repository_events`: detected events with a unique key for idempotency.
- `settings`: non-secret preferences such as the default directory.
- `schema_migrations`: database schema version tracking.

## 4. Repository registration flow

```mermaid
sequenceDiagram
    actor User
    participant UI as React UI
    participant Native as Rust / Tauri
    participant GH as GitHub API
    participant Git as libgit2
    participant DB as SQLite

    User->>UI: Paste repository URL
    UI->>Native: get_repository_info(url)
    Native->>Native: Validate host, owner, and repository
    Native->>GH: GET /repos/{owner}/{repo}
    GH-->>Native: Metadata and default branch
    Native-->>UI: RepositoryInfo
    UI->>Native: get_latest_commit + get_latest_release
    Native->>GH: REST API requests
    GH-->>Native: Commit and release, if available
    Native-->>UI: Remote snapshot
    opt Clone now
        UI->>Native: clone_repository(url, destination)
        Native->>Git: Clone over HTTPS
        Git-->>Native: Clone completed
        Native-->>UI: Local path and HEAD
    end
    UI->>DB: Save registration and initial snapshot
    DB-->>UI: Registration saved
```

The initial snapshot is saved without creating an update event. Users are therefore not alerted about changes that already existed when they registered the repository.

## 5. Monitoring

- The frontend schedules periodic checks while the application process is running.
- The default polling interval is five minutes per repository.
- A timer wakes every minute and checks which repositories are due.
- Paused repositories are skipped.
- REST API requests retrieve the latest commit on the monitored branch and the latest release.
- Local clones fetch from their remote to calculate `ahead`, `behind`, and working-tree changes.
- A unique `event_key` prevents duplicate events.
- The window can be hidden to the system tray; the process and timer continue running.

The MVP uses polling and does not depend on webhooks installed in each repository.

## 6. Safe update strategy

The Update action is not an unrestricted `git pull`:

1. Fetch from the remote.
2. Count local changes and commits that exist only in the local branch.
3. Block the operation if there are uncommitted changes.
4. Block the operation if the local branch has commits that are absent from the remote.
5. If the branch is only behind, move the local reference to the remote commit and perform a safe checkout.
6. If there are no pending commits, leave the directory unchanged.

This flow reduces the risk of overwriting local work. Backups are still recommended before significant Git operations.

## 7. Version detection

Version detection checks the following sources in order:

1. `package.json` -> `version`.
2. `Cargo.toml` -> `[package].version`.
3. `pyproject.toml` -> `[project].version`.
4. `VERSION`.
5. `version.txt`.

The frontend compares semantic versions. If no readable version is available, the application displays the local commit hash. It does not infer a version from a tag without a confirmed association.

## 8. Security

- Accepts only HTTPS URLs on `github.com` or `www.github.com`.
- Validates the owner and repository before making API requests.
- Does not run scripts from cloned projects.
- Uses `reqwest` and libgit2 instead of constructing shell commands from user input.
- Stores the token in Windows Credential Manager through `keyring`.
- Does not write the token to logs or the SQLite database.
- Requests only the Tauri permissions required by the interface.
- The directory-size scanner does not follow symbolic links, avoiding cycles and traversal outside the intended tree.

## 9. Known MVP limitations

- Pull requests are not monitored.
- Git fetch may bring reachable tags, but the UI does not provide a dedicated tag timeline.
- Per-repository polling intervals exist in the schema but cannot yet be configured in the UI.
- Release assets are not installed automatically.
- The application has no automatic self-updater.
- Windows builds and installers must be produced by the Windows pipeline or on a Windows machine with the Tauri toolchain.
- Monitoring requires the application process to remain active; the tray is not a standalone Windows service.

## 10. Potential next steps

- Monitor tags and pull requests.
- Add ETag / If-Modified-Since support and REST caching.
- Add rate-limit handling and persistent backoff.
- Add a synchronization queue with a configurable concurrency limit.
- Expose per-repository polling intervals.
- Associate installed executables with published releases.
- Add a signed self-updater.
- Add portable packaging and SHA-256 checksums.
- Add workspace import and export.
- Add integration tests using temporary local repositories.
