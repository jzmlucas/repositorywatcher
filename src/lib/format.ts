import semver from "semver";
import type { Repository } from "../types";

export function formatBytes(bytes: number, language = "en"): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toLocaleString(language, { maximumFractionDigits: index === 0 ? 0 : 1 })} ${units[index]}`;
}

export function formatDate(value: string | null, language = "en"): string {
  if (!value) return language === "pt-BR" ? "Nunca" : language === "es" ? "Nunca" : "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short" }).format(date);
}

export function shortSha(value: string | null): string {
  return value ? value.slice(0, 7) : "—";
}

export function normalizeVersion(value: string | null): string | null {
  if (!value) return null;
  const clean = value.trim().replace(/^v/i, "");
  return semver.valid(clean) ? clean : null;
}

export type UpdateState = "paused" | "error" | "not-downloaded" | "update" | "commits" | "current";

export function getUpdateState(repository: Repository): UpdateState {
  if (!repository.monitoring_enabled) return "paused";
  if (repository.last_error) return "error";
  if (!repository.local_path) return "not-downloaded";
  const local = normalizeVersion(repository.local_version);
  const remote = normalizeVersion(repository.remote_version);
  if (local && remote && semver.gt(remote, local)) return "update";
  if (repository.behind > 0) return "commits";
  return "current";
}

export function getNewVersionLabel(repository: Repository): string {
  if (repository.remote_version) return repository.remote_version;
  if (repository.behind > 0) return `${repository.behind} commit${repository.behind === 1 ? "" : "s"}`;
  return "—";
}
