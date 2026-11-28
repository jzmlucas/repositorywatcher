import { beforeEach, describe, expect, it, vi } from "vitest";
import { addRepository, isSafeToUpdate, syncAllRepositories } from "./repository-service";
import type { Repository } from "../types";

const mocks = vi.hoisted(() => ({
  addEvent: vi.fn(),
  findRepositoryByFullName: vi.fn(),
  insertRepository: vi.fn(),
  listRepositories: vi.fn(),
  updateRepository: vi.fn(),
  getRepositoryInfo: vi.fn(),
  getLatestCommit: vi.fn(),
  getLatestRelease: vi.fn(),
  cloneRepository: vi.fn(),
  fetchRepository: vi.fn(),
  detectVersion: vi.fn(),
  directorySize: vi.fn(),
}));

vi.mock("./database", () => ({
  addEvent: mocks.addEvent,
  findRepositoryByFullName: mocks.findRepositoryByFullName,
  insertRepository: mocks.insertRepository,
  listRepositories: mocks.listRepositories,
  updateRepository: mocks.updateRepository,
}));

vi.mock("./native", () => ({
  native: {
    getRepositoryInfo: mocks.getRepositoryInfo,
    getLatestCommit: mocks.getLatestCommit,
    getLatestRelease: mocks.getLatestRelease,
    cloneRepository: mocks.cloneRepository,
    fetchRepository: mocks.fetchRepository,
    detectVersion: mocks.detectVersion,
    directorySize: mocks.directorySize,
  },
}));

