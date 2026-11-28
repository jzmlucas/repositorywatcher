import { describe, expect, it } from "vitest";
import {
  DEFAULT_REPOSITORY_VIEW_PREFERENCES,
  filterRepositories,
  parseRepositoryViewPreferences,
  sortRepositories,
} from "./repository-view";
import type { Repository } from "../types";

function makeRepository(id: string, overrides: Partial<Repository> = {}): Repository {
  const now = "2026-11-28T12:00:00.000Z";
  return {
    id,
    owner: "octocat",
    name: id,
    full_name: `octocat/${id}`,
    html_url: `https://github.com/octocat/${id}`,
    clone_url: `https://github.com/octocat/${id}.git`,
    description: null,
    avatar_url: null,
    default_branch: "main",
    branch: "main",
    local_path: "C:\\GitHub\\repo",
    local_version: "1.0.0",
    remote_version: "1.0.0",
    local_commit: "local",
    remote_commit: "remote",
    remote_release_id: null,
    size_bytes: 0,
    is_private: 0,
    is_favorite: 0,
    monitoring_enabled: 1,
    poll_interval_minutes: 5,
    last_checked_at: now,
    last_error: null,
    ahead: 0,
    behind: 0,
    working_tree_changes: 0,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe("repository list preferences", () => {
  it("loads valid saved preferences and safely defaults invalid values", () => {
    expect(parseRepositoryViewPreferences(JSON.stringify({
      search: "tooling",
      statusFilter: "paused",
      sort: "size",
      groupByOwner: true,
    }))).toEqual({
      search: "tooling",
      statusFilter: "paused",
      sort: "size",
      groupByOwner: true,
    });

    expect(parseRepositoryViewPreferences("{ invalid")).toEqual(DEFAULT_REPOSITORY_VIEW_PREFERENCES);
    expect(parseRepositoryViewPreferences(JSON.stringify({ statusFilter: "unknown", sort: "newest" }))).toEqual(
      DEFAULT_REPOSITORY_VIEW_PREFERENCES,
    );
  });

  it("filters repositories by update state and favorites", () => {
    const repositories = [
      makeRepository("current"),
      makeRepository("pending", { behind: 2 }),
      makeRepository("paused", { monitoring_enabled: 0 }),
      makeRepository("error", { last_error: "Network error" }),
      makeRepository("favorite", { is_favorite: 1 }),
    ];

    expect(filterRepositories(repositories, "current").map((repository) => repository.id)).toEqual(["current", "favorite"]);
    expect(filterRepositories(repositories, "pending").map((repository) => repository.id)).toEqual(["pending"]);
    expect(filterRepositories(repositories, "paused").map((repository) => repository.id)).toEqual(["paused"]);
    expect(filterRepositories(repositories, "error").map((repository) => repository.id)).toEqual(["error"]);
    expect(filterRepositories(repositories, "favorites").map((repository) => repository.id)).toEqual(["favorite"]);
  });

  it("sorts by each selected field and pins favorites above other results", () => {
    const repositories = [
      makeRepository("alpha", { size_bytes: 10, last_checked_at: "2026-11-27T12:00:00.000Z", remote_version: "1.2.0" }),
      makeRepository("beta", { size_bytes: 50, last_checked_at: "2026-11-28T12:00:00.000Z", remote_version: "1.10.0" }),
      makeRepository("pinned", { size_bytes: 1, last_checked_at: null, remote_version: "0.1.0", is_favorite: 1 }),
    ];

    expect(sortRepositories(repositories, "name").map((repository) => repository.id)).toEqual(["pinned", "alpha", "beta"]);
    expect(sortRepositories(repositories, "size").map((repository) => repository.id)).toEqual(["pinned", "beta", "alpha"]);
    expect(sortRepositories(repositories, "checked").map((repository) => repository.id)).toEqual(["pinned", "beta", "alpha"]);
    expect(sortRepositories(repositories, "version").map((repository) => repository.id)).toEqual(["pinned", "beta", "alpha"]);
  });
});
