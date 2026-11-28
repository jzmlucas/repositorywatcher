import {
  ArrowUpRight,
  Ellipsis,
  ExternalLink,
  FolderOpen,
  GitBranch,
  Pause,
  Play,
  RefreshCw,
  Star,
  Trash2,
} from "lucide-react";
import { formatBytes, formatDate, getNewVersionLabel, getUpdateState, shortSha } from "../lib/format";
import type { Repository } from "../types";
import { useTranslation } from "react-i18next";

type Props = {
  repositories: Repository[];
  onOpen: (repository: Repository) => void;
  onOpenFolder: (repository: Repository) => void;
  onOpenGithub: (repository: Repository) => void;
  onToggleMonitoring: (repository: Repository) => void;
  onUpdate: (repository: Repository) => void;
  onRemove: (repository: Repository) => void;
  onToggleFavorite: (repository: Repository) => void;
  selectable?: boolean;
  selectedIds?: string[];
  onToggleSelection?: (id: string) => void;
  onSelectAll?: (selected: boolean) => void;
  groupByOwner?: boolean;
};

function Status({ repository }: { repository: Repository }) {
  const { t } = useTranslation();
  const state = getUpdateState(repository);
  const labels = {
    paused: t("table.paused"),
    error: t("table.syncError"),
    "not-downloaded": t("table.notDownloaded"),
    update: t("table.newVersion"),
    commits: t("table.pendingCommits", { count: repository.behind }),
    current: t("table.current"),
  };
  return <span className={`status-pill ${state}`}><span className="status-dot" />{labels[state]}</span>;
}

