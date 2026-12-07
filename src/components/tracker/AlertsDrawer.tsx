import { useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import { fleetExpiredIssueCount, smartAlertCounts } from "@/lib/alerts";
import { useData } from "@/lib/store";

/**
 * Header Alerts control → full-page My Compliance Today work center (not a right drawer).
 * Badge = fleet overdue (expired-only). Tooltip keeps mixed smart-alert totals for context.
 */
export function AlertsBell() {
  const data = useData();
  const counts = useMemo(() => smartAlertCounts(data), [data]);
  const overdue = useMemo(() => fleetExpiredIssueCount(data), [data]);
  const navigate = useNavigate();
  const title =
    overdue > 0
      ? `My Compliance Today — ${overdue} expired (fleet overdue)${counts.total ? ` · ${counts.total} smart alerts` : ""}`
      : `My Compliance Today${counts.total ? ` — ${counts.total} smart alerts` : ""}`;

  return (
    <button
      type="button"
      onClick={() => void navigate({ to: "/alerts", search: overdue > 0 ? { filter: "expired" } : {} })}
      title={title}
      aria-label={
        overdue > 0
          ? `My Compliance Today, ${overdue} expired`
          : `My Compliance Today${counts.total ? `, ${counts.total}` : ""}`
      }
      data-alerts-overdue={overdue}
      className={cn(
        "ui-press relative inline-flex items-center gap-2 rounded-lg border-2 bg-card px-3 py-2 text-sm font-bold hover:border-primary hover:text-primary",
        overdue > 0 && "border-danger/50 text-danger",
      )}
    >
      <Bell className="size-4" />
      <span className="hidden sm:inline">Alerts</span>
      {overdue > 0 && (
        <span
          data-fleet-overdue-badge
          className="absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-full bg-danger px-1.5 py-0.5 text-[11px] font-extrabold leading-none text-primary-foreground"
        >
          {overdue > 99 ? "99+" : overdue}
        </span>
      )}
    </button>
  );
}
