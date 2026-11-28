import { describe, expect, it } from "vitest";
import { formatBytes, getNewVersionLabel, getUpdateState, normalizeVersion, shortSha } from "./format";
import type { Repository } from "../types";

const baseRepository: Repository = {
  id: "repo-1",
  owner: "octocat",
  name: "hello-world",
  full_name: "octocat/hello-world",
  html_url: "https://github.com/octocat/hello-world",
  clone_url: "https://github.com/octocat/hello-world.git",
  description: null,
  avatar_url: null,
  default_branch: "main",
  branch: "main",
  local_path: "C:\\GitHub\\hello-world",
  local_version: "1.0.0",
  remote_version: "1.1.0",
  local_commit: "abcdef0123456789",
  remote_commit: "123456789abcdef0",
  remote_release_id: 10,
  size_bytes: 1024 * 1024,
  is_private: 0,
  is_favorite: 0,
  monitoring_enabled: 1,
  poll_interval_minutes: 5,
  last_checked_at: "2026-11-27T12:00:00.000Z",
  last_error: null,
  ahead: 0,
  behind: 0,
  working_tree_changes: 0,
  created_at: "2026-11-27T12:00:00.000Z",
  updated_at: "2026-11-27T12:00:00.000Z",
};

describe("format helpers", () => {
  it("formats bytes using Brazilian locale", () => {
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(1024 * 1024)).toBe("1 MB");
    expect(formatBytes(0)).toBe("—");
  });

  it("normalizes semantic versions with a v prefix", () => {
    expect(normalizeVersion("v1.2.3")).toBe("1.2.3");
    expect(normalizeVersion("main")).toBeNull();
  });

  it("detects a release update", () => {
    expect(getUpdateState(baseRepository)).toBe("update");
    expect(getNewVersionLabel(baseRepository)).toBe("1.1.0");
  });

  it("detects pending commits when no SemVer release is newer", () => {
    expect(getUpdateState({ ...baseRepository, remote_version: "1.0.0", behind: 3 })).toBe("commits");
    expect(getNewVersionLabel({ ...baseRepository, remote_version: null, behind: 3 })).toBe("3 commits");
  });

  it("prioritizes pause and errors", () => {
    expect(getUpdateState({ ...baseRepository, monitoring_enabled: 0 })).toBe("paused");
    expect(getUpdateState({ ...baseRepository, last_error: "API error" })).toBe("error");
  });

  it("uses a short SHA when needed", () => {
    expect(shortSha("abcdef012345")).toBe("abcdef0");
    expect(shortSha(null)).toBe("—");
  });
});
