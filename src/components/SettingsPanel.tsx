import { useEffect, useState } from "react";
import { Check, Folder, LoaderCircle, MonitorCog, ShieldCheck, Trash2, Github, ExternalLink } from "lucide-react";
import { enable, disable, isEnabled } from "@tauri-apps/plugin-autostart";
import { native } from "../lib/native";
import { useTranslation } from "react-i18next";
import { appLanguages, type AppLanguage } from "../lib/i18n";

type Props = {
  directory: string;
  token: string | null;
  onSaveDirectory: (value: string) => Promise<void>;
  onSaveToken: (value: string | null) => Promise<void>;
  language: AppLanguage;
  onChangeLanguage: (value: AppLanguage) => void;
  onSaveLanguage: (value: AppLanguage) => Promise<void>;
};

export function SettingsPanel({ directory, token, language, onChangeLanguage, onSaveLanguage, onSaveDirectory, onSaveToken }: Props) {
  const { t } = useTranslation();
  const [path, setPath] = useState(directory);
  const [githubToken, setGithubToken] = useState(token ?? "");
  const [autoStart, setAutoStart] = useState(false);
  const [savingPath, setSavingPath] = useState(false);
  const [savingToken, setSavingToken] = useState(false);
  const [savingAutoStart, setSavingAutoStart] = useState(false);
  const [message, setMessage] = useState("");
  const [githubAccount, setGithubAccount] = useState<{ login: string; avatarUrl: string | null; htmlUrl: string } | null>(null);

  useEffect(() => {
    setPath(directory);
    setGithubToken(token ?? "");
  }, [directory, token]);

  useEffect(() => {
    isEnabled().then(setAutoStart).catch(() => setAutoStart(false));
  }, []);

  useEffect(() => {
    if (!token) { setGithubAccount(null); return; }
    native.validateGithubToken(token).then(setGithubAccount).catch(() => setGithubAccount(null));
  }, [token]);

  const choosePath = async () => {
    const selected = await native.chooseDirectory(path || undefined);
    if (selected) setPath(selected);
  };

  const savePath = async () => {
    setSavingPath(true);
    setMessage("");
    try {
      await onSaveDirectory(path.trim());
      setMessage(t("settings.directorySaved"));
    } finally {
      setSavingPath(false);
    }
  };

  const saveToken = async (remove = false) => {
    setSavingToken(true);
    setMessage("");
    try {
      if (!remove) {
        const account = await native.validateGithubToken(githubToken.trim());
        await onSaveToken(githubToken.trim());
        setGithubAccount(account);
      } else {
        await onSaveToken(null);
        setGithubAccount(null);
      }
      if (remove) setGithubToken("");
      setMessage(remove ? t("settings.tokenRemoved") : t("settings.tokenSaved"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSavingToken(false);
    }
  };

  const toggleAutoStart = async () => {
    setSavingAutoStart(true);
    setMessage("");
    try {
      if (autoStart) await disable();
      else await enable();
      setAutoStart(!autoStart);
      setMessage(!autoStart ? t("settings.startupEnabled") : t("settings.startupDisabled"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setSavingAutoStart(false);
    }
  };

  return (
    <div className="settings-page">
      <div className="page-heading settings-heading">
        <div>
          <div className="eyebrow">{t("settings.eyebrow")}</div>
          <h1>{t("settings.title")}</h1>
          <p>{t("settings.description")}</p>
        </div>
      </div>

      <section className="settings-section">
        <div className="settings-section-title"><span className="language-icon" aria-hidden="true">文</span><div><h3>{t("settings.language")}</h3><p>{t("settings.languageDescription")}</p></div></div>
        <div className="settings-control-row">
          <div className="settings-input-group">
            <label className="field-label" htmlFor="app-language">{t("settings.language")}</label>
            <select id="app-language" className="settings-language-select" value={language} onChange={(event) => {
              const selected = event.target.value as AppLanguage;
              setMessage("");
              onChangeLanguage(selected);
              void onSaveLanguage(selected).catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error)));
            }}>
              {appLanguages.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
            </select>
          </div>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section-title"><Folder size={18} /><div><h3>{t("settings.storage")}</h3><p>{t("settings.storageDescription")}</p></div></div>
        <div className="settings-control-row">
          <div className="settings-input-group">
            <label className="field-label">{t("settings.directory")}</label>
            <div className="directory-picker"><Folder size={16} /><span title={path}>{path || t("settings.selectFolder")}</span><button className="button-secondary compact" onClick={choosePath}>{t("common.change")}</button></div>
          </div>
          <button className="button-primary settings-save" onClick={savePath} disabled={savingPath || !path.trim()}>{savingPath ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} {t("common.save")}</button>
        </div>
        <div className="field-help">{t("settings.existingRepos")}</div>
      </section>

      <section className="settings-section github-connect-section">
        <div className="settings-section-title"><Github size={18} /><div><h3>{t("settings.github")}</h3><p>{t("settings.githubDescription")}</p></div></div>
        {token && githubAccount ? <div className="github-connected-account">
          {githubAccount.avatarUrl ? <img src={githubAccount.avatarUrl} alt="" /> : <span className="github-connected-icon"><Github size={17} /></span>}
          <div><strong>{githubAccount.login}</strong><span>{t("settings.githubConnected")}</span></div>
          <a href={githubAccount.htmlUrl} onClick={(event) => { event.preventDefault(); void native.openUrl(githubAccount.htmlUrl); }} aria-label={githubAccount.login}><ExternalLink size={15} /></a>
        </div> : <div className="github-connect-intro"><strong>{t("settings.githubSignInTitle")}</strong><p>{t("settings.githubSignInDescription")}</p></div>}
        <label className="field-label" htmlFor="github-token">{token ? t("settings.replaceToken") : t("settings.personalAccessToken")}</label>
        <div className="token-row">
          <input id="github-token" type="password" autoComplete="new-password" placeholder="github_pat_..." value={githubToken} onChange={(event) => setGithubToken(event.target.value)} />
          <button className="button-primary" onClick={() => saveToken()} disabled={savingToken || !githubToken.trim()}>{savingToken ? <LoaderCircle className="spin" size={15} /> : <ShieldCheck size={15} />} {t("settings.saveToken")}</button>
          <button className="icon-button danger-icon" title={t("settings.removeToken")} onClick={() => saveToken(true)} disabled={savingToken || !token}><Trash2 size={16} /></button>
        </div>
        <div className="secure-note"><ShieldCheck size={15} /> {t("settings.tokenSecure")}</div>
        <div className="field-help">{t("settings.tokenHelp")}</div>
      </section>

      <section className="settings-section">
        <div className="settings-section-title"><MonitorCog size={18} /><div><h3>{t("settings.startup")}</h3><p>{t("settings.startupDescription")}</p></div></div>
        <div className="toggle-row">
          <div><strong>{t("settings.startWithWindows")}</strong><span>{t("settings.minimized")}</span></div>
          <button className={`toggle-switch ${autoStart ? "on" : ""}`} role="switch" aria-checked={autoStart} onClick={toggleAutoStart} disabled={savingAutoStart}><span /></button>
        </div>
      </section>

      <section className="settings-section compact-section">
        <div className="settings-section-title"><ShieldCheck size={18} /><div><h3>{t("settings.monitoring")}</h3><p>{t("settings.interval")}</p></div></div>
        <div className="monitoring-summary"><span className="online-dot" /> {t("settings.active")}</div>
      </section>

      {message && <div className="settings-message"><Check size={15} />{message}</div>}
    </div>
  );
}
