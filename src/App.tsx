import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Clock3,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  Github,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  HardDrive,
  LoaderCircle,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Sidebar } from "./components/Sidebar";
import { StatCard } from "./components/StatCard";
import { RepositoryTable } from "./components/RepositoryTable";
import { AddRepositoryModal } from "./components/AddRepositoryModal";
import { RepositoryDetailsModal } from "./components/RepositoryDetailsModal";
import { SettingsPanel } from "./components/SettingsPanel";
import {
  getSetting,
  initDatabase,
  listEvents,
  listRepositories,
  removeRepository as removeRepositoryRecord,
  setMonitoring,
  setRepositoryFavorite,
  setSetting,
  updateRepository as updateRepositoryRecord,
} from "./lib/database";
import { formatBytes, formatDate, getUpdateState } from "./lib/format";
import { native } from "./lib/native";
import { addRepository, isSafeToUpdate, syncAllRepositories, syncRepositoryNow } from "./lib/repository-service";
import type { SyncFailure, SyncProgress } from "./lib/repository-service";
import { buildRepositoryCsv } from "./lib/repository-export";
import { getRepositoryEventBody, getRepositoryEventTitle } from "./lib/repository-events";
import {
  DEFAULT_REPOSITORY_VIEW_PREFERENCES,
  filterRepositories,
  isRepositorySort,
  isRepositoryStatusFilter,
  parseRepositoryViewPreferences,
  sortRepositories,
} from "./lib/repository-view";
import type { RepositorySort, RepositoryStatusFilter } from "./lib/repository-view";
import type { Repository, RepositoryEvent, ToastMessage, View } from "./types";
import { LANGUAGE_SETTING_KEY, type AppLanguage } from "./lib/i18n";
import "./styles.css";

const AUTO_SYNC_TICK_MS = 60_000;
const REPOSITORY_VIEW_SETTINGS_KEY = "repository_view_preferences";

const pageTitleKeys: Record<View, string> = {
  overview: "overview", repositories: "repositories", updates: "updates", downloads: "downloads", history: "history", settings: "settings",
};

function makeToast(type: ToastMessage["type"], title: string, message?: string): ToastMessage {
  return { id: crypto.randomUUID(), type, title, message };
}

function Toasts({ items, onDismiss }: { items: ToastMessage[]; onDismiss: (id: string) => void }) {
  const { t } = useTranslation();
  return <div className="toast-stack">{items.map((toast) => <div className={`toast-card ${toast.type}`} key={toast.id}>
    {toast.type === "success" ? <CheckCircle2 size={18} /> : toast.type === "error" ? <AlertCircle size={18} /> : <Bell size={18} />}
    <div className="toast-content"><strong>{toast.title}</strong>{toast.message && <span>{toast.message}</span>}</div>
    <button onClick={() => onDismiss(toast.id)} aria-label={t("common.close")}><X size={15} /></button>
  </div>)}</div>;
}

function EmptyPanel({ title, message, icon }: { title: string; message: string; icon: ReactNode }) {
  return <div className="empty-state"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{message}</p></div>;
}

async function mapWithConcurrency<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(limit, items.length);

  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await task(items[index]);
    }
  }));
  return results;
}

