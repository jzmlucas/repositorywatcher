import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { AlertCircle, ArrowDownToLine, Folder, Github, Link2, LoaderCircle, X } from "lucide-react";
import { native } from "../lib/native";
import { useTranslation } from "react-i18next";
import { DownloadDirectoryRequiredError, RepositoryAlreadyRegisteredError } from "../lib/repository-service";

type Props = {
  open: boolean;
  defaultDirectory: string;
  onClose: () => void;
  onAdd: (input: { url: string; download: boolean; downloadDirectory: string }) => Promise<void>;
};

export function AddRepositoryModal({ open, defaultDirectory, onClose, onAdd }: Props) {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const [directory, setDirectory] = useState(defaultDirectory);
  const [download, setDownload] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setDirectory(defaultDirectory);
      setError("");
    }
  }, [open, defaultDirectory]);

  if (!open) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!/^https:\/\/(www\.)?github\.com\//i.test(url.trim())) {
      setError(t("addModal.invalidUrl"));
      return;
    }
    if (download && !directory.trim()) {
      setError(t("addModal.missingFolder"));
      return;
    }
    setSubmitting(true);
    try {
      await onAdd({ url: url.trim(), download, downloadDirectory: directory });
      setUrl("");
      setError("");
      onClose();
    } catch (cause) {
      if (cause instanceof RepositoryAlreadyRegisteredError) {
        setError(t("errors.repositoryAlreadyRegistered", { name: cause.fullName }));
      } else if (cause instanceof DownloadDirectoryRequiredError) {
        setError(t("addModal.missingFolder"));
      } else {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const chooseDirectory = async () => {
    const selected = await native.chooseDirectory(directory || undefined);
    if (selected) setDirectory(selected);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal-card add-modal">
        <div className="modal-header">
          <div className="modal-heading-icon"><Github size={20} /></div>
          <div className="flex-1">
            <h2>{t("addModal.title")}</h2>
            <p>{t("addModal.description")}</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label={t("common.close")}><X size={18} /></button>
        </div>
        <form onSubmit={submit}>
          <label className="field-label" htmlFor="repo-url">{t("addModal.url")}</label>
          <div className="input-with-icon">
            <Link2 size={16} />
            <input id="repo-url" autoFocus placeholder="https://github.com/owner/repository" value={url} onChange={(event) => setUrl(event.target.value)} />
          </div>
          <div className="field-help">{t("addModal.urlHelp")}</div>

          <div className="download-option">
            <label className="checkbox-line">
              <input type="checkbox" checked={download} onChange={(event) => setDownload(event.target.checked)} />
              <span className="checkbox-custom" />
              <span>
                <strong>{t("addModal.clone")}</strong>
                <small>{t("addModal.cloneHelp")}</small>
              </span>
            </label>
          </div>

          {download && <>
            <label className="field-label" htmlFor="repo-directory">{t("addModal.destination")}</label>
            <div className="directory-picker">
              <Folder size={16} />
              <span title={directory}>{directory || t("settings.selectFolder")}</span>
              <button type="button" className="button-secondary compact" onClick={chooseDirectory}>{t("common.choose")}</button>
            </div>
            <div className="field-help">{t("addModal.destinationHelp")}</div>
          </>}

          {error && <div className="form-error"><AlertCircle size={16} />{error}</div>}
          <div className="modal-footer">
            <button type="button" className="button-secondary" onClick={onClose} disabled={submitting}>{t("common.cancel")}</button>
            <button type="submit" className="button-primary" disabled={submitting || !url.trim()}>
              {submitting ? <><LoaderCircle className="spin" size={16} /> {t("addModal.connecting")}</> : <><ArrowDownToLine size={16} /> {t("common.add")}</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
