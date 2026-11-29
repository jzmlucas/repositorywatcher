import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import type { GitStatus, LatestCommit, ReleaseInfo, RepositoryInfo } from "../types";

export const native = {
  getRepositoryInfo: (url: string, token: string | null) =>
    invoke<RepositoryInfo>("get_repository_info", { url, token }),
  getLatestRelease: (owner: string, name: string, token: string | null) =>
    invoke<ReleaseInfo | null>("get_latest_release", { owner, name, token }),
  getLatestCommit: (owner: string, name: string, branch: string, token: string | null) =>
    invoke<LatestCommit>("get_latest_commit", { owner, name, branch, token }),
  cloneRepository: (cloneUrl: string, destination: string, token: string | null) =>
    invoke<{ path: string; branch: string; head: string | null }>("clone_repository", { cloneUrl, destination, token }),
  fetchRepository: (path: string, token: string | null) =>
    invoke<GitStatus>("fetch_repository", { path, token }),
  updateRepository: (path: string, token: string | null) =>
    invoke<{ status: GitStatus; updated: boolean }>("update_repository", { path, token }),
  directorySize: (path: string) => invoke<number>("get_directory_size", { path }),
  detectVersion: (path: string) => invoke<string | null>("detect_local_version", { path }),
  defaultDownloadDirectory: () => invoke<string>("get_default_download_directory"),
  getGithubToken: () => invoke<string | null>("get_github_token"),
  validateGithubToken: (token: string) => invoke<{ login: string; avatarUrl: string | null; htmlUrl: string }>("validate_github_token", { token }),
  setGithubToken: (token: string | null) => invoke<void>("set_github_token", { token }),
  chooseDirectory: async (defaultPath?: string) => {
    const selected = await open({ directory: true, multiple: false, defaultPath });
    return typeof selected === "string" ? selected : null;
  },
  openPath: (path: string) => invoke<void>("open_path", { path }),
  openUrl: (url: string) => openUrl(url),
  notify: async (title: string, body: string) => {
    let granted = await isPermissionGranted();
    if (!granted) granted = (await requestPermission()) === "granted";
    if (granted) sendNotification({ title, body });
  },
};
