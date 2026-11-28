import { useEffect, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  ExternalLink,
  FileCode2,
  FolderOpen,
  GitCommitHorizontal,
  GitPullRequest,
  LoaderCircle,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import { formatBytes, formatDate, shortSha } from "../lib/format";
import { native } from "../lib/native";
import type { CommitSummary, GitStatus, ReleaseInfo, Repository } from "../types";
import { useTranslation } from "react-i18next";

type Props = {
  repository: Repository | null;
  token: string | null;
  onClose: () => void;
  onOpenFolder: (repository: Repository) => void;
  onOpenGithub: (repository: Repository) => void;
  onUpdate: (repository: Repository) => Promise<void>;
};

export function RepositoryDetailsModal({ repository, token, onClose, onOpenFolder, onOpenGithub, onUpdate }: Props) {
  const { t, i18n } = useTranslation();
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!repository) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    Promise.all([
      native.getLatestRelease(repository.owner, repository.name, token),
      repository.local_path ? native.fetchRepository(repository.local_path, token) : Promise.resolve(null),
    ]).then(([nextRelease, nextStatus]) => {
      if (cancelled) return;
      setRelease(nextRelease);
      setGitStatus(nextStatus);
    }).catch((cause) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [repository?.id, token]);

  if (!repository) return null;

  const pendingCommits: CommitSummary[] = gitStatus?.pendingCommits ?? [];
  const runUpdate = async () => {
    setUpdating(true);
    try { await onUpdate(repository); }
    finally { setUpdating(false); }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal-card details-modal">
        <div className="modal-header">
          <div className="repo-avatar details-avatar">{repository.avatar_url ? <img src={repository.avatar_url} alt="" /> : <FileCode2 size={19} />}</div>
          <div className="flex-1 min-w-0">
            <h2>{repository.full_name}</h2>
            <p>{repository.description || t("table.noDescription")}</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label={t("common.close")}><X size={18} /></button>
        </div>

        <div className="details-toolbar">
          <button className="button-secondary compact" onClick={() => onOpenGithub(repository)}><ExternalLink size={14} /> GitHub</button>
          {repository.local_path && <button className="button-secondary compact" onClick={() => onOpenFolder(repository)}><FolderOpen size={14} /> {t("table.openFolder")}</button>}
          {repository.local_path && (repository.behind > 0 || (gitStatus?.behind ?? 0) > 0) && <button className="button-primary compact" onClick={runUpdate} disabled={updating || (gitStatus?.workingTreeChanges ?? repository.working_tree_changes) > 0 || (gitStatus?.ahead ?? repository.ahead) > 0}>{updating ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />} {t("app.updateSafe")}</button>}
        </div>

        <div className="details-grid">
          <div className="detail-metric"><span>{t("details.local")}</span><strong>{repository.local_version || shortSha(gitStatus?.localCommit ?? repository.local_commit)}</strong></div>
          <div className="detail-metric"><span>{t("details.remote")}</span><strong className="remote-value">{release?.tagName || repository.remote_version || shortSha(gitStatus?.remoteCommit ?? repository.remote_commit)}</strong></div>
          <div className="detail-metric"><span>{t("details.branch")}</span><strong>{gitStatus?.branch || repository.branch}</strong></div>
          <div className="detail-metric"><span>{t("details.space")}</span><strong>{formatBytes(repository.size_bytes, i18n.language)}</strong></div>
        </div>

        {repository.local_path && <div className="local-path-row"><FolderOpen size={15} /><span title={repository.local_path}>{repository.local_path}</span></div>}
        {error && <div className="form-error"><ShieldAlert size={15} />{error}</div>}
        {loading && <div className="loading-inline"><LoaderCircle className="spin" size={16} /> {t("details.loading")}</div>}

        {gitStatus && <section className="details-section">
          <div className="details-section-heading"><GitCommitHorizontal size={17} /><h3>{t("details.comparison")}</h3></div>
          <div className="commit-summary-row">
            <span><b>{gitStatus.behind}</b> {t("details.behind")}</span>
            <span><b>{gitStatus.ahead}</b> {t("details.ahead")}</span>
            <span><b>{gitStatus.workingTreeChanges}</b> {t("details.changes")}</span>
          </div>
          {gitStatus.workingTreeChanges > 0 && <div className="warning-note"><ShieldAlert size={15} /> {t("details.protected")}</div>}
          {gitStatus.ahead > 0 && <div className="warning-note"><ShieldAlert size={15} /> {t("details.diverged")}</div>}
          {pendingCommits.length > 0 ? <div className="commit-list">
            {pendingCommits.slice(0, 12).map((commit) => <div className="commit-row" key={commit.sha}>
              <div className="commit-icon"><GitCommitHorizontal size={15} /></div>
              <div className="commit-text"><strong>{commit.message.split("\n")[0]}</strong><span>{commit.author} · {new Date(commit.timestamp * 1000).toLocaleDateString(i18n.language)}</span></div>
              <code>{commit.shortSha}</code>
            </div>)}
          </div> : <div className="subtle-empty">{t("details.noPending")}</div>}
        </section>}

        {release && <section className="details-section">
          <div className="details-section-heading"><ArrowUpRight size={17} /><h3>{t("details.lastRelease")} · {release.tagName}</h3><button className="text-link" onClick={() => native.openUrl(release.htmlUrl)}>{t("details.viewRelease")} <ExternalLink size={12} /></button></div>
          <div className="release-copy">{release.body?.trim() || t("details.noNotes")}</div>
          {release.assets.length > 0 && <div className="asset-list">
            {release.assets.map((asset) => <button className="asset-row" key={asset.name} onClick={() => native.openUrl(asset.browserDownloadUrl)}>
              <ArrowDownToLine size={15} /><span>{asset.name}</span><small>{formatBytes(asset.size, i18n.language)}</small><ExternalLink size={13} />
            </button>)}
          </div>}
        </section>}

        <div className="details-footer"><span>{t("details.lastCheck")}: {formatDate(repository.last_checked_at, i18n.language)}</span><span><GitPullRequest size={13} /> {repository.default_branch}</span></div>
      </div>
    </div>
  );
}
