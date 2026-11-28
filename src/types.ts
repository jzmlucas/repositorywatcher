export type Repository = {
  id: string;
  owner: string;
  name: string;
  full_name: string;
  html_url: string;
  clone_url: string;
  description: string | null;
  avatar_url: string | null;
  default_branch: string;
  branch: string;
  local_path: string | null;
  local_version: string | null;
  remote_version: string | null;
  local_commit: string | null;
  remote_commit: string | null;
  remote_release_id: number | null;
  size_bytes: number;
  is_private: number;
  is_favorite: number;
  monitoring_enabled: number;
  poll_interval_minutes: number;
  last_checked_at: string | null;
  last_error: string | null;
  ahead: number;
  behind: number;
  working_tree_changes: number;
  created_at: string;
  updated_at: string;
};

export type RepositoryInfo = {
  owner: string;
  name: string;
  fullName: string;
  htmlUrl: string;
  cloneUrl: string;
  defaultBranch: string;
  description: string | null;
  avatarUrl: string | null;
  isPrivate: boolean;
  stars: number;
  updatedAt: string | null;
};

export type ReleaseAsset = {
  name: string;
  browserDownloadUrl: string;
  size: number;
  downloadCount: number;
};

export type ReleaseInfo = {
  id: number;
  tagName: string;
  name: string | null;
  body: string | null;
  htmlUrl: string;
  publishedAt: string | null;
  assets: ReleaseAsset[];
};

export type LatestCommit = {
  sha: string;
  htmlUrl: string;
  message: string;
  author: string | null;
  date: string | null;
};

export type CommitSummary = {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  timestamp: number;
};

export type GitStatus = {
  branch: string;
  localCommit: string | null;
  remoteCommit: string | null;
  ahead: number;
  behind: number;
  workingTreeChanges: number;
  pendingCommits: CommitSummary[];
};

export type RepositoryEvent = {
  id: string;
  repo_id: string;
  full_name: string;
  event_type: "release" | "commit" | "tag" | "error";
  title: string;
  body: string | null;
  previous_value: string | null;
  current_value: string | null;
  event_key: string;
  published_at: string | null;
  detected_at: string;
  url: string | null;
  notification_sent: number;
};

export type View = "overview" | "repositories" | "updates" | "downloads" | "history" | "settings";

export type ToastMessage = {
  id: string;
  type: "success" | "error" | "info";
  title: string;
  message?: string;
};
