import type { ReactNode } from "react";

type Props = {
  label: string;
  value: string | number;
  hint: string;
  icon: ReactNode;
  tone?: "blue" | "green" | "yellow" | "red" | "neutral";
};

export function StatCard({ label, value, hint, icon, tone = "neutral" }: Props) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}>{icon}</div>
      <div className="stat-content">
        <div className="stat-label">{label}</div>
        <div className="stat-value">{value}</div>
        <div className="stat-hint">{hint}</div>
      </div>
    </div>
  );
}
