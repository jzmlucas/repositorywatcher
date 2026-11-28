import Database from "@tauri-apps/plugin-sql";
import type { Repository, RepositoryEvent } from "../types";

let database: Database | null = null;
let initialization: Promise<void> | null = null;

export async function initDatabase(): Promise<void> {
  if (database) return;
  if (initialization) return initialization;

  initialization = (async () => {
    const connection = await Database.load("sqlite:repository-watcher.db");
    database = connection;
    await connection.execute("PRAGMA foreign_keys = ON");

    await connection.execute(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      )
    `);

    const migrations = [
      `CREATE TABLE IF NOT EXISTS repositories (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        name TEXT NOT NULL,
        full_name TEXT NOT NULL UNIQUE,
        html_url TEXT NOT NULL,
        clone_url TEXT NOT NULL,
        description TEXT,
        avatar_url TEXT,
        default_branch TEXT NOT NULL,
        branch TEXT NOT NULL,
        local_path TEXT,
        local_version TEXT,
        remote_version TEXT,
        local_commit TEXT,
        remote_commit TEXT,
        remote_release_id INTEGER,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        is_private INTEGER NOT NULL DEFAULT 0,
        monitoring_enabled INTEGER NOT NULL DEFAULT 1,
        poll_interval_minutes INTEGER NOT NULL DEFAULT 5,
        last_checked_at TEXT,
        last_error TEXT,
        ahead INTEGER NOT NULL DEFAULT 0,
        behind INTEGER NOT NULL DEFAULT 0,
        working_tree_changes INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS repository_events (
        id TEXT PRIMARY KEY,
        repo_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT,
        previous_value TEXT,
        current_value TEXT,
        event_key TEXT NOT NULL UNIQUE,
        published_at TEXT,
        detected_at TEXT NOT NULL,
        url TEXT,
        notification_sent INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY(repo_id) REFERENCES repositories(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_repositories_monitoring ON repositories(monitoring_enabled)`,
      `CREATE INDEX IF NOT EXISTS idx_events_detected_at ON repository_events(detected_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_events_repo_id ON repository_events(repo_id)`,
      `ALTER TABLE repositories ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0`,
    ];

    for (let index = 0; index < migrations.length; index += 1) {
      const version = index + 1;
      const applied = await connection.select<{ version: number }[]>(
        "SELECT version FROM schema_migrations WHERE version = $1",
        [version],
      );
      if (applied.length === 0) {
        await connection.execute(migrations[index]);
        await connection.execute(
          "INSERT INTO schema_migrations (version, applied_at) VALUES ($1, $2)",
          [version, new Date().toISOString()],
        );
      }
    }
  })();

  try {
    await initialization;
  } catch (error) {
    database = null;
    initialization = null;
    throw error;
  }
}

function db(): Database {
  if (!database) throw new Error("Banco de dados ainda não inicializado.");
  return database;
}

export async function listRepositories(): Promise<Repository[]> {
  return db().select<Repository[]>("SELECT * FROM repositories ORDER BY updated_at DESC");
}

export async function findRepositoryByFullName(fullName: string): Promise<Repository | null> {
  const rows = await db().select<Repository[]>(
    "SELECT * FROM repositories WHERE lower(full_name) = lower($1) LIMIT 1",
    [fullName],
  );
  return rows[0] ?? null;
}

export async function insertRepository(repository: Repository): Promise<void> {
  await db().execute(
    `INSERT INTO repositories (
      id, owner, name, full_name, html_url, clone_url, description, avatar_url,
      default_branch, branch, local_path, local_version, remote_version,
      local_commit, remote_commit, remote_release_id, size_bytes, is_private,
      monitoring_enabled, poll_interval_minutes, last_checked_at, last_error,
      ahead, behind, working_tree_changes, created_at, updated_at, is_favorite
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28
    )`,
    [
      repository.id,
      repository.owner,
      repository.name,
      repository.full_name,
      repository.html_url,
      repository.clone_url,
      repository.description,
      repository.avatar_url,
      repository.default_branch,
      repository.branch,
      repository.local_path,
      repository.local_version,
      repository.remote_version,
      repository.local_commit,
      repository.remote_commit,
      repository.remote_release_id,
      repository.size_bytes,
      repository.is_private,
      repository.monitoring_enabled,
      repository.poll_interval_minutes,
      repository.last_checked_at,
      repository.last_error,
      repository.ahead,
      repository.behind,
      repository.working_tree_changes,
      repository.created_at,
      repository.updated_at,
      repository.is_favorite,
    ],
  );
}

export async function updateRepository(repository: Repository): Promise<void> {
  await db().execute(
    `UPDATE repositories SET
      branch=$2, local_path=$3, local_version=$4, remote_version=$5,
      local_commit=$6, remote_commit=$7, remote_release_id=$8, size_bytes=$9,
      monitoring_enabled=$10, poll_interval_minutes=$11, last_checked_at=$12,
      last_error=$13, ahead=$14, behind=$15, working_tree_changes=$16,
      description=$17, avatar_url=$18, default_branch=$19, is_favorite=$20, updated_at=$21
    WHERE id=$1`,
    [
      repository.id,
      repository.branch,
      repository.local_path,
      repository.local_version,
      repository.remote_version,
      repository.local_commit,
      repository.remote_commit,
      repository.remote_release_id,
      repository.size_bytes,
      repository.monitoring_enabled,
      repository.poll_interval_minutes,
      repository.last_checked_at,
      repository.last_error,
      repository.ahead,
      repository.behind,
      repository.working_tree_changes,
      repository.description,
      repository.avatar_url,
      repository.default_branch,
      repository.is_favorite,
      new Date().toISOString(),
    ],
  );
}

export async function removeRepository(id: string): Promise<void> {
  await db().execute("DELETE FROM repositories WHERE id = $1", [id]);
}

export async function setMonitoring(id: string, enabled: boolean): Promise<void> {
  await db().execute(
    "UPDATE repositories SET monitoring_enabled = $2, updated_at = $3 WHERE id = $1",
    [id, enabled ? 1 : 0, new Date().toISOString()],
  );
}

export async function setRepositoryFavorite(id: string, isFavorite: boolean): Promise<void> {
  await db().execute(
    "UPDATE repositories SET is_favorite = $2, updated_at = $3 WHERE id = $1",
    [id, isFavorite ? 1 : 0, new Date().toISOString()],
  );
}

export async function addEvent(event: Omit<RepositoryEvent, "full_name">): Promise<boolean> {
  const result = await db().execute(
    `INSERT OR IGNORE INTO repository_events (
      id, repo_id, event_type, title, body, previous_value, current_value,
      event_key, published_at, detected_at, url, notification_sent
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      event.id,
      event.repo_id,
      event.event_type,
      event.title,
      event.body,
      event.previous_value,
      event.current_value,
      event.event_key,
      event.published_at,
      event.detected_at,
      event.url,
      event.notification_sent,
    ],
  );
  return result.rowsAffected > 0;
}

export async function listEvents(limit = 100): Promise<RepositoryEvent[]> {
  return db().select<RepositoryEvent[]>(
    `SELECT e.*, r.full_name FROM repository_events e
     JOIN repositories r ON r.id = e.repo_id
     ORDER BY e.detected_at DESC LIMIT $1`,
    [limit],
  );
}

export async function getSetting(key: string): Promise<string | null> {
  const rows = await db().select<{ value: string }[]>(
    "SELECT value FROM settings WHERE key = $1",
    [key],
  );
  return rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db().execute(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1,$2,$3)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    [key, value, new Date().toISOString()],
  );
}