function SyncStatus({
  syncing,
  cancelRequested,
  progress,
  failures,
  onCancel,
  onRetry,
}: {
  syncing: boolean;
  cancelRequested: boolean;
  progress: SyncProgress | null;
  failures: SyncFailure[];
  onCancel: () => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const total = progress?.total ?? 0;
  const completed = progress?.completed ?? 0;
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
  const activeRepositories = progress?.activeRepositories ?? [];

  return <section className="sync-status-panel" aria-live="polite" aria-label={t("sync.progress")}>
    <div className="sync-status-header">
      <div className="sync-status-summary">
        <RefreshCw size={16} className={syncing ? "spin" : ""} />
        <div>
          <strong>{syncing
            ? cancelRequested
              ? t("sync.cancelling")
              : total > 0
                ? t("sync.count", { completed, total })
                : t("sync.preparing")
            : t("sync.failures", { count: failures.length })}</strong>
          <span>{activeRepositories.length > 0
            ? t("sync.checking", { names: activeRepositories.join(", ") })
            : syncing
              ? t("sync.waiting")
              : t("sync.retryHint")}</span>
        </div>
      </div>
      <div className="sync-status-actions">
        {syncing
          ? <button className="button-secondary compact" onClick={onCancel} disabled={cancelRequested}>
            {cancelRequested ? t("sync.canceling") : t("sync.cancel")}
          </button>
          : <button className="button-secondary compact" onClick={onRetry} disabled={failures.length === 0}>
            <RefreshCw size={13} /> {t("sync.retry", { count: failures.length })}
          </button>}
      </div>
    </div>
    {syncing && total > 0 && <div
      className="sync-progress-track"
      role="progressbar"
      aria-label={t("sync.verified")}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={completed}
    ><span style={{ width: `${percentage}%` }} /></div>}
    {failures.length > 0 && <div className="sync-failure-list">
      {failures.map((failure) => <div className="sync-failure" key={failure.id}>
        <AlertCircle size={14} />
        <strong>{failure.fullName}</strong>
        <span title={failure.message}>{failure.message}</span>
      </div>)}
    </div>}
  </section>;
}

export default function App() {
  const { t, i18n } = useTranslation();
  const [view, setView] = useState<View>("overview");
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [events, setEvents] = useState<RepositoryEvent[]>([]);
  const [directory, setDirectory] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [language, setLanguage] = useState<AppLanguage>("en");
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [syncFailures, setSyncFailures] = useState<SyncFailure[]>([]);
  const [cancelRequested, setCancelRequested] = useState(false);
  const [nextAutoSyncAt, setNextAutoSyncAt] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<RepositoryStatusFilter>(DEFAULT_REPOSITORY_VIEW_PREFERENCES.statusFilter);
  const [repositorySort, setRepositorySort] = useState<RepositorySort>(DEFAULT_REPOSITORY_VIEW_PREFERENCES.sort);
  const [groupByOwner, setGroupByOwner] = useState(DEFAULT_REPOSITORY_VIEW_PREFERENCES.groupByOwner);
  const [selectedRepositoryIds, setSelectedRepositoryIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [selectedRepository, setSelectedRepository] = useState<Repository | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const syncingRef = useRef(false);
  const bulkBusyRef = useRef(false);
  const syncAbortRef = useRef<AbortController | null>(null);
  const intervalRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const notifyToast = useCallback((type: ToastMessage["type"], title: string, message?: string) => {
    const toast = makeToast(type, title, message);
    setToasts((current) => [...current, toast]);
    window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== toast.id)), 6000);
  }, []);

  const refreshData = useCallback(async () => {
    const [repoRows, eventRows] = await Promise.all([listRepositories(), listEvents(100)]);
    setRepositories(repoRows);
    setEvents(eventRows);
  }, []);

  const setBulkStatus = (message: string | null) => {
    bulkBusyRef.current = message !== null;
    setBulkBusy(message);
  };

  const runSync = useCallback(async (force = false, repositoryIds?: readonly string[], includePaused = false) => {
    if (syncingRef.current || bulkBusyRef.current) return;
    syncingRef.current = true;
    const controller = new AbortController();
    syncAbortRef.current = controller;
    setCancelRequested(false);
    setSyncProgress({ total: 0, completed: 0, activeRepositories: [], completedRepositoryIds: [], failures: [] });
    setSyncing(true);
    try {
      const result = await syncAllRepositories(token, force, {
        repositoryIds,
        includePaused,
        signal: controller.signal,
        onProgress: (progress) => {
          setSyncProgress(progress);
          if (progress.completedRepositoryIds.length > 0) {
            const completedIds = new Set(progress.completedRepositoryIds);
            setSyncFailures((current) => {
              const next = new Map(current.filter((failure) => !completedIds.has(failure.id)).map((failure) => [failure.id, failure]));
              for (const failure of progress.failures) next.set(failure.id, failure);
              return Array.from(next.values());
            });
          }
        },
      });
      await refreshData();
      if (result.events > 0) {
        await native.notify("Repository Watcher", t("toast.updates", { count: result.events }));
        notifyToast("success", t("toast.updatesTitle"), t("toast.eventsSaved", { count: result.events }));
      }
      if (result.cancelled) {
        notifyToast("info", t("toast.canceled"), t("toast.canceledMessage", { count: result.checked }));
      } else if (result.errors > 0) {
        notifyToast("error", t("toast.failed"), t("toast.failedMessage", { count: result.errors }));
      } else if (force && result.events === 0) {
        notifyToast("success", t("toast.syncDone"), result.checked ? t("toast.checked", { count: result.checked }) : t("toast.noCheck"));
      }
    } catch (error) {
      notifyToast("error", t("toast.syncFailed"), error instanceof Error ? error.message : String(error));
    } finally {
      syncAbortRef.current = null;
      setCancelRequested(false);
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [notifyToast, refreshData, t, token]);

  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      try {
        await initDatabase();
        const [savedDirectory, savedToken, savedViewPreferences, savedLanguage] = await Promise.all([
          getSetting("download_directory"),
          native.getGithubToken().catch(() => null),
          getSetting(REPOSITORY_VIEW_SETTINGS_KEY),
          getSetting(LANGUAGE_SETTING_KEY),
        ]);
        const initialLanguage: AppLanguage = savedLanguage === "es" || savedLanguage === "pt-BR" ? savedLanguage : "en";
        await i18n.changeLanguage(initialLanguage);
        document.documentElement.lang = initialLanguage;
        const viewPreferences = parseRepositoryViewPreferences(savedViewPreferences);
        const defaultDirectory = savedDirectory || await native.defaultDownloadDirectory();
        if (cancelled) return;
        setDirectory(defaultDirectory);
        setLanguage(initialLanguage);
        setToken(savedToken);
        setSearch(viewPreferences.search);
        setStatusFilter(viewPreferences.statusFilter);
        setRepositorySort(viewPreferences.sort);
        setGroupByOwner(viewPreferences.groupByOwner);
        if (!savedDirectory) await setSetting("download_directory", defaultDirectory);
        await refreshData();
        setReady(true);
      } catch (error) {
        notifyToast("error", t("operations.applicationError"), error instanceof Error ? error.message : String(error));
      }
    };
    void boot();
    return () => { cancelled = true; };
  }, [i18n, notifyToast, refreshData]);

  useEffect(() => {
    if (!ready) return;
    void runSync(true);
    setNextAutoSyncAt(Date.now() + AUTO_SYNC_TICK_MS);
    intervalRef.current = window.setInterval(() => {
      setNextAutoSyncAt(Date.now() + AUTO_SYNC_TICK_MS);
      void runSync(false);
    }, AUTO_SYNC_TICK_MS);
    return () => {
      if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
    };
  }, [ready, runSync]);

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      const preferences = JSON.stringify({ search, statusFilter, sort: repositorySort, groupByOwner });
      void setSetting(REPOSITORY_VIEW_SETTINGS_KEY, preferences).catch((error) => {
        notifyToast("error", t("operations.filtersError"), error instanceof Error ? error.message : String(error));
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [groupByOwner, notifyToast, ready, repositorySort, search, statusFilter]);

  const updateCount = repositories.filter((repository) => ["update", "commits"].includes(getUpdateState(repository))).length;
  const downloadedRepositories = repositories.filter((repository) => repository.local_path);
  const totalStorage = downloadedRepositories.reduce((sum, repository) => sum + repository.size_bytes, 0);
  const lastSync = repositories.map((repository) => repository.last_checked_at).filter(Boolean).sort().at(-1) ?? null;
  const monitoringCount = repositories.filter((repository) => repository.monitoring_enabled).length;
  const healthyCount = repositories.filter((repository) => repository.monitoring_enabled && !repository.last_error).length;
  const dashboardEvents = events.slice(0, 5);
  const cancelSync = () => {
    if (!syncAbortRef.current || cancelRequested) return;
    setCancelRequested(true);
    syncAbortRef.current.abort();
  };
  const retrySyncFailures = () => {
    const failedIds = syncFailures.map((failure) => failure.id);
    if (failedIds.length > 0) void runSync(true, failedIds);
  };

  const filteredRepositories = useMemo(() => {
    const normalized = search.trim().toLowerCase();
    let result = repositories;
    if (view === "updates") result = result.filter((repository) => ["update", "commits"].includes(getUpdateState(repository)));
    if (view === "downloads") result = result.filter((repository) => repository.local_path);
    if (view === "repositories") result = filterRepositories(result, statusFilter);
    if (normalized) result = result.filter((repository) => `${repository.full_name} ${repository.description ?? ""}`.toLowerCase().includes(normalized));
    return sortRepositories(result, repositorySort);
  }, [repositories, repositorySort, search, statusFilter, view]);
  const canSelectRepositories = view === "repositories" || view === "updates";
  const selectedRepositories = filteredRepositories.filter((repository) => selectedRepositoryIds.includes(repository.id));

  useEffect(() => {
    if (!canSelectRepositories) {
      setSelectedRepositoryIds([]);
      return;
    }
    const visibleIds = new Set(filteredRepositories.map((repository) => repository.id));
    setSelectedRepositoryIds((current) => current.filter((id) => visibleIds.has(id)));
  }, [canSelectRepositories, filteredRepositories]);

  const toggleRepositorySelection = (id: string) => {
    setSelectedRepositoryIds((current) => current.includes(id)
      ? current.filter((selectedId) => selectedId !== id)
      : [...current, id]);
  };

  const toggleVisibleSelection = (selected: boolean) => {
    const visibleIds = filteredRepositories.map((repository) => repository.id);
    setSelectedRepositoryIds((current) => {
      const remaining = current.filter((id) => !visibleIds.includes(id));
      return selected ? [...remaining, ...visibleIds] : remaining;
    });
  };

  const handleAddRepository = async (input: { url: string; download: boolean; downloadDirectory: string }) => {
    setAdding(true);
    try {
      const repository = await addRepository({ ...input, token });
      await refreshData();
      notifyToast("success", t("toast.added"), t("operations.addedDetail", { name: repository.full_name, action: repository.local_path ? t("operations.cloned") : t("operations.monitored") }));
    } catch (error) {
      throw error;
    } finally {
      setAdding(false);
    }
  };

  const applyRepositoryUpdate = async (repository: Repository, refresh = true) => {
    if (!repository.local_path) throw new Error(t("errors.missingLocalClone"));
    const result = await native.updateRepository(repository.local_path, token);
    const [version, size] = await Promise.all([
      native.detectVersion(repository.local_path),
      native.directorySize(repository.local_path),
    ]);
    const updated: Repository = {
      ...repository,
      local_version: version,
      size_bytes: size,
      local_commit: result.status.localCommit,
      remote_commit: result.status.remoteCommit ?? repository.remote_commit,
      branch: result.status.branch,
      ahead: result.status.ahead,
      behind: result.status.behind,
      working_tree_changes: result.status.workingTreeChanges,
      last_checked_at: new Date().toISOString(),
      last_error: null,
    };
    await updateRepositoryRecord(updated);
    await syncRepositoryNow(updated, token);
    if (refresh) await refreshData();
    return result;
  };

  const handleUpdate = async (repository: Repository) => {
    try {
      const result = await applyRepositoryUpdate(repository);
      notifyToast("success", result.updated ? t("toast.updated") : t("toast.alreadyUpdated"), result.updated ? repository.full_name : t("toast.noNewCommits"));
    } catch (error) {
      notifyToast("error", t("toast.updateFailed"), error instanceof Error ? error.message : String(error));
    }
  };

  const handleRemove = async (repository: Repository) => {
    const confirmed = window.confirm(t("operations.removeConfirm", { name: repository.full_name }));
    if (!confirmed) return;
    await removeRepositoryRecord(repository.id);
    if (selectedRepository?.id === repository.id) setSelectedRepository(null);
    await refreshData();
    notifyToast("success", t("toast.removed"), t("toast.filesPreserved"));
  };

  const handleToggleMonitoring = async (repository: Repository) => {
    await setMonitoring(repository.id, !repository.monitoring_enabled);
    await refreshData();
    notifyToast("info", repository.monitoring_enabled ? t("toast.monitoringPaused") : t("toast.monitoringResumed"), repository.full_name);
  };

  const handleToggleFavorite = async (repository: Repository) => {
    const isFavorite = repository.is_favorite !== 1;
    try {
      await setRepositoryFavorite(repository.id, isFavorite);
      setRepositories((current) => current.map((item) => item.id === repository.id
        ? { ...item, is_favorite: isFavorite ? 1 : 0 }
        : item));
    } catch (error) {
      notifyToast("error", t("toast.updateFailed"), error instanceof Error ? error.message : String(error));
    }
  };

  const syncSelectedRepositories = () => {
    if (selectedRepositories.length > 0) {
      void runSync(true, selectedRepositories.map((repository) => repository.id), true);
    }
  };

  const toggleSelectedMonitoring = async () => {
    if (selectedRepositories.length === 0 || bulkBusy) return;
    const shouldPause = selectedRepositories.some((repository) => repository.monitoring_enabled);
    const failed: string[] = [];
    setBulkStatus(shouldPause ? t("table.pause") : t("table.resume"));
    try {
      for (const repository of selectedRepositories) {
        try {
          await setMonitoring(repository.id, !shouldPause);
        } catch (error) {
          failed.push(`${repository.full_name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      await refreshData();
      if (failed.length > 0) {
        const details = failed.slice(0, 3).join(", ");
        notifyToast("error", t("operations.partial"), `${t("operations.couldNotChange")}: ${details}${failed.length > 3 ? ` ${failed.length - 3}` : ""}`);
      } else {
        notifyToast("success", shouldPause ? t("toast.monitoringPaused") : t("toast.monitoringResumed"), t("toast.checked", { count: selectedRepositories.length }));
      }
    } catch (error) {
      notifyToast("error", t("toast.updateFailed"), error instanceof Error ? error.message : String(error));
    } finally {
      setBulkStatus(null);
    }
  };

  const exportSelectedRepositories = () => {
    try {
      const csv = buildRepositoryCsv(selectedRepositories, {
        columns: {
          repository: t("csv.repository"),
          url: t("csv.url"),
          branch: t("csv.branch"),
          localVersion: t("csv.localVersion"),
          remoteVersion: t("csv.remoteVersion"),
          status: t("csv.status"),
          lastChecked: t("csv.lastChecked"),
        },
        language: i18n.language,
        statusLabel: (repository) => {
          const state = getUpdateState(repository);
          const labels = {
            paused: t("table.paused"),
            error: t("table.syncError"),
            "not-downloaded": t("table.notDownloaded"),
            update: t("table.newVersion"),
            commits: t("table.pendingCommits", { count: repository.behind }),
            current: t("table.current"),
          };
          return labels[state];
        },
      });
      const objectUrl = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `repository-watcher-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
      notifyToast("success", t("operations.exported"), t("operations.checkedUpdateResult", { updated: selectedRepositories.length, current: 0 }));
    } catch (error) {
      notifyToast("error", t("operations.couldNotExport"), error instanceof Error ? error.message : String(error));
    }
  };

  const removeSelectedRepositories = async () => {
    if (selectedRepositories.length === 0 || bulkBusy) return;
    const confirmed = window.confirm(t("operations.bulkRemoveConfirm", { count: selectedRepositories.length }));
    if (!confirmed) return;

    const removedIds: string[] = [];
    const failures: string[] = [];
    setBulkStatus(t("table.remove"));
    try {
      for (const repository of selectedRepositories) {
        try {
          await removeRepositoryRecord(repository.id);
          removedIds.push(repository.id);
          if (selectedRepository?.id === repository.id) setSelectedRepository(null);
        } catch (error) {
          failures.push(`${repository.full_name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      await refreshData();
      setSelectedRepositoryIds((current) => current.filter((id) => !removedIds.includes(id)));
      if (failures.length > 0) {
        const details = failures.slice(0, 3).join(", ");
        notifyToast("error", t("operations.partialRemoval"), `${t("operations.couldNotRemove")}: ${details}${failures.length > 3 ? ` ${failures.length - 3}` : ""}`);
      } else {
        notifyToast("success", t("operations.entriesRemoved"), t("toast.filesPreserved"));
      }
    } catch (error) {
      notifyToast("error", t("operations.couldNotRemove"), error instanceof Error ? error.message : String(error));
    } finally {
      setBulkStatus(null);
    }
  };

  const updateSelectedSafely = async () => {
    if (selectedRepositories.length === 0 || bulkBusy || syncing) return;
    setBulkStatus(t("operations.checkingSafety"));

    try {
      const checks = await mapWithConcurrency(selectedRepositories, 3, async (repository) => {
        if (!repository.local_path) {
          return { repository, status: null, error: t("errors.missingLocalClone") };
        }
        try {
          const status = await native.fetchRepository(repository.local_path, token);
          const checkedAt = new Date().toISOString();
          const refreshed: Repository = {
            ...repository,
            branch: status.branch,
            local_commit: status.localCommit ?? repository.local_commit,
            remote_commit: status.remoteCommit ?? repository.remote_commit,
            ahead: status.ahead,
            behind: status.behind,
            working_tree_changes: status.workingTreeChanges,
            last_checked_at: checkedAt,
            last_error: null,
          };
          await updateRepositoryRecord(refreshed);
          return { repository: refreshed, status, error: null };
        } catch (error) {
          return {
            repository,
            status: null,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      });

      await refreshData();
      const safe = checks.filter((check) => check.status !== null && isSafeToUpdate(check.status));
      const withLocalChanges = checks.filter((check) => (check.status?.behind ?? 0) > 0 && (check.status?.workingTreeChanges ?? 0) > 0);
      const withLocalCommits = checks.filter((check) => (check.status?.behind ?? 0) > 0 && (check.status?.ahead ?? 0) > 0);
      const alreadyCurrent = checks.filter((check) => check.status !== null && check.status.behind === 0);
      const notDownloaded = checks.filter((check) => !check.repository.local_path);
      const failedChecks = checks.filter((check) => Boolean(check.error) && Boolean(check.repository.local_path));

      const summaryLines = [
        t("operations.safetySummary"),
        t("operations.selectedCount", { count: checks.length }),
        t("operations.safeCount", { count: safe.length }),
        t("operations.localChanges", { count: withLocalChanges.length }),
        t("operations.localCommits", { count: withLocalCommits.length }),
        t("operations.alreadyCurrent", { count: alreadyCurrent.length }),
        t("operations.noClone", { count: notDownloaded.length }),
        t("operations.checkFailed", { count: failedChecks.length }),
      ];
      const allBlockedDetails = checks.flatMap((check) => {
        const status = check.status;
        if (!status || status.behind === 0 || (status.workingTreeChanges === 0 && status.ahead === 0)) return [];
        const reasons = [
          status.workingTreeChanges > 0 ? t("errors.localChangesDetail", { count: status.workingTreeChanges }) : "",
          status.ahead > 0 ? t("errors.localCommitsDetail", { count: status.ahead }) : "",
        ].filter(Boolean);
        return [`- ${check.repository.full_name}: ${reasons.join("; ")}`];
      });
      const allVerificationDetails = checks
        .filter((check) => check.error && check.repository.local_path)
        .map((check) => `- ${check.repository.full_name}: ${check.error}`);
      const blockedDetails = allBlockedDetails.slice(0, 8);
      const verificationDetails = allVerificationDetails.slice(0, 5);
      if (blockedDetails.length > 0) summaryLines.push("", ...blockedDetails);
      if (verificationDetails.length > 0) summaryLines.push("", t("operations.verificationFailures"), ...verificationDetails);
      if (allBlockedDetails.length > blockedDetails.length || allVerificationDetails.length > verificationDetails.length) {
        summaryLines.push(t("operations.limitedDetails"));
      }
      const summary = summaryLines.join("\n");

      if (safe.length === 0) {
        window.alert(`${summary}\n\n${t("operations.noUpdatesWillBeMade")}`);
        notifyToast("info", t("operations.noSafe"), t("app.preserving"));
        return;
      }
      if (!window.confirm(`${summary}\n\n${t("operations.confirmSafeUpdates", { count: safe.length })}`)) return;

      let updatedCount = 0;
      let alreadyCurrentCount = 0;
      const updateFailures: string[] = [];
      for (let index = 0; index < safe.length; index += 1) {
        const check = safe[index];
        setBulkStatus(t("operations.updating", { current: index + 1, total: safe.length, name: check.repository.full_name }));
        try {
          const result = await applyRepositoryUpdate(check.repository, false);
          if (result.updated) updatedCount += 1;
          else alreadyCurrentCount += 1;
        } catch (error) {
          updateFailures.push(`${check.repository.full_name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      await refreshData();
      if (updateFailures.length > 0) {
        const otherFailures = updateFailures.length > 3 ? ` e mais ${updateFailures.length - 3}` : "";
        notifyToast("error", t("operations.updateBatchPartial"), `${t("operations.checkedUpdateResult", { updated: updatedCount, current: alreadyCurrentCount })} ${t("operations.failedLabel")} ${updateFailures.slice(0, 3).join("; ")}${otherFailures}`);
      } else {
        notifyToast("success", t("operations.updateBatchDone"), t("operations.checkedUpdateResult", { updated: updatedCount, current: alreadyCurrentCount }));
      }
    } catch (error) {
      notifyToast("error", t("operations.selectedUpdateFailed"), error instanceof Error ? error.message : String(error));
    } finally {
      setBulkStatus(null);
    }
  };

  const handleSaveDirectory = async (value: string) => {
    await setSetting("download_directory", value);
    setDirectory(value);
  };

  const handleSaveToken = async (value: string | null) => {
    await native.setGithubToken(value);
    setToken(value);
  };

  const openRepositoryFolder = async (repository: Repository) => {
    if (!repository.local_path) return;
    try { await native.openPath(repository.local_path); }
    catch (error) { notifyToast("error", t("toast.openFolderFailed"), String(error)); }
  };

  const openRepositoryGithub = async (repository: Repository) => {
    try { await native.openUrl(repository.html_url); }
    catch (error) { notifyToast("error", t("toast.openGithubFailed"), String(error)); }
  };

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  const page = { title: t(`nav.${pageTitleKeys[view]}`), subtitle: t(`pages.${pageTitleKeys[view]}`) };

  const changeLanguage = (nextLanguage: AppLanguage) => {
    setLanguage(nextLanguage);
    document.documentElement.lang = nextLanguage;
    void i18n.changeLanguage(nextLanguage);
  };

  const saveLanguage = (nextLanguage: AppLanguage) => setSetting(LANGUAGE_SETTING_KEY, nextLanguage);

  if (!ready) return <div className="boot-screen"><div className="boot-logo"><Github size={30} /></div><div className="boot-title">Repository Watcher</div><div className="boot-subtitle"><LoaderCircle className="spin" size={15} /> {t("app.booting")}</div></div>;

  return (
    <div className="app-shell">
      <Sidebar active={view} onChange={setView} updateCount={updateCount} repositoryCount={repositories.length} />
      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>{t("app.workspace")}</span><ChevronRight size={14} /><strong>{page.title}</strong></div>
          <div className="topbar-actions">
            <div className="global-search"><Search size={15} /><input ref={searchInputRef} placeholder={t("app.search")} value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>Ctrl K</kbd></div>
            <button className="icon-button topbar-help" title={t("app.help")} onClick={() => notifyToast("info", t("app.help"), t("app.helpMessage"))}><CircleHelp size={17} /></button>
            <button className="button-secondary sync-button" onClick={() => void runSync(true)} disabled={syncing || Boolean(bulkBusy)}><RefreshCw size={15} className={syncing ? "spin" : ""} /> <span>{syncing ? t("app.syncing") : t("app.sync")}</span></button>
            <button className="button-primary add-button" onClick={() => setAddOpen(true)}><Plus size={16} /> {t("app.add")}</button>
          </div>
        </header>

        <div className="page-content">
          {view !== "settings" && <div className="page-heading">
            <div><div className="eyebrow">REPOSITORY WATCHER / WORKSPACE</div><h1>{page.title}</h1><p>{page.subtitle}</p></div>
            <div className="sync-meta">
              <span><span className="online-dot" /> {t("app.lastCheck")} <strong>{formatDate(lastSync, i18n.language)}</strong></span>
              <span><Clock3 size={12} /> {t("app.nextAutomatic")} <strong>{nextAutoSyncAt ? formatDate(new Date(nextAutoSyncAt).toISOString(), i18n.language) : "—"}</strong></span>
            </div>
          </div>}

          {(syncing || syncFailures.length > 0) && <SyncStatus
            syncing={syncing}
            cancelRequested={cancelRequested}
            progress={syncProgress}
            failures={syncFailures}
            onCancel={cancelSync}
            onRetry={retrySyncFailures}
          />}

          {(view === "repositories" || view === "updates") && <div className="repository-controls" aria-label={t("app.filters")}>
            <div className="repository-control-fields">
              {view === "repositories" ? <label className="repository-select-control" htmlFor="repository-status-filter">
                <span>{t("app.state")}</span>
                <select id="repository-status-filter" value={statusFilter} onChange={(event) => {
                  if (isRepositoryStatusFilter(event.target.value)) setStatusFilter(event.target.value);
                }}>
                  <option value="all">{t("app.all")}</option>
                  <option value="current">{t("app.updated")}</option>
                  <option value="pending">{t("app.pending")}</option>
                  <option value="paused">{t("app.paused")}</option>
                  <option value="error">{t("app.withError")}</option>
                  <option value="favorites">{t("app.favorites")}</option>
                </select>
              </label> : <span className="repository-filter-context">{t("app.filterUpdates")}</span>}
              <label className="repository-select-control" htmlFor="repository-sort">
                <span>{t("app.sortBy")}</span>
                <select id="repository-sort" value={repositorySort} onChange={(event) => {
                  if (isRepositorySort(event.target.value)) setRepositorySort(event.target.value);
                }}>
                  <option value="name">{t("app.name")}</option>
                  <option value="size">{t("app.size")}</option>
                  <option value="checked">{t("app.checked")}</option>
                  <option value="version">{t("app.version")}</option>
                </select>
              </label>
              <label className="repository-group-control">
                <input type="checkbox" checked={groupByOwner} onChange={(event) => setGroupByOwner(event.target.checked)} />
                <span>{t("app.group")}</span>
              </label>
            </div>
            <div className="repository-control-summary">
              <span>{t("app.results", { count: filteredRepositories.length })}</span>
              {(search.trim() || (view === "repositories" && statusFilter !== "all")) && <button className="bulk-clear-button" onClick={() => {
                setSearch("");
                setStatusFilter("all");
              }}>{t("app.clearFilters")}</button>}
            </div>
          </div>}

          {canSelectRepositories && selectedRepositories.length > 0 && <div className="bulk-toolbar" aria-label={t("app.clearSelection")}>
            <div className="bulk-selection-summary">
              <strong>{t("app.selected", { count: selectedRepositories.length })}</strong>
              {bulkBusy && <span><LoaderCircle className="spin" size={13} /> {bulkBusy}</span>}
            </div>
            <div className="bulk-toolbar-actions">
              <button className="button-secondary compact" onClick={syncSelectedRepositories} disabled={Boolean(bulkBusy) || syncing}><RefreshCw size={13} /> {t("app.syncSelected")}</button>
              <button className="button-secondary compact" onClick={() => void toggleSelectedMonitoring()} disabled={Boolean(bulkBusy) || syncing}>
                {selectedRepositories.some((repository) => repository.monitoring_enabled) ? <Pause size={13} /> : <Play size={13} />}
                {selectedRepositories.some((repository) => repository.monitoring_enabled) ? t("app.pause") : t("app.resume")}
              </button>
              <button className="button-secondary compact" onClick={() => void updateSelectedSafely()} disabled={Boolean(bulkBusy) || syncing}><RefreshCw size={13} /> {t("app.updateSafe")}</button>
              <button className="button-secondary compact" onClick={exportSelectedRepositories} disabled={Boolean(bulkBusy) || syncing}><ArrowDownToLine size={13} /> {t("app.exportCsv")}</button>
              <button className="button-secondary compact bulk-danger" onClick={() => void removeSelectedRepositories()} disabled={Boolean(bulkBusy) || syncing}><Trash2 size={13} /> {t("app.remove")}</button>
              <button className="bulk-clear-button" onClick={() => setSelectedRepositoryIds([])} disabled={Boolean(bulkBusy)}>{t("app.clearSelection")}</button>
            </div>
          </div>}

          {view === "overview" && <>
            <div className="dashboard-welcome">
              <div className="dashboard-welcome-copy">
                <span className="welcome-mark"><Github size={18} /></span>
                <div><h2>{t("dashboard.welcome")}</h2><p>{t("dashboard.welcomeCopy")}</p></div>
              </div>
              <div className="welcome-status"><span className="online-dot" /><div><strong>{syncing ? t("app.syncing") : t("dashboard.monitoringActive")}</strong><small>{t("dashboard.lastSynced", { date: formatDate(lastSync, i18n.language) })}</small></div><button className="button-primary" onClick={() => void runSync(true)} disabled={syncing || Boolean(bulkBusy)}><RefreshCw size={14} className={syncing ? "spin" : ""} /> {t("app.sync")}</button></div>
            </div>

            <div className="dashboard-section-heading"><div><h2>{t("dashboard.overview")}</h2><span>{t("dashboard.liveSummary")}</span></div><button className="text-link" onClick={() => setView("repositories")}>{t("app.viewAll")} <ArrowUpRight size={14} /></button></div>
            <div className="stats-grid dashboard-stats">
              <StatCard label={t("app.repositories")} value={repositories.length} hint={t("dashboard.cloned", {count: downloadedRepositories.length})} icon={<Github size={17} />} tone="blue" />
              <StatCard label={t("app.updates")} value={updateCount} hint={t("dashboard.readyToReview")} icon={<GitPullRequest size={17} />} tone={updateCount ? "yellow" : "green"} />
              <StatCard label={t("app.monitoring")} value={monitoringCount} hint={t("dashboard.repositoriesWatched")} icon={<GitBranch size={17} />} tone="green" />
              <StatCard label={t("app.usedSpace")} value={formatBytes(totalStorage, i18n.language)} hint={t("app.localProjects")} icon={<HardDrive size={17} />} tone="neutral" />
            </div>

            <div className="dashboard-grid">
              <section className="content-panel dashboard-repositories">
                <div className="panel-header"><div><h2>{t("app.yourRepos")}</h2><p>{t("dashboard.repositorySnapshot")}</p></div><button className="text-link" onClick={() => setView("repositories")}>{t("app.viewAll")} <ArrowUpRight size={14} /></button></div>
                {repositories.length === 0 ? <RepositoryTable repositories={[]} onOpen={setSelectedRepository} onOpenFolder={openRepositoryFolder} onOpenGithub={openRepositoryGithub} onToggleMonitoring={handleToggleMonitoring} onUpdate={handleUpdate} onRemove={handleRemove} onToggleFavorite={handleToggleFavorite} /> : <div className="dashboard-repo-list">{filteredRepositories.slice(0, 6).map((repository) => {
                  const state = getUpdateState(repository);
                  return <div className="dashboard-repo-row" key={repository.id}>
                    <button className="dashboard-repo-identity" onClick={() => setSelectedRepository(repository)}><span className="dashboard-repo-avatar">{repository.avatar_url ? <img src={repository.avatar_url} alt="" /> : <Github size={17} />}</span><span className="dashboard-repo-name"><strong>{repository.name}</strong><small>{repository.owner} <span>·</span> {repository.default_branch}</small></span></button>
                    <span className={`dashboard-state ${state}`}><i />{state === "current" ? t("table.current") : state === "update" ? t("table.newVersion") : state === "commits" ? t("table.pendingCommits", {count: repository.behind}) : state === "error" ? t("table.syncError") : state === "paused" ? t("table.paused") : t("table.notDownloaded")}</span>
                    <span className="dashboard-repo-version">{repository.remote_version || (repository.behind ? `${repository.behind} ${t("dashboard.commits")}` : t("dashboard.noRelease"))}</span>
                    <button className="icon-button small dashboard-open" title={t("table.details")} onClick={() => setSelectedRepository(repository)}><ChevronRight size={15} /></button>
                  </div>;
                })}</div>}
                <button className="dashboard-add-row" onClick={() => setAddOpen(true)}><span><Plus size={15} /></span>{t("dashboard.addAnother")}</button>
              </section>

              <div className="dashboard-side-column">
                <section className="content-panel monitoring-panel"><div className="dashboard-panel-heading"><span className="dashboard-panel-icon"><GitBranch size={16} /></span><h2>{t("dashboard.monitoringHealth")}</h2><span className="health-indicator"><i />{healthyCount}/{monitoringCount}</span></div><p>{t("dashboard.monitoringDescription")}</p><div className="health-track"><span style={{width: `${monitoringCount ? healthyCount / monitoringCount * 100 : 0}%`}} /></div><div className="health-caption"><span>{t("dashboard.repositoriesHealthy")}</span><strong>{monitoringCount ? Math.round(healthyCount / monitoringCount * 100) : 0}%</strong></div></section>
                <section className="content-panel activity-panel dashboard-activity"><div className="panel-header"><div><h2>{t("app.recentActivity")}</h2><p>{t("dashboard.upstreamChanges")}</p></div><button className="icon-button small" title={t("app.fullHistory")} onClick={() => setView("history")}><ArrowUpRight size={15} /></button></div>
                  {dashboardEvents.length === 0 ? <div className="dashboard-activity-empty"><span><GitCommitHorizontal size={16} /></span><div><strong>{t("dashboard.allQuiet")}</strong><small>{t("app.eventHint")}</small></div></div> : <div className="dashboard-event-list">{dashboardEvents.map((event) => <button className="dashboard-event-row" key={event.id} onClick={() => {
                    const repository = repositories.find((item) => item.id === event.repo_id);
                    if (repository) setSelectedRepository(repository);
                    else setView("history");
                  }}><span className={`dashboard-event-icon ${event.event_type}`}>{event.event_type === "release" ? <Download size={14} /> : event.event_type === "error" ? <AlertCircle size={14} /> : <GitCommitHorizontal size={14} />}</span><span className="dashboard-event-copy"><strong>{event.full_name}</strong><small>{getRepositoryEventTitle(event, i18n.language)}</small></span><span className="dashboard-event-time">{formatDate(event.detected_at, i18n.language)}</span></button>)}</div>}
                </section>
              </div>
            </div>
          </>}

          {view === "repositories" && <section className="content-panel full-panel">
                <div className="panel-header"><div><h2>{t("app.allRepos")}</h2><p>{t("app.projectsInWorkspace", { count: filteredRepositories.length })}</p></div><div className="panel-header-actions"><span className="panel-count">{repositories.length} {t("app.repositories")}</span><button className="button-primary compact" onClick={() => setAddOpen(true)}><Plus size={14} /> {t("app.add")}</button></div></div>
            <RepositoryTable
              repositories={filteredRepositories}
              onOpen={setSelectedRepository}
              onOpenFolder={openRepositoryFolder}
              onOpenGithub={openRepositoryGithub}
              onToggleMonitoring={handleToggleMonitoring}
              onUpdate={handleUpdate}
              onRemove={handleRemove}
              onToggleFavorite={handleToggleFavorite}
              selectable
              groupByOwner={groupByOwner}
              selectedIds={selectedRepositoryIds}
              onToggleSelection={toggleRepositorySelection}
              onSelectAll={toggleVisibleSelection}
            />
          </section>}

          {view === "updates" && <section className="content-panel full-panel">
            <div className="panel-header"><div><h2>{t("app.availableUpdates")}</h2><p>{t("app.pendingProjects")}</p></div><span className="panel-count warning-count">{filteredRepositories.length} {t("app.pending")}</span></div>
            {filteredRepositories.length ? <RepositoryTable
              repositories={filteredRepositories}
              onOpen={setSelectedRepository}
              onOpenFolder={openRepositoryFolder}
              onOpenGithub={openRepositoryGithub}
              onToggleMonitoring={handleToggleMonitoring}
              onUpdate={handleUpdate}
              onRemove={handleRemove}
              onToggleFavorite={handleToggleFavorite}
              selectable
              groupByOwner={groupByOwner}
              selectedIds={selectedRepositoryIds}
              onToggleSelection={toggleRepositorySelection}
              onSelectAll={toggleVisibleSelection}
            /> : <EmptyPanel title={t("app.upToDate")} message={t("app.noUpdates")} icon={<CheckCircle2 size={24} />} />}
          </section>}

          {view === "downloads" && <>
            <div className="storage-overview">
              <div className="storage-total"><div className="storage-icon"><Database size={20} /></div><div><span>{t("app.totalStorage")}</span><strong>{formatBytes(totalStorage, i18n.language)}</strong><small>{t("app.downloadedRepos", { count: downloadedRepositories.length })}</small></div></div>
              <div className="storage-path"><span>{t("app.defaultDownload")}</span><div><FolderOpen size={15} /><strong title={directory}>{directory}</strong></div><button className="text-link" onClick={() => setView("settings")}>{t("app.changeDirectory")} <ArrowUpRight size={13} /></button></div>
            </div>
            <section className="content-panel full-panel"><div className="panel-header"><div><h2>{t("app.storedProjects")}</h2><p>{t("app.sizeIncludesGit")}</p></div><span className="panel-count">{downloadedRepositories.length} {t("nav.downloads")}</span></div>
              {filteredRepositories.length ? <RepositoryTable repositories={filteredRepositories} onOpen={setSelectedRepository} onOpenFolder={openRepositoryFolder} onOpenGithub={openRepositoryGithub} onToggleMonitoring={handleToggleMonitoring} onUpdate={handleUpdate} onRemove={handleRemove} onToggleFavorite={handleToggleFavorite} /> : <EmptyPanel title={t("app.noDownloads")} message={t("app.cloneHint")} icon={<Download size={24} />} />}
            </section>
          </>}

          {view === "history" && <section className="content-panel full-panel">
            <div className="panel-header"><div><h2>{t("app.historyEvents")}</h2><p>{t("app.localEvents")}</p></div><span className="panel-count">{events.length} {t("app.historyEvents")}</span></div>
            {events.length === 0 ? (
              <EmptyPanel title={t("app.noEvents")} message={t("app.eventHint")} icon={<Clock3 size={24} />} />
            ) : (
              <div className="history-list">
                {events.map((event) => {
                  const body = getRepositoryEventBody(event, i18n.language);
                  return (
                    <div className="history-row" key={event.id}>
                      <div className={`history-icon ${event.event_type}`}>
                        {event.event_type === "release" ? <Download size={16} /> : event.event_type === "error" ? <AlertCircle size={16} /> : <GitHubEventIcon />}
                      </div>
                      <div className="history-main">
                        <strong>{getRepositoryEventTitle(event, i18n.language)}</strong>
                        <span>{event.full_name}</span>
                        {body && <p>{body}</p>}
                        <small>{formatDate(event.detected_at, i18n.language)}{event.published_at ? ` · ${formatDate(event.published_at, i18n.language)}` : ""}</small>
                      </div>
                      {event.url && <button className="icon-button" title={t("table.details")} onClick={() => native.openUrl(event.url!)}><ExternalLink size={15} /></button>}
                    </div>
                  );
                })}
              </div>
            )}
          </section>}

          {view === "settings" && <SettingsPanel directory={directory} token={token} language={language} onChangeLanguage={changeLanguage} onSaveLanguage={saveLanguage} onSaveDirectory={handleSaveDirectory} onSaveToken={handleSaveToken} />}

          <footer className="page-footer"><span>Repository Watcher <b>v0.1.0</b></span><span><span className="online-dot" /> {t("app.sqlite")}</span><button onClick={() => native.openUrl("https://github.com")}>{t("app.source")} <ExternalLink size={12} /></button></footer>
        </div>
      </main>

      <AddRepositoryModal open={addOpen} defaultDirectory={directory} onClose={() => setAddOpen(false)} onAdd={handleAddRepository} />
      <RepositoryDetailsModal repository={selectedRepository} token={token} onClose={() => setSelectedRepository(null)} onOpenFolder={openRepositoryFolder} onOpenGithub={openRepositoryGithub} onUpdate={handleUpdate} />
      <Toasts items={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
      {adding && <div className="operation-overlay"><div><LoaderCircle className="spin" size={22} /><strong>{t("app.adding")}</strong><span>{t("app.preparing")}</span></div></div>}
      {bulkBusy && <div className="operation-overlay"><div><LoaderCircle className="spin" size={22} /><strong>{bulkBusy}</strong><span>{t("app.preserving")}</span></div></div>}
    </div>
  );
}

function GitHubEventIcon() {
  return <Github size={16} />;
}
