import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-sql", () => ({
  default: { load: mocks.load },
}));

type TestConnection = {
  sqlite: DatabaseSync;
  execute: (sql: string, values?: Array<string | number | null>) => Promise<{ rowsAffected: number }>;
  select: <T>(sql: string, values?: Array<string | number | null>) => Promise<T>;
};

let connection: TestConnection | null = null;

function createConnection(): TestConnection {
  const sqlite = new DatabaseSync(":memory:");
  const prepare = (sql: string) => sqlite.prepare(sql.replace(/\$(\d+)/g, "?$1"));
  return {
    sqlite,
    execute: async (sql, values = []) => {
      const result = prepare(sql).run(...values);
      return { rowsAffected: Number(result.changes) };
    },
    select: async <T>(sql: string, values: Array<string | number | null> = []) =>
      prepare(sql).all(...values) as T,
  };
}

afterEach(() => {
  connection?.sqlite.close();
  connection = null;
  vi.resetModules();
  vi.clearAllMocks();
});

describe("SQLite database migrations", () => {
  it("adds the favorite column to an existing database and preserves event idempotency", async () => {
    connection = createConnection();
    mocks.load.mockResolvedValue(connection);

    const firstDatabaseModule = await import("./database");
    await firstDatabaseModule.initDatabase();
    await connection.execute(
      `INSERT INTO repositories (
        id, owner, name, full_name, html_url, clone_url, default_branch, branch, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        "repo-1",
        "octocat",
        "project",
        "octocat/project",
        "https://github.com/octocat/project",
        "https://github.com/octocat/project.git",
        "main",
        "main",
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      ],
    );
    expect(await firstDatabaseModule.findRepositoryByFullName("OCTOCAT/PROJECT")).toMatchObject({
      id: "repo-1",
      full_name: "octocat/project",
    });

    connection.sqlite.exec("ALTER TABLE repositories DROP COLUMN is_favorite");
    connection.sqlite.prepare("DELETE FROM schema_migrations WHERE version = 7").run();
    vi.resetModules();

    const upgradedDatabaseModule = await import("./database");
    await upgradedDatabaseModule.initDatabase();

    const columns = connection.sqlite.prepare("PRAGMA table_info(repositories)").all() as Array<{
      name: string;
      dflt_value: string | null;
    }>;
    expect(columns.find((column) => column.name === "is_favorite")?.dflt_value).toBe("0");

    const [repository] = await upgradedDatabaseModule.listRepositories();
    expect(repository).toMatchObject({
      id: "repo-1",
      full_name: "octocat/project",
      is_favorite: 0,
    });

    const event = {
      id: "event-1",
      repo_id: "repo-1",
      event_type: "commit" as const,
      title: "New commits detected",
      body: null,
      previous_value: "old-sha",
      current_value: "new-sha",
      event_key: "commit:repo-1:new-sha",
      published_at: null,
      detected_at: "2026-01-02T00:00:00.000Z",
      url: null,
      notification_sent: 0,
    };
    expect(await upgradedDatabaseModule.addEvent(event)).toBe(true);
    expect(await upgradedDatabaseModule.addEvent({ ...event, id: "duplicate-event" })).toBe(false);
    expect(connection.sqlite.prepare("SELECT COUNT(*) AS count FROM repository_events").get()).toMatchObject({ count: 1 });
  });
});
