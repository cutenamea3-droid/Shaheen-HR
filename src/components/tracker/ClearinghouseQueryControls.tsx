import { useState } from "react";
import { useViewMode } from "@/lib/viewmode";
import {
  annualQueryTypeOf,
  consentLabel,
  designationLabel,
  lifecycleLabel,
  primarySecondarySummary,
  purposeLabel,
  queryHistoryOf,
  typeLabel,
} from "@/lib/clearinghouse-queries";
import { setAnnualQueryType, startReturningDriverPeriod } from "@/lib/store";
import type { QueryType, Row } from "@/lib/sections";
import { cn } from "@/lib/utils";

/**
 * Clearinghouse controls under Queries Future Plans / Cards.
 * Annual Full/Limited toggle + compact Query History.
 * Never claims FMCSA consent or runs real queries.
 */
export function ClearinghouseQueryControls({
  row,
  compact,
  showHistory = true,
}: {
  row: Row;
  compact?: boolean;
  showHistory?: boolean;
}) {
  const view = useViewMode();
  const annualType = annualQueryTypeOf(row);
  const summary = primarySecondarySummary(row);
  const history = queryHistoryOf(row);
  const [histOpen, setHistOpen] = useState(false);

  return (
    <div
      data-clearinghouse-query
      className={cn(
        "rounded-lg border border-border/70 bg-muted/30",
        compact ? "p-1.5" : "p-2",
      )}
    >
      {summary ? (
        <div
          data-ch-summary
          className="mb-1.5 text-[11px] font-bold tracking-wide text-foreground"
        >
          {summary}
        </div>
      ) : null}

      <div className="mb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        Annual query type
      </div>
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Annual query Full or Limited"
      >
        <TypeChip
          label="LIMITED"
          pressed={annualType === "limited"}
          disabled={view}
          onClick={() => setAnnualQueryType(row.id, "limited")}
        />
        <TypeChip
          label="FULL"
          pressed={annualType === "full"}
          disabled={view}
          onClick={() => setAnnualQueryType(row.id, "full")}
        />
        {annualType == null ? (
          <span
            data-ch-needs-review
            className="inline-flex items-center rounded-md bg-warn-soft px-2 py-0.5 text-[11px] font-bold text-warn"
          >
            Needs Review
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
        {annualType === "full"
          ? consentLabel("full_electronic")
          : annualType === "limited"
            ? consentLabel("limited_general")
            : consentLabel("unknown")}
        . Toggles do not run Clearinghouse queries.
      </p>

      {!view ? (
        <button
          type="button"
          data-ch-returning
          className="mt-2 text-[11px] font-bold text-primary underline-offset-2 hover:underline"
          onClick={() => {
            if (
              typeof window !== "undefined" &&
              !window.confirm(
                "Start a return employment period? Prior Annual/Pre-Employment are kept in Query History. Live Annual becomes “New driver”; new Pre-Employment is Missing (required). Same driver — no delete.",
              )
            ) {
              return;
            }
            startReturningDriverPeriod(row.id);
          }}
        >
          Returning driver — new Pre-Employment period
        </button>
      ) : null}

      {showHistory ? (
        <div className="mt-2">
          <button
            type="button"
            data-ch-history-toggle
            aria-expanded={histOpen}
            className="text-[11px] font-bold text-foreground underline-offset-2 hover:underline"
            onClick={() => setHistOpen((o) => !o)}
          >
            {histOpen ? "Hide" : "View"} Query History ({history.length})
          </button>
          {histOpen ? (
            <QueryHistoryTable row={row} {...(compact ? { compact: true } : {})} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function QueryHistoryTable({
  row,
  compact,
}: {
  row: Row;
  compact?: boolean;
}) {
  const history = queryHistoryOf(row);
  if (!history.length) {
    return (
      <p className="mt-1 text-[11px] text-muted-foreground">No query history yet.</p>
    );
  }
  return (
    <div
      data-ch-query-history
      className={cn(
        "mt-1.5 overflow-x-auto rounded-md border border-border/60",
        compact ? "max-h-40" : "max-h-56",
      )}
    >
      <table className="w-full min-w-[40rem] border-collapse text-left text-[10px]">
        <thead className="sticky top-0 bg-muted/90 text-muted-foreground">
          <tr>
            <th className="px-1.5 py-1 font-bold">Updated</th>
            <th className="px-1.5 py-1 font-bold">Purpose</th>
            <th className="px-1.5 py-1 font-bold">Type</th>
            <th className="px-1.5 py-1 font-bold">Period</th>
            <th className="px-1.5 py-1 font-bold">Lifecycle</th>
            <th className="px-1.5 py-1 font-bold">Role</th>
            <th className="px-1.5 py-1 font-bold">Consent</th>
            <th className="px-1.5 py-1 font-bold">Status</th>
            <th className="px-1.5 py-1 font-bold">Expiry</th>
            <th className="px-1.5 py-1 font-bold">Plan</th>
            <th className="px-1.5 py-1 font-bold">Notes</th>
          </tr>
        </thead>
        <tbody>
          {history.map((q) => (
            <tr
              key={q.id}
              data-ch-hist-row
              data-lifecycle={q.lifecycle}
              className={cn(
                "border-t border-border/40",
                q.lifecycle === "historical" && "text-muted-foreground",
                q.designation === "primary" &&
                  q.purpose === "pre_employment" &&
                  q.lifecycle === "current" &&
                  "font-semibold text-sky-800 dark:text-sky-300",
              )}
            >
              <td className="px-1.5 py-1 whitespace-nowrap">
                {q.lastUpdatedAt
                  ? new Date(q.lastUpdatedAt).toLocaleDateString()
                  : "—"}
              </td>
              <td className="px-1.5 py-1">{purposeLabel(q.purpose)}</td>
              <td className="px-1.5 py-1 font-bold">{typeLabel(q.queryType)}</td>
              <td className="px-1.5 py-1 font-mono text-[9px]">
                {(q.employmentPeriodId || "—").slice(0, 14)}
              </td>
              <td className="px-1.5 py-1">{lifecycleLabel(q.lifecycle)}</td>
              <td className="px-1.5 py-1">{designationLabel(q.designation)}</td>
              <td className="px-1.5 py-1 max-w-[8rem] truncate" title={consentLabel(q.consent)}>
                {q.consent === "full_electronic"
                  ? "Full (repr.)"
                  : q.consent === "limited_general"
                    ? "Limited (repr.)"
                    : q.consent === "unknown"
                      ? "Unknown"
                      : "Not claimed"}
              </td>
              <td className="px-1.5 py-1 font-bold">{q.status || "—"}</td>
              <td className="px-1.5 py-1">{q.expiryDate || "—"}</td>
              <td className="px-1.5 py-1 max-w-[6rem] truncate" title={q.futurePlan || ""}>
                {q.futurePlan || "—"}
              </td>
              <td className="px-1.5 py-1 max-w-[6rem] truncate" title={q.notes || ""}>
                {q.notes || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TypeChip({
  label,
  pressed,
  disabled,
  onClick,
}: {
  label: string;
  pressed: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      data-annual-type={label.toLowerCase()}
      onClick={onClick}
      className={cn(
        "rounded-md border px-2.5 py-1 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 disabled:cursor-not-allowed disabled:opacity-55",
        pressed
          ? "border-primary bg-brand text-primary-foreground shadow-card"
          : "border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

/** Compact badge for Annual type on status column headers / cards. */
export function AnnualTypeBadge({ type }: { type: QueryType | null }) {
  if (type == null) {
    return (
      <span className="inline-flex rounded bg-warn-soft px-1.5 py-0.5 text-[10px] font-bold text-warn">
        Type unset
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold",
        type === "full" ? "bg-ok-soft text-ok" : "bg-muted text-muted-foreground",
      )}
    >
      {type === "full" ? "FULL" : "LIMITED"}
    </span>
  );
}
