import { formatDate, getUpdateState } from "./format";
import type { Repository } from "../types";

function escapeCsv(value: string | null): string {
  const normalized = value ?? "";
  const safeValue = /^[\t\r\n ]*[=+\-@]/.test(normalized) ? `'${normalized}` : normalized;
  return `"${safeValue.replace(/"/g, '""')}"`;
}

export function buildRepositoryCsv(repositories: readonly Repository[]): string {
  const columns = ["Repositório", "URL", "Branch", "Versão local", "Versão remota", "Status", "Última verificação"];
  const rows = repositories.map((repository) => [
    repository.full_name,
    repository.html_url,
    repository.branch,
    repository.local_version,
    repository.remote_version,
    getUpdateState(repository),
    formatDate(repository.last_checked_at),
  ]);
  return [columns, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n");
}
