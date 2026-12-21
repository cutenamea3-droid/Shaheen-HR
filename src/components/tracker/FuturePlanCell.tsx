import { daysUntil } from "@/lib/alerts";
import { Info } from "lucide-react";
import type { FuturePlanHighlight, FuturePlanSuggestion } from "@/lib/plan-dates";
import { computeFuturePlanHighlight, planRuleFor } from "@/lib/plan-dates";
import type { Row } from "@/lib/sections";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { EditableText } from "./cells";
import { DmvEnrollmentControls } from "./DmvEnrollmentControls";
import { ClearinghouseQueryControls } from "./ClearinghouseQueryControls";
import { FuturePlanSuggest } from "./FuturePlanSuggest";

/** Derive highlight when a full row is unavailable (unit tests / partial mounts). */
function highlightFromSuggestionOnly(
  sectionId: string,
  planCol: number,
  suggestion: FuturePlanSuggestion | null,
): FuturePlanHighlight | null {
  const rule = planRuleFor(sectionId, planCol);
  if (!rule || !suggestion) return null;
  if (suggestion.suppressReapply) {
    return {
      actionable: false,
      suggestionTone: null,
      leadDays: suggestion.leadDays,
      daysToExpiry: suggestion.expiryDate ? daysUntil(suggestion.expiryDate) : null,
      daysToReminder: null,
      reason: suggestion.suppressReason ?? "Applied",
      sectionId: rule.sectionId,
      planCol: rule.planCol,
      docLabel: rule.docLabel,
    };
  }
  if (!suggestion.available || !suggestion.reminderDate || !suggestion.expiryDate) {
    return {
      actionable: false,
      suggestionTone: null,
      leadDays: suggestion.leadDays,
      daysToExpiry: null,
      daysToReminder: null,
      reason: "No valid expiry",
      sectionId: rule.sectionId,
      planCol: rule.planCol,
      docLabel: rule.docLabel,
    };
  }
  const daysToExpiry = daysUntil(suggestion.expiryDate);
  const daysToReminder = daysUntil(suggestion.reminderDate);
  if (daysToExpiry < 0 || daysToReminder > 0) {
    return {
      actionable: false,
      suggestionTone: null,
      leadDays: suggestion.leadDays,
      daysToExpiry,
      daysToReminder,
      reason: daysToExpiry < 0 ? "Document expired" : "Reminder not due yet",
      sectionId: rule.sectionId,
      planCol: rule.planCol,
      docLabel: rule.docLabel,
    };
  }
  return {
    actionable: true,
    suggestionTone: daysToReminder < 0 ? "danger" : "warn",
    leadDays: suggestion.leadDays,
    daysToExpiry,
    daysToReminder,
    reason: daysToReminder < 0 ? "Reminder overdue" : "Reminder due today",
    sectionId: rule.sectionId,
    planCol: rule.planCol,
    docLabel: rule.docLabel,
  };
}

/**
 * Future Plans cell — exactly two elements:
 * 1. MY SAVED FUTURE PLAN (always visible; manual edit + cloud save) — always neutral
 * 2. AUTOMATIC SUGGESTION (collapsed by default under the saved plan)
 *
 * Reminder highlight cues the suggestion affordance only (section lead rules),
 * never the empty/saved plan text and never pink-row issues.
 * Never auto-expands the suggestion. Notes / Temporary Notes are siblings — untouched.
 */
export function FuturePlanCell({
  sectionId,
  rowId,
  planCol,
  value,
  onSave,
  suggestion,
  compact,
  driverCard,
  sectionTable,
  placeholder = "Add future plan",
  row,
}: {
  sectionId: string;
  rowId: string;
  planCol: number;
  value: string;
  onSave: (v: string) => void;
  /** @deprecated Saved plan stays neutral — ignored. Kept for call-site compat. */
  tone?: unknown;
  suggestion: FuturePlanSuggestion | null;
  compact?: boolean;
  driverCard?: boolean;
  sectionTable?: boolean;
  placeholder?: string;
  row?: Row;
}) {
  const rule = planRuleFor(sectionId, planCol);
  const highlight =
    row && rule
      ? computeFuturePlanHighlight(rule, row, suggestion)
      : highlightFromSuggestionOnly(sectionId, planCol, suggestion);

  const styled = driverCard || sectionTable;

  return (
    <div
      data-future-plan-cell
      className={cn(
        compact ? "space-y-1" : "space-y-1.5",
        styled && "driver-card-plan rounded-xl border border-border border-s-4 border-s-primary/80 bg-accent/35",
        driverCard && "space-y-2 p-3",
        sectionTable && "space-y-1.5 p-2",
      )}
    >
      <div
        className={styled
          ? "text-xs font-bold text-foreground"
          : "mb-0.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase"}
      >
        {styled ? "Saved plan" : "My Saved Future Plan"}
      </div>
      <EditableText
        value={value}
        onSave={onSave}
        boxed
        className={cn(
          "border-solid border-foreground/15 bg-background text-foreground",
          sectionTable && "border-foreground/20 font-semibold",
          driverCard && "min-h-11 border-foreground/20 px-3 py-2 font-bold leading-normal",
        )}
        placeholder={placeholder}
      />
      {sectionId === "dmv" && row ? (
        <>
          {styled ? (
            <div data-dmv-lead-reminder className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground">
              {suggestion?.leadDays != null ? `${suggestion.leadDays}-day reminder` : "DMV reminder lead time"}
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label="DMV reminder lead times"
                      className="inline-flex size-6 items-center justify-center rounded-full border border-border bg-card text-foreground hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <Info className="size-3.5" aria-hidden />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="border border-border bg-popover font-semibold text-popover-foreground">
                    California: 10 days · Other states: 20 days
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          ) : (
            <p
              data-dmv-lead-reminder
              className="text-[10px] font-semibold leading-snug text-muted-foreground"
              title="CA Pull Notices amber at 10 days; other states at 20 days"
            >
              Lead: CA 10 days · other states 20 days
              {suggestion?.leadDays != null ? ` · this row ${suggestion.leadDays}d` : ""}
            </p>
          )}
          <DmvEnrollmentControls row={row} {...(compact ? { compact: true } : {})} />
        </>
      ) : null}
      {sectionId === "queries" && row && planCol === 6 ? (
        <ClearinghouseQueryControls
          row={row}
          {...(compact ? { compact: true } : {})}
        />
      ) : null}
      <FuturePlanSuggest
        suggestion={suggestion}
        existingPlan={value}
        sectionId={sectionId}
        rowId={rowId}
        planCol={planCol}
        reminderActionable={Boolean(highlight?.actionable)}
        suggestionTone={highlight?.suggestionTone ?? null}
        {...(styled ? { driverCard: true } : {})}
        {...(compact ? { compact: true } : {})}
      />
    </div>
  );
}
