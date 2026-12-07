import { Check } from "lucide-react";
import { useViewMode } from "@/lib/viewmode";
import { daysUntil, parseISO } from "@/lib/alerts";
import { isDelCompleted, isEnrolled } from "@/lib/dmv-enrollment";
import { setDmvEnrollment } from "@/lib/store";
import { cellsOf, type Row } from "@/lib/sections";
import { cn } from "@/lib/utils";

/**
 * Compact DEL + Enrolled pill toggles under My Saved Future Plan (DMV only).
 * Independent; preserves plan text; never auto-enrolls from DEL.
 */
export function DmvEnrollmentControls({
  row,
  compact,
}: {
  row: Row;
  compact?: boolean;
}) {
  const view = useViewMode();
  const del = isDelCompleted(row);
  const enrolled = isEnrolled(row);
  const pull = parseISO(cellsOf(row)[3] ?? "");
  const enrolledExpired = enrolled && pull != null && daysUntil(pull) < 0;

  return (
    <div
      data-dmv-enrollment
      className={cn("flex flex-col gap-0.5", compact ? "mt-0.5" : "mt-1")}
    >
      <div className="flex items-center gap-1.5" role="group" aria-label="DMV DEL and enrollment">
        <PillToggle
          label="DEL"
          pressed={del}
          tone="del"
          disabled={view}
          onClick={() => setDmvEnrollment(row.id, { delCompleted: !del })}
        />
        <PillToggle
          label="Enrolled"
          pressed={enrolled}
          tone="enrolled"
          disabled={view}
          onClick={() => setDmvEnrollment(row.id, { enrolled: !enrolled })}
        />
        {!view && (del || enrolled) ? (
          <button
            type="button"
            data-dmv-enrollment-reset
            aria-label="Reset DEL and Enrolled"
            className="inline-flex h-6 items-center rounded-full border border-border bg-background px-2 text-[11px] font-bold leading-none text-muted-foreground transition hover:bg-muted/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 disabled:cursor-not-allowed disabled:opacity-55"
            onClick={() =>
              setDmvEnrollment(row.id, { delCompleted: false, enrolled: false })
            }
          >
            Reset
          </button>
        ) : null}
      </div>
      {enrolledExpired ? (
        <p
          data-enrolled-expired-warn
          className="text-[11px] font-bold leading-snug text-warn"
          title="Enrolled is ON but the Pull Notice date is already past"
        >
          Enrolled ON — Pull Notice expired
        </p>
      ) : null}
    </div>
  );
}

function PillToggle({
  label,
  pressed,
  tone,
  disabled,
  onClick,
}: {
  label: string;
  pressed: boolean;
  tone: "del" | "enrolled";
  disabled?: boolean;
  onClick: () => void;
}) {
  const onClass =
    tone === "del"
      ? "border-[color:var(--brand-orange)] bg-[color:var(--brand-orange)] text-white"
      : "border-[color:var(--brand-green)] bg-[color:var(--brand-green)] text-white";

  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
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
