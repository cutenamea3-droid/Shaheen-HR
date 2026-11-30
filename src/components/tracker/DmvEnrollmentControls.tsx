import { useEffect, useState } from "react";
import { useViewMode } from "@/lib/viewmode";
import {
  enrollmentPhaseLabelOf,
  isDelCompleted,
  isEnrolled,
} from "@/lib/dmv-enrollment";
import { setDmvEnrollment } from "@/lib/store";
import type { Row } from "@/lib/sections";
import { cn } from "@/lib/utils";

/**
 * DEL Completed + Enrolled toggles under My Saved Future Plan (DMV only).
 * Preserves plan text; never auto-enrolls from DEL.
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
  const label = enrollmentPhaseLabelOf(row);
  const delDate = row.delCompletedDate ?? "";
  const enDate = row.enrolledDate ?? "";
  const savedFollowUp = row.delEnrollmentFollowUp ?? "";
  const [followDraft, setFollowDraft] = useState(savedFollowUp);
  useEffect(() => {
    setFollowDraft(savedFollowUp);
  }, [savedFollowUp, row.id]);

  return (
    <div
      data-dmv-enrollment
      className={cn("rounded-lg border border-border/70 bg-muted/30", compact ? "p-1.5" : "p-2")}
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span
          data-enrollment-phase={
            del && enrolled
              ? "enrollment_complete"
              : del
                ? "enrollment_pending"
                : "del_pending"
          }
          className={cn(
            "inline-flex rounded-md px-2 py-0.5 text-[11px] font-bold tracking-wide",
            del && enrolled
              ? "bg-ok-soft text-ok"
              : del
                ? "bg-warn-soft text-warn"
                : "bg-muted text-muted-foreground",
          )}
        >
          {label}
        </span>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="DMV DEL and enrollment">
        <ToggleChip
          label="DEL Completed"
          pressed={del}
          disabled={view}
          onClick={() => setDmvEnrollment(row.id, { delCompleted: !del })}
        />
        <ToggleChip
          label="Enrolled"
          pressed={enrolled}
          disabled={view || !del}
          {...(!del ? { title: "Complete DEL before marking Enrolled" } : {})}
          onClick={() => {
            if (!del) return;
            setDmvEnrollment(row.id, { enrolled: !enrolled });
          }}
        />
      </div>

      <div className={cn("mt-2 grid gap-1.5", compact ? "grid-cols-1" : "sm:grid-cols-2")}>
        <label className="flex flex-col gap-0.5 text-[11px] text-muted-foreground">
          <span>DEL date (optional)</span>
          <input
            type="date"
            value={delDate}
            disabled={view || !del}
            onChange={(e) =>
              setDmvEnrollment(row.id, { delCompletedDate: e.target.value })
            }
            className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground disabled:opacity-50"
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[11px] text-muted-foreground">
          <span>Enrolled date (optional)</span>
          <input
            type="date"
            value={enDate}
            disabled={view || !enrolled}
            onChange={(e) =>
              setDmvEnrollment(row.id, { enrolledDate: e.target.value })
            }
            className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground disabled:opacity-50"
          />
        </label>
      </div>

      <label className="mt-1.5 flex flex-col gap-0.5 text-[11px] text-muted-foreground">
        <span>Follow-up (optional)</span>
        <input
          type="text"
          value={followDraft}
          disabled={view}
          placeholder="Next step or note"
          onChange={(e) => setFollowDraft(e.target.value)}
          onBlur={() => {
            if (followDraft !== savedFollowUp) {
              setDmvEnrollment(row.id, { delEnrollmentFollowUp: followDraft });
            }
          }}
          className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground disabled:opacity-50"
        />
      </label>
    </div>
  );
}

function ToggleChip({
  label,
  pressed,
  disabled,
  onClick,
  title,
}: {
  label: string;
  pressed: boolean;
  disabled?: boolean;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      title={title}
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