function makeRepository(id: string, overrides: Partial<Repository> = {}): Repository {
  const now = new Date().toISOString();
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
    local_path: null,
    local_version: null,
    remote_version: null,
    local_commit: null,
    remote_commit: "same-sha",
    remote_release_id: null,
    size_bytes: 0,
    is_private: 0,
    is_favorite: 0,
    monitoring_enabled: 1,
    poll_interval_minutes: 5,
    last_checked_at: null,
    last_error: null,
    ahead: 0,
    behind: 0,
    working_tree_changes: 0,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeRepositoryInfo() {
  return {
    owner: "octocat",
    name: "project",
    fullName: "octocat/project",
    htmlUrl: "https://github.com/octocat/project",
    cloneUrl: "https://github.com/octocat/project.git",
    defaultBranch: "main",
    description: null,
    avatarUrl: null,
    isPrivate: false,
    stars: 0,
    updatedAt: null,
  };
}

describe("repository synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listRepositories.mockResolvedValue([]);
    mocks.addEvent.mockResolvedValue(false);
    mocks.findRepositoryByFullName.mockResolvedValue(null);
    mocks.insertRepository.mockResolvedValue(undefined);
    mocks.updateRepository.mockResolvedValue(undefined);
    mocks.getRepositoryInfo.mockResolvedValue(makeRepositoryInfo());
    mocks.getLatestCommit.mockResolvedValue({
      sha: "same-sha",
      htmlUrl: "https://github.com/octocat/repository/commit/same-sha",
      message: "No changes",
      author: "Octocat",
      date: null,
    });

    mocks.getLatestRelease.mockResolvedValue(null);
    mocks.cloneRepository.mockResolvedValue({ path: "C:\\GitHub\\octocat\\project", branch: "main", head: "head-sha" });
  });

  it("only considers clean fast-forward updates safe", () => {
    const status = {
      branch: "main",
      localCommit: "local",
      remoteCommit: "remote",
      ahead: 0,
      behind: 2,
      workingTreeChanges: 0,
      pendingCommits: [],
    };

    expect(isSafeToUpdate(status)).toBe(true);
    expect(isSafeToUpdate({ ...status, workingTreeChanges: 1 })).toBe(false);
    expect(isSafeToUpdate({ ...status, ahead: 1 })).toBe(false);
    expect(isSafeToUpdate({ ...status, behind: 0 })).toBe(false);
  });

  it("limits simultaneous repository checks to three", async () => {
    mocks.listRepositories.mockResolvedValue(Array.from({ length: 5 }, (_, index) => makeRepository(`repo-${index}`)));
    let active = 0;
    let maximumActive = 0;
    mocks.getLatestCommit.mockImplementation(async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return {
        sha: "same-sha",
        htmlUrl: "https://github.com/octocat/repository/commit/same-sha",
        message: "No changes",
        author: "Octocat",
        date: null,
      };
    });

    const result = await syncAllRepositories(null, true);

    expect(result.checked).toBe(5);
    expect(maximumActive).toBe(3);
  });

  it("reports an individual repository error without stopping other checks", async () => {
    mocks.listRepositories.mockResolvedValue([makeRepository("failed"), makeRepository("healthy")]);
    mocks.getLatestCommit.mockImplementation(async (_owner: string, name: string) => {
      if (name === "failed") throw new Error("GitHub is unavailable");
      return {
        sha: "same-sha",
        htmlUrl: "https://github.com/octocat/healthy/commit/same-sha",
        message: "No changes",
        author: "Octocat",
        date: null,
      };
    });
    const progressErrors: string[] = [];

    const result = await syncAllRepositories(null, true, {
      onProgress: (progress) => progressErrors.push(...progress.failures.map((failure) => failure.message)),
    });

    expect(result.checked).toBe(2);
    expect(result.failures).toEqual([{ id: "failed", fullName: "octocat/failed", message: "GitHub is unavailable" }]);
    expect(progressErrors).toContain("GitHub is unavailable");
  });

  it("counts a commit and release event only when SQLite inserts the event key", async () => {
    const repository = makeRepository("project", {
      full_name: "octocat/project",
      owner: "octocat",
      name: "project",
      last_checked_at: "2026-01-01T00:00:00.000Z",
      remote_commit: "old-sha",
      remote_release_id: 1,
      remote_version: "v1.0.0",
    });
    mocks.listRepositories.mockResolvedValue([repository]);
    mocks.getLatestCommit.mockResolvedValue({
      sha: "new-sha",
      htmlUrl: "https://github.com/octocat/project/commit/new-sha",
      message: "New commit",
      author: "Octocat",
      date: null,
    });
    mocks.getLatestRelease.mockResolvedValue({
      id: 2,
      tagName: "v2.0.0",
      name: "Release 2",
      body: null,
      htmlUrl: "https://github.com/octocat/project/releases/tag/v2.0.0",
      publishedAt: null,
      assets: [],
    });
    mocks.addEvent.mockResolvedValueOnce(true).mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false).mockResolvedValueOnce(false);

    const firstSync = await syncAllRepositories(null, true);
    const secondSync = await syncAllRepositories(null, true);

    expect(firstSync.events).toBe(2);
    expect(secondSync.events).toBe(0);
    const eventKeys = mocks.addEvent.mock.calls.map(([event]) => event.event_key);
    expect(eventKeys).toEqual([
      `commit:${repository.id}:new-sha`,
      `release:${repository.id}:2`,
      `commit:${repository.id}:new-sha`,
      `release:${repository.id}:2`,
    ]);
  });

  it("rejects a repository that is already registered before loading its release or commit", async () => {
    mocks.findRepositoryByFullName.mockResolvedValue(makeRepository("existing"));

    await expect(addRepository({
      url: "https://github.com/octocat/project",
      download: false,
      downloadDirectory: "",
      token: null,
    })).rejects.toMatchObject({
      name: "RepositoryAlreadyRegisteredError",
      fullName: "octocat/project",
    });

    expect(mocks.getLatestRelease).not.toHaveBeenCalled();
    expect(mocks.getLatestCommit).not.toHaveBeenCalled();
    expect(mocks.insertRepository).not.toHaveBeenCalled();
  });

  it("surfaces clone destination conflicts without inserting a repository record", async () => {
    mocks.cloneRepository.mockRejectedValue(new Error("A pasta de destino já existe."));

    await expect(addRepository({
      url: "https://github.com/octocat/project",
      download: true,
      downloadDirectory: "C:\\GitHub",
      token: null,
    })).rejects.toThrow("A pasta de destino já existe.");

    expect(mocks.cloneRepository).toHaveBeenCalledWith(
      "https://github.com/octocat/project.git",
      "C:\\GitHub\\octocat\\project",
      null,
    );
    expect(mocks.insertRepository).not.toHaveBeenCalled();
  });

  it("surfaces GitHub API errors when registering a repository", async () => {
    mocks.getRepositoryInfo.mockRejectedValue(new Error("GitHub API returned 403"));

    await expect(addRepository({
      url: "https://github.com/octocat/project",
      download: false,
      downloadDirectory: "",
      token: null,
    })).rejects.toThrow("GitHub API returned 403");

    expect(mocks.findRepositoryByFullName).not.toHaveBeenCalled();
    expect(mocks.insertRepository).not.toHaveBeenCalled();
  });

  it("retries only the repository IDs provided", async () => {
    mocks.listRepositories.mockResolvedValue([makeRepository("first"), makeRepository("retry"), makeRepository("third")]);

    const result = await syncAllRepositories(null, true, { repositoryIds: ["retry"] });

    expect(result.checked).toBe(1);
    expect(mocks.getLatestCommit).toHaveBeenCalledTimes(1);
    expect(mocks.getLatestCommit).toHaveBeenCalledWith("octocat", "retry", "main", null);
  });

  it("allows explicit manual syncs for paused selected repositories", async () => {
    mocks.listRepositories.mockResolvedValue([{ ...makeRepository("paused"), monitoring_enabled: 0 }]);

    const result = await syncAllRepositories(null, true, { includePaused: true });

    expect(result.checked).toBe(1);
    expect(mocks.getLatestCommit).toHaveBeenCalledTimes(1);
  });

  it("stops scheduling queued checks after cancellation", async () => {
    mocks.listRepositories.mockResolvedValue(Array.from({ length: 5 }, (_, index) => makeRepository(`repo-${index}`)));
    const controller = new AbortController();
    const pending: Array<(value: { sha: string; htmlUrl: string; message: string; author: string; date: null }) => void> = [];
    mocks.getLatestCommit.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));

    const operation = syncAllRepositories(null, true, {
      signal: controller.signal,
      onProgress: (progress) => {
        if (progress.activeRepositories.length === 3) controller.abort();
      },
    });

    await vi.waitFor(() => expect(pending).toHaveLength(3));
    for (const resolve of pending) {
      resolve({
        sha: "same-sha",
        htmlUrl: "https://github.com/octocat/repository/commit/same-sha",
        message: "No changes",
        author: "Octocat",
        date: null,
      });
    }

    const result = await operation;

    expect(result.cancelled).toBe(true);
    expect(result.checked).toBe(3);
    expect(mocks.getLatestCommit).toHaveBeenCalledTimes(3);
  });
});
