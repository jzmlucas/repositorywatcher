import { formatDate } from "./format";
import type { Repository } from "../types";

export type RepositoryCsvOptions = {
  columns: {
    repository: string;
    url: string;
    branch: string;
    localVersion: string;
    remoteVersion: string;
    status: string;
    lastChecked: string;
  };
  language: string;
  statusLabel: (repository: Repository) => string;
};

function escapeCsv(value: string | null): string {
  const normalized = value ?? "";
  const safeValue = /^[\t\r\n ]*[=+\-@]/.test(normalized) ? `'${normalized}` : normalized;
  return `"${safeValue.replace(/"/g, '""')}"`;
}

export function buildRepositoryCsv(repositories: readonly Repository[], options: RepositoryCsvOptions): string {
  const { columns, language, statusLabel } = options;
  const header = [
    columns.repository,
    columns.url,
    columns.branch,
    columns.localVersion,
    columns.remoteVersion,
    columns.status,
    columns.lastChecked,
  ];
  const rows = repositories.map((repository) => [
    repository.full_name,
    repository.html_url,
    repository.branch,
    repository.local_version,
    repository.remote_version,
    statusLabel(repository),
    formatDate(repository.last_checked_at, language),
  ]);
  return [header, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n");
}
