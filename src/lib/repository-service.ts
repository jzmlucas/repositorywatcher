import {
  addEvent,
  findRepositoryByFullName,
  insertRepository,
  listRepositories,
  updateRepository,
} from "./database";
import { native } from "./native";
import type { GitStatus, LatestCommit, ReleaseInfo, Repository, RepositoryEvent } from "../types";

export type AddRepositoryOptions = {
  url: string;
  download: boolean;
  downloadDirectory: string;
  token: string | null;
};

export type SyncResult = {
  checked: number;
  events: number;
  errors: number;
  failures: SyncFailure[];
  cancelled: boolean;
};

export type SyncFailure = {
  id: string;
  fullName: string;
  message: string;
};

export type SyncProgress = {
  total: number;
  completed: number;
  activeRepositories: string[];
  completedRepositoryIds: string[];
  failures: SyncFailure[];
};

type SyncOptions = {
  repositoryIds?: readonly string[];
  includePaused?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: SyncProgress) => void;
};

const MAX_CONCURRENT_SYNCS = 3;

export class RepositoryAlreadyRegisteredError extends Error {
  constructor(readonly fullName: string) {
    super(fullName);
    this.name = "RepositoryAlreadyRegisteredError";
  }
}

export class DownloadDirectoryRequiredError extends Error {
  constructor() {
    super("Download directory is required");
    this.name = "DownloadDirectoryRequiredError";
  }
}

export function isSafeToUpdate(status: GitStatus): boolean {
  return status.behind > 0 && status.ahead === 0 && status.workingTreeChanges === 0;
}


function joinWindowsPath(...parts: string[]): string {
  return parts
    .filter(Boolean)
    .map((part, index) => index === 0 ? part.replace(/[\\/]+$/, "") : part.replace(/^[\\/]+|[\\/]+$/g, ""))
    .join("\\");
}

function newId(): string {
  return crypto.randomUUID();
}

function createEvent(
  repository: Repository,
  event: Pick<RepositoryEvent, "event_type" | "title" | "body" | "previous_value" | "current_value" | "event_key" | "published_at" | "url">,
): Omit<RepositoryEvent, "full_name"> {
  return {
    id: newId(),
    repo_id: repository.id,
    ...event,
    detected_at: new Date().toISOString(),
    notification_sent: 0,
  };
}