export function RepositoryTable({
  repositories,
  onOpen,
  onOpenFolder,
  onOpenGithub,
  onToggleMonitoring,
  onUpdate,
  onRemove,
  onToggleFavorite,
  selectable = false,
  selectedIds = [],
  onToggleSelection,
  onSelectAll,
  groupByOwner = false,
}: Props) {
  const { t, i18n } = useTranslation();
  if (repositories.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-icon"><GitBranch size={24} /></div>
        <h3>{t("table.none")}</h3>
        <p>{t("table.addHint")}</p>
      </div>
    );
  }

  const selectedCount = repositories.filter((repository) => selectedIds.includes(repository.id)).length;
  const allSelected = selectedCount === repositories.length;
  const renderRepositoryRow = (repository: Repository) => (
    <tr key={repository.id} onDoubleClick={() => onOpen(repository)}>
      {selectable && <td className="selection-column">
        <input
          className="selection-checkbox"
          type="checkbox"
          checked={selectedIds.includes(repository.id)}
          aria-label={t("table.select", { name: repository.full_name })}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onChange={() => onToggleSelection?.(repository.id)}
        />
      </td>}
      <td>
        <div className="repo-cell-content">
          <button
            className={`favorite-toggle ${repository.is_favorite === 1 ? "active" : ""}`}
            type="button"
            title={repository.is_favorite === 1 ? t("table.removeFavorite") : t("table.pinFavorite")}
            aria-label={repository.is_favorite === 1 ? `${t("table.removeFavorite")}: ${repository.full_name}` : `${t("table.pinFavorite")}: ${repository.full_name}`}
            aria-pressed={repository.is_favorite === 1}
            onClick={(event) => {
              event.stopPropagation();
              onToggleFavorite(repository);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
          ><Star size={15} fill={repository.is_favorite === 1 ? "currentColor" : "none"} /></button>
          <button className="repo-name-cell" onClick={() => onOpen(repository)}>
            <div className="repo-avatar">
              {repository.avatar_url ? <img src={repository.avatar_url} alt="" /> : <GitBranch size={17} />}
            </div>
            <div className="repo-name-wrap">
              <span className="repo-full-name">{repository.full_name}</span>
              <span className="repo-description">{repository.description || t("table.noDescription")}</span>
            </div>
            {repository.is_private === 1 && <span className="private-label">{t("table.private")}</span>}
          </button>
        </div>
      </td>
      <td>
        <span className="version-value">{repository.local_version || (repository.local_commit ? shortSha(repository.local_commit) : "—")}</span>
      </td>
      <td>
        <span className={`version-value ${getUpdateState(repository) === "update" ? "version-new" : ""}`}>{getNewVersionLabel(repository)}</span>
      </td>
      <td><span className="table-muted">{formatBytes(repository.size_bytes, i18n.language)}</span></td>
      <td><span className="table-muted">{formatDate(repository.last_checked_at, i18n.language)}</span></td>
      <td><Status repository={repository} /></td>
      <td>
        <div className="row-actions">
          {repository.local_path && <button className="icon-button small" title={t("table.openFolder")} onClick={() => onOpenFolder(repository)}><FolderOpen size={15} /></button>}
          {getUpdateState(repository) === "commits" && <button className="icon-button small update-action" title={t("table.newVersion")} onClick={() => onUpdate(repository)}><RefreshCw size={15} /></button>}
          <div className="dropdown-wrap">
            <details className="action-menu">
              <summary className="icon-button small" title={t("table.actions")}><Ellipsis size={16} /></summary>
              <div className="action-menu-popover">
                <button onClick={() => onOpen(repository)}><ArrowUpRight size={14} /> {t("table.details")}</button>
                <button onClick={() => onOpenGithub(repository)}><ExternalLink size={14} /> {t("table.openGithub")}</button>
                {repository.local_path && <button onClick={() => onOpenFolder(repository)}><FolderOpen size={14} /> {t("table.openFolder")}</button>}
                <button onClick={() => onToggleMonitoring(repository)}>{repository.monitoring_enabled ? <Pause size={14} /> : <Play size={14} />}{repository.monitoring_enabled ? t("table.pause") : t("table.resume")}</button>
                <button className="danger-menu-item" onClick={() => onRemove(repository)}><Trash2 size={14} /> {t("table.remove")}</button>
              </div>
            </details>
          </div>
        </div>
      </td>
    </tr>
  );
  const ownerGroups = new Map<string, Repository[]>();
  if (groupByOwner) {
    for (const repository of repositories) {
      const ownerRepositories = ownerGroups.get(repository.owner) ?? [];
      ownerRepositories.push(repository);
      ownerGroups.set(repository.owner, ownerRepositories);
    }
  }
  const tableRows = groupByOwner
    ? Array.from(ownerGroups.entries())
      .sort(([left], [right]) => left.localeCompare(right, "pt-BR", { sensitivity: "base" }))
      .flatMap(([owner, ownerRepositories]) => [
        <tr className="owner-group-row" key={`owner-${owner}`}>
          <td colSpan={selectable ? 8 : 7}><strong>{owner}</strong><span>{t("table.ownerCount", { count: ownerRepositories.length })}</span></td>
        </tr>,
        ...ownerRepositories.map(renderRepositoryRow),
      ])
    : repositories.map(renderRepositoryRow);

  return (
    <div className="table-scroll">
      <table className="repo-table">
        <thead>
          <tr>
            {selectable && <th className="selection-column">
              <input
                className="selection-checkbox"
                type="checkbox"
                checked={allSelected}
                aria-label={t("table.selectAll")}
                aria-checked={selectedCount > 0 && !allSelected ? "mixed" : allSelected}
                onChange={(event) => onSelectAll?.(event.target.checked)}
              />
            </th>}
            <th>{t("table.repo")}</th>
            <th>{t("table.localVersion")}</th>
            <th>{t("table.remoteVersion")}</th>
            <th>{t("table.size")}</th>
            <th>{t("table.lastChecked")}</th>
            <th>{t("table.status")}</th>
            <th aria-label={t("table.actions")} />
          </tr>
        </thead>
        <tbody>{tableRows}</tbody>
      </table>
    </div>
  );
}
