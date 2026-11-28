import { describe, expect, it } from "vitest";
import { buildRepositoryCsv } from "./repository-export";
import type { Repository } from "../types";

const repository: Repository = {
  id: "repo-1",
  owner: "octocat",
  name: "repo",
  full_name: 'octocat/repo,"one"',
  html_url: "https://github.com/octocat/repo",
  clone_url: "https://github.com/octocat/repo.git",
  description: null,
  avatar_url: null,
  default_branch: "main",
  branch: "=SUM(1,1)",
  local_path: "C:\\GitHub\\repo",
  local_version: "1.0.0",
  remote_version: "1.1.0",
  local_commit: "local",
  remote_commit: "remote",
  remote_release_id: null,
  size_bytes: 0,
  is_private: 0,
  is_favorite: 0,
  monitoring_enabled: 1,
  poll_interval_minutes: 5,
  last_checked_at: null,
  last_error: null,
  ahead: 0,
  behind: 1,
  working_tree_changes: 0,
  created_at: "2026-11-28T00:00:00.000Z",
  updated_at: "2026-11-28T00:00:00.000Z",
};

describe("repository CSV export", () => {
  it("quotes fields and escapes embedded quotes and commas", () => {
    expect(buildRepositoryCsv([repository], {
      columns: {
        repository: "Repository",
        url: "URL",
        branch: "Branch",
        localVersion: "Local version",
        remoteVersion: "Remote version",
        status: "Status",
        lastChecked: "Last checked",
      },
      language: "en",
      statusLabel: () => "update",
    })).toBe([
      '"Repository","URL","Branch","Local version","Remote version","Status","Last checked"',
      '"octocat/repo,""one""","https://github.com/octocat/repo","\'=SUM(1,1)","1.0.0","1.1.0","update","Never"',
    ].join("\r\n"));
  });

  it("uses the selected language for CSV status and empty-date labels", () => {
    const csv = buildRepositoryCsv([repository], {
      columns: {
        repository: "Repositorio",
        url: "URL",
        branch: "Rama",
        localVersion: "Version local",
        remoteVersion: "Version remota",
        status: "Estado",
        lastChecked: "Ultima revision",
      },
      language: "es",
      statusLabel: () => "Actualizado",
    });

    expect(csv).toContain('"Repositorio","URL","Rama","Version local","Version remota","Estado","Ultima revision"');
    expect(csv).toContain('"Actualizado","Nunca"');
  });
});
