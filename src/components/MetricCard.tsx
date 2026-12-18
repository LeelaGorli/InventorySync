import React from "react";
import { Icon, type IconName } from "@/components/Icons";

interface MetricCardProps {
  label: string;
  value: string;
  caption: string;
  icon: IconName;
  color?: "" | "orange" | "blue" | "red" | "green" | "neutral";
  active?: boolean;
  onClick?: () => void;
}

export function MetricCard({
  label,
  value,
  caption,
  icon,
  color = "",
  active = false,
  onClick
}: MetricCardProps) {
  return (
    <div
      className={`metric${onClick ? " clickable" : ""}${active ? " active-card" : ""}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? e => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <div className="metric-top">
        <span>{label}</span>
        <span className={`metric-icon ${color}`}>
          <Icon name={icon} />
        </span>
      </div>
      <div className="metric-number">{value}</div>
      <div className="metric-caption">{caption}</div>
    </div>
  );
}