export async function addRepository(options: AddRepositoryOptions): Promise<Repository> {
  const info = await native.getRepositoryInfo(options.url, options.token);
  const existing = await findRepositoryByFullName(info.fullName);
  if (existing) throw new RepositoryAlreadyRegisteredError(info.fullName);

  const [release, latestCommit] = await Promise.all([
    native.getLatestRelease(info.owner, info.name, options.token),
    native.getLatestCommit(info.owner, info.name, info.defaultBranch, options.token),
  ]);

  let localPath: string | null = null;
  let branch = info.defaultBranch;
  let localCommit: string | null = null;
  let remoteCommit = latestCommit.sha;
  let localVersion: string | null = null;
  let sizeBytes = 0;
  let ahead = 0;
  let behind = 0;
  let workingTreeChanges = 0;
  let lastError: string | null = null;

  if (options.download) {
    if (!options.downloadDirectory.trim()) throw new DownloadDirectoryRequiredError();
    const destination = joinWindowsPath(options.downloadDirectory, info.owner, info.name);
    const cloned = await native.cloneRepository(info.cloneUrl, destination, options.token);
    localPath = cloned.path;
    branch = cloned.branch || info.defaultBranch;
    localCommit = cloned.head;
    const [detectedVersion, size] = await Promise.all([
      native.detectVersion(localPath).catch(() => null),
      native.directorySize(localPath).catch(() => 0),
    ]);
    localVersion = detectedVersion;
    sizeBytes = size;
    try {
      const status = await native.fetchRepository(localPath, options.token);
      localCommit = status.localCommit ?? localCommit;
      remoteCommit = status.remoteCommit ?? remoteCommit;
      branch = status.branch || branch;
      ahead = status.ahead;
      behind = status.behind;
      workingTreeChanges = status.workingTreeChanges;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }

  const now = new Date().toISOString();
  const repository: Repository = {
    id: newId(),
    owner: info.owner,
    name: info.name,
    full_name: info.fullName,
    html_url: info.htmlUrl,
    clone_url: info.cloneUrl,
    description: info.description,
    avatar_url: info.avatarUrl,
    default_branch: info.defaultBranch,
    branch,
    local_path: localPath,
    local_version: localVersion,
    remote_version: release?.tagName ?? null,
    local_commit: localCommit,
    remote_commit: remoteCommit,
    remote_release_id: release?.id ?? null,
    size_bytes: sizeBytes,
    is_private: info.isPrivate ? 1 : 0,
    is_favorite: 0,
    monitoring_enabled: 1,
    poll_interval_minutes: 5,
    last_checked_at: now,
    last_error: lastError,
    ahead,
    behind,
    working_tree_changes: workingTreeChanges,
    created_at: now,
    updated_at: now,
  };

  await insertRepository(repository);
  return repository;
}

async function syncOne(repository: Repository, token: string | null): Promise<{ eventCount: number; errorMessage: string | null }> {
  let latestCommit: LatestCommit | null = null;
  let release: ReleaseInfo | null = null;
  let remoteError: string | null = null;
  try {
    [latestCommit, release] = await Promise.all([
      native.getLatestCommit(repository.owner, repository.name, repository.branch || repository.default_branch, token),
      native.getLatestRelease(repository.owner, repository.name, token),
    ]);
  } catch (error) {
    remoteError = error instanceof Error ? error.message : String(error);
  }

  let gitStatus: GitStatus | null = null;
  let gitError: string | null = null;
  if (repository.local_path) {
    try {
      gitStatus = await native.fetchRepository(repository.local_path, token);
    } catch (error) {
      gitError = error instanceof Error ? error.message : String(error);
    }
  }

  const updated: Repository = {
    ...repository,
    branch: gitStatus?.branch ?? repository.branch,
    local_commit: gitStatus?.localCommit ?? repository.local_commit,
    remote_commit: latestCommit?.sha ?? repository.remote_commit,
    remote_version: release?.tagName ?? (remoteError ? repository.remote_version : null),
    remote_release_id: release?.id ?? (remoteError ? repository.remote_release_id : null),
    local_version: repository.local_path
      ? await native.detectVersion(repository.local_path).catch(() => repository.local_version)
      : repository.local_version,
    size_bytes: repository.local_path
      ? await native.directorySize(repository.local_path).catch(() => repository.size_bytes)
      : repository.size_bytes,
    ahead: gitStatus?.ahead ?? repository.ahead,
    behind: gitStatus?.behind ?? repository.behind,
    working_tree_changes: gitStatus?.workingTreeChanges ?? repository.working_tree_changes,
    last_checked_at: new Date().toISOString(),
    last_error: remoteError ?? gitError,
    updated_at: new Date().toISOString(),
  };

  let eventCount = 0;
  if (latestCommit && repository.last_checked_at && repository.remote_commit && latestCommit.sha !== repository.remote_commit) {
    const created = await addEvent(createEvent(repository, {
      event_type: "commit",
      title: "New commits detected",
      body: latestCommit.message.split("\n")[0],
      previous_value: repository.remote_commit,
      current_value: latestCommit.sha,
      event_key: `commit:${repository.id}:${latestCommit.sha}`,
      published_at: latestCommit.date,
      url: latestCommit.htmlUrl,
    }));
    if (created) eventCount += 1;
  }

  if (release && repository.last_checked_at && release.id !== repository.remote_release_id) {
    const created = await addEvent(createEvent(repository, {
      event_type: "release",
      title: `New release: ${release.tagName}`,
      body: release.name || release.body?.slice(0, 180) || null,
      previous_value: repository.remote_version,
      current_value: release.tagName,
      event_key: `release:${repository.id}:${release.id}`,
      published_at: release.publishedAt,
      url: release.htmlUrl,
    }));
    if (created) eventCount += 1;
  }

  await updateRepository(updated);
  return { eventCount, errorMessage: remoteError ?? gitError };
}

export async function syncAllRepositories(token: string | null, force = false, options: SyncOptions = {}): Promise<SyncResult> {
  const repositories = await listRepositories();
  const selectedIds = options.repositoryIds ? new Set(options.repositoryIds) : null;
  const jobs = repositories.filter((repository) => {
    if ((!repository.monitoring_enabled && !options.includePaused) || (selectedIds && !selectedIds.has(repository.id))) return false;
    const lastCheck = repository.last_checked_at ? new Date(repository.last_checked_at).getTime() : 0;
    const interval = Math.max(1, repository.poll_interval_minutes) * 60_000;
    return force || !repository.last_checked_at || Date.now() - lastCheck >= interval;
  });

  let events = 0;
  let completed = 0;
  let nextJob = 0;
  const activeRepositories = new Set<string>();
  const completedRepositoryIds: string[] = [];
  const failures: SyncFailure[] = [];

  const reportProgress = () => options.onProgress?.({
    total: jobs.length,
    completed,
    activeRepositories: Array.from(activeRepositories),
    completedRepositoryIds: [...completedRepositoryIds],
    failures: [...failures],
  });

  const worker = async () => {
    while (!options.signal?.aborted) {
      const repository = jobs[nextJob];
      if (!repository) return;
      nextJob += 1;
      activeRepositories.add(repository.full_name);
      reportProgress();

      try {
        const result = await syncOne(repository, token);
        events += result.eventCount;
        if (result.errorMessage) {
          failures.push({ id: repository.id, fullName: repository.full_name, message: result.errorMessage });
        }
      } catch (error) {
        failures.push({
          id: repository.id,
          fullName: repository.full_name,
          message: error instanceof Error ? error.message : String(error),
        });
      } finally {
        activeRepositories.delete(repository.full_name);
        completedRepositoryIds.push(repository.id);
        completed += 1;
        reportProgress();
      }
    }
  };

  await Promise.all(Array.from(
    { length: Math.min(MAX_CONCURRENT_SYNCS, jobs.length) },
    () => worker(),
  ));

  return {
    checked: completed,
    events,
    errors: failures.length,
    failures,
    cancelled: Boolean(options.signal?.aborted && completed < jobs.length),
  };
}

export async function syncRepositoryNow(repository: Repository, token: string | null): Promise<void> {
  await syncOne(repository, token);
}
