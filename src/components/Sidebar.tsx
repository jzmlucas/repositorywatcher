import {
  Activity,
  ArrowDownToLine,
  Bell,
  Boxes,
  Clock3,
  Github,
  LayoutDashboard,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import type { View } from "../types";
import { useTranslation } from "react-i18next";

type Props = {
  active: View;
  onChange: (view: View) => void;
  updateCount: number;
  repositoryCount: number;
};

const navigation: { id: View; key: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", key: "overview", icon: LayoutDashboard },
  { id: "repositories", key: "repositories", icon: Boxes },
  { id: "updates", key: "updates", icon: Bell },
  { id: "downloads", key: "downloads", icon: ArrowDownToLine },
  { id: "history", key: "history", icon: Clock3 },
];

export function Sidebar({ active, onChange, updateCount, repositoryCount }: Props) {
  const { t } = useTranslation();
  return (
    <aside className="sidebar">
      <div className="brand-lockup">
        <div className="brand-mark"><Github size={21} strokeWidth={2.2} /></div>
        <div className="min-w-0">
          <div className="brand-name">Repository Watcher</div>
          <div className="brand-caption">DEVELOPER TOOLKIT</div>
        </div>
      </div>

      <div className="workspace-card">
        <div className="workspace-icon"><Activity size={15} /></div>
        <div className="min-w-0 flex-1">
          <div className="workspace-title">{t("nav.myWorkspace")}</div>
          <div className="workspace-subtitle">{t("nav.repositoriesCount", { count: repositoryCount })}</div>
        </div>
        <span className="online-dot" title={t("nav.appActive")} />
      </div>

      <div className="nav-section-label">{t("nav.workspace")}</div>
      <nav className="sidebar-nav">
        {navigation.map(({ id, key, icon: Icon }) => (
          <button key={id} className={`nav-item ${active === id ? "active" : ""}`} onClick={() => onChange(id)}>
            <Icon size={17} strokeWidth={1.8} />
            <span>{t(`nav.${key}`)}</span>
            {id === "updates" && updateCount > 0 && <span className="nav-count">{updateCount}</span>}
          </button>
        ))}
      </nav>

      <div className="sidebar-spacer" />
      <div className="sidebar-tip">
        <div className="tip-icon"><ShieldCheck size={16} /></div>
        <div>
          <div className="tip-title">{t("nav.tipTitle")}</div>
          <div className="tip-copy">{t("nav.tipCopy")}</div>
        </div>
      </div>
      <button className={`nav-item settings-nav ${active === "settings" ? "active" : ""}`} onClick={() => onChange("settings")}>
        <Settings2 size={17} strokeWidth={1.8} />
        <span>{t("nav.settings")}</span>
      </button>
      <div className="sidebar-footer">
        <span className="version-indicator" />
        <span>Repository Watcher</span>
        <span className="version-number">v0.1.0</span>
      </div>
    </aside>
  );
}
