import { useState } from "react";
import { Check } from "lucide-react";
import { useViewMode } from "@/lib/viewmode";
import {
  activeClearinghousePath,
  activePathLabel,
  annualQueryTypeOf,
  consentLabel,
  designationLabel,
  isNewDriverQueryPlaceholder,
  lifecycleLabel,
  purposeLabel,
  QUERIES_COLS,
  queryHistoryOf,
  typeLabel,
} from "@/lib/clearinghouse-queries";
import { setAnnualQueryType, setQueryEntryMode, startReturningDriverPeriod } from "@/lib/store";
import { cellsOf, type QueryType, type Row } from "@/lib/sections";
import { cn } from "@/lib/utils";

/**
 * Compact Clearinghouse controls under Queries Annual Future Plan.
 * Limited/Full pills match DMV DEL/Enrolled size — no bulky PRIMARY chrome.
 * Toggles never run Clearinghouse queries or claim FMCSA consent.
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
  const automatic = row.queryEntryMode === "automatic";
  const waitingForAnnual =
    automatic && isNewDriverQueryPlaceholder(cellsOf(row)[QUERIES_COLS.annualExpiry]);
  const path = activeClearinghousePath(row);
  const pathLabel = activePathLabel(row);
  const history = queryHistoryOf(row);
  const [histOpen, setHistOpen] = useState(false);
  const consentTip =
    annualType === "full"
      ? consentLabel("full_electronic")
      : annualType === "limited"
        ? consentLabel("limited_general")
        : consentLabel("unknown");

  return (
    <div
      data-clearinghouse-query
      data-active-path={path}
      className={cn("flex flex-col gap-1", compact ? "mt-0.5" : "mt-1")}
    >
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Annual query Limited or Full"
        title={`${consentTip}. Toggles do not run Clearinghouse queries.`}
      >
        <TypePill
          label="Limited"
          pressed={annualType === "limited"}
          tone="limited"
          disabled={view}
          onClick={() =>
            setAnnualQueryType(row.id, annualType === "limited" ? null : "limited")
          }
        />
        <TypePill
          label="Full"
          pressed={annualType === "full"}
          tone="full"
          disabled={view}
          onClick={() => setAnnualQueryType(row.id, annualType === "full" ? null : "full")}
        />
        {annualType == null && !waitingForAnnual ? (
          <span
            data-ch-needs-review
            className="inline-flex h-6 items-center rounded-full bg-warn-soft px-2 text-[11px] font-bold leading-none text-warn"
          >
            Needs Review
          </span>
        ) : annualType != null && !view ? (
          <button
            type="button"
            data-ch-type-reset
            aria-label="Reset query type"
            title="Clears Limited/Full type only; Query History is kept"
            className="inline-flex h-6 items-center rounded-full border border-border bg-background px-2 text-[11px] font-bold leading-none text-muted-foreground transition hover:bg-muted/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/80"
            onClick={() => setAnnualQueryType(row.id, null)}
          >
            Reset
          </button>
        ) : null}
      </div>

      <div
        data-ch-active-path
        className="text-[10px] font-semibold leading-none tracking-wide text-muted-foreground"
      >
        Active: {pathLabel}
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {!view && (
          <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground">
            <input
              type="checkbox"
              checked={!automatic}
              className="size-3 accent-primary"
              onChange={(e) => setQueryEntryMode(row.id, e.target.checked ? "manual" : "automatic")}
            />
            Manual entry
          </label>
        )}
        {showHistory ? (
          <button
            type="button"
            data-ch-history-toggle
            aria-expanded={histOpen}
            className="text-[11px] font-bold text-foreground underline-offset-2 hover:underline"
            onClick={() => setHistOpen((o) => !o)}
          >
            {histOpen ? "Hide" : "History"} ({history.length})
          </button>
        ) : null}
        {!view ? (
          <ReturningDriverControl rowId={row.id} />
        ) : null}
      </div>

      {showHistory && histOpen ? (
        <QueryHistoryTable row={row} {...(compact ? { compact: true } : {})} />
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
                q.designation === "primary" &&
                  q.purpose === "annual" &&
                  q.lifecycle === "current" &&
                  "font-semibold text-foreground",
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

function TypePill({
  label,
  pressed,
  tone,
  disabled,
  onClick,
}: {
  label: string;
  pressed: boolean;
  tone: "limited" | "full";
  disabled?: boolean;
  onClick: () => void;
}) {
  const onClass =
    tone === "limited"
      ? "border-[color:var(--brand-orange)] bg-[color:var(--brand-orange)] text-white"
      : "border-[color:var(--brand-green)] bg-[color:var(--brand-green)] text-white";

  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      data-annual-type={label.toLowerCase()}
      onClick={onClick}
      className={cn(
        "inline-flex h-6 items-center gap-0.5 rounded-full border px-2 text-[11px] font-bold leading-none tracking-wide transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 disabled:cursor-not-allowed disabled:opacity-55",
        pressed
          ? onClass
          : "border-border bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground",
      )}
    >
      {pressed ? <Check className="size-3 shrink-0" aria-hidden /> : null}
      <span>{label}</span>
    </button>
  );
}

/** Returning-driver confirm — long copy collapsed behind “What changes?” (#37). */
function ReturningDriverControl({ rowId }: { rowId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="inline-flex flex-col items-start gap-0.5">
      <button
        type="button"
        data-ch-returning
        className="text-[11px] font-bold text-primary underline-offset-2 hover:underline"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        Returning driver
      </button>
      {open ? (
        <div
          data-ch-returning-details
          className="max-w-xs rounded-md border border-border bg-muted/40 px-2 py-1.5 text-[10px] leading-snug text-muted-foreground"
        >
          <button
            type="button"
            className="mb-1 font-bold text-foreground underline-offset-2 hover:underline"
            onClick={() => setOpen(false)}
          >
            What changes?
          </button>
          <p>
            Prior Annual/Pre-Employment stay in Query History. Live Annual becomes “New
            driver”; new Pre-Employment is Missing (required). Same driver — no delete.
          </p>
          <button
            type="button"
            data-ch-returning-confirm
            className="mt-1.5 inline-flex h-6 items-center rounded-full bg-primary px-2 text-[11px] font-bold text-primary-foreground"
            onClick={() => {
              startReturningDriverPeriod(rowId);
              setOpen(false);
            }}
          >
            Confirm return period
          </button>
        </div>
      ) : null}
    </div>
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
