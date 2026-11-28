import semver from "semver";
import { getUpdateState, normalizeVersion } from "./format";
import type { Repository } from "../types";

export type RepositoryStatusFilter = "all" | "current" | "pending" | "paused" | "error" | "favorites";
export type RepositorySort = "name" | "size" | "checked" | "version";

export type RepositoryViewPreferences = {
  search: string;
  statusFilter: RepositoryStatusFilter;
  sort: RepositorySort;
  groupByOwner: boolean;
};

export const DEFAULT_REPOSITORY_VIEW_PREFERENCES: RepositoryViewPreferences = {
  search: "",
  statusFilter: "all",
  sort: "name",
  groupByOwner: false,
};

const collator = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
const statusFilters: RepositoryStatusFilter[] = ["all", "current", "pending", "paused", "error", "favorites"];
const sortOptions: RepositorySort[] = ["name", "size", "checked", "version"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isRepositoryStatusFilter(value: string): value is RepositoryStatusFilter {
  return statusFilters.some((filter) => filter === value);
}

export function isRepositorySort(value: string): value is RepositorySort {
  return sortOptions.some((sort) => sort === value);
}

export function parseRepositoryViewPreferences(value: string | null): RepositoryViewPreferences {
  if (!value) return { ...DEFAULT_REPOSITORY_VIEW_PREFERENCES };

  try {
    const parsed: unknown = JSON.parse(value);
    if (!isRecord(parsed)) return { ...DEFAULT_REPOSITORY_VIEW_PREFERENCES };
    return {
      search: typeof parsed.search === "string" ? parsed.search : DEFAULT_REPOSITORY_VIEW_PREFERENCES.search,
      statusFilter: typeof parsed.statusFilter === "string" && isRepositoryStatusFilter(parsed.statusFilter)
        ? parsed.statusFilter
        : DEFAULT_REPOSITORY_VIEW_PREFERENCES.statusFilter,
      sort: typeof parsed.sort === "string" && isRepositorySort(parsed.sort)
        ? parsed.sort
        : DEFAULT_REPOSITORY_VIEW_PREFERENCES.sort,
      groupByOwner: typeof parsed.groupByOwner === "boolean"
        ? parsed.groupByOwner
        : DEFAULT_REPOSITORY_VIEW_PREFERENCES.groupByOwner,
    };
  } catch {
    return { ...DEFAULT_REPOSITORY_VIEW_PREFERENCES };
  }
}

export function filterRepositories(
  repositories: readonly Repository[],
  statusFilter: RepositoryStatusFilter,
): Repository[] {
  if (statusFilter === "all") return [...repositories];
  if (statusFilter === "favorites") return repositories.filter((repository) => repository.is_favorite === 1);
  if (statusFilter === "pending") {
    return repositories.filter((repository) => ["update", "commits"].includes(getUpdateState(repository)));
  }
  return repositories.filter((repository) => getUpdateState(repository) === statusFilter);
}

function checkedAt(repository: Repository): number {
  if (!repository.last_checked_at) return 0;
  const timestamp = Date.parse(repository.last_checked_at);
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function compareVersionDescending(left: Repository, right: Repository): number {
  const leftRaw = left.remote_version || left.local_version || "";
  const rightRaw = right.remote_version || right.local_version || "";
  const leftVersion = normalizeVersion(leftRaw);
  const rightVersion = normalizeVersion(rightRaw);

  if (leftVersion && rightVersion) return semver.compare(rightVersion, leftVersion);
  if (leftVersion) return -1;
  if (rightVersion) return 1;
  return collator.compare(rightRaw, leftRaw);
}

export function sortRepositories(repositories: readonly Repository[], sort: RepositorySort): Repository[] {
  return [...repositories].sort((left, right) => {
    const favoriteOrder = Number(right.is_favorite === 1) - Number(left.is_favorite === 1);
    if (favoriteOrder !== 0) return favoriteOrder;

    let comparison = 0;
    if (sort === "size") comparison = right.size_bytes - left.size_bytes;
    else if (sort === "checked") comparison = checkedAt(right) - checkedAt(left);
    else if (sort === "version") comparison = compareVersionDescending(left, right);
    else comparison = collator.compare(left.full_name, right.full_name);

    return comparison || collator.compare(left.full_name, right.full_name);
  });
}
