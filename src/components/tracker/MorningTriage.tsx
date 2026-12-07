import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, ClipboardCopy, Play, RotateCcw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { buildSafetyDigest } from "@/lib/alerts";
import { useData } from "@/lib/store";
import { saveDashboardPrefs, saveDriverCardsPrefs } from "@/lib/uiprefs";
import {
  DEFAULT_MORNING_STACK,
  MORNING_STEP_META,
  WEEKDAY_MORNING_STACK,
  WEEKEND_MORNING_STACK,
  diffAlertKeysSincePriorDay,
  isWeekendDay,
  loadMorningStackPrefs,
  morningStepCounts,
  saveMorningStackPrefs,
  type MorningStepId,
} from "@/lib/morning-triage";

/**
 * Start-my-day path + weekday/weekend presets + since-yesterday diff.
 * Prefs store stack order only — never employment filters.
 */
export function MorningTriage({ onApplied }: { onApplied?: () => void }) {
  const data = useData();
  const navigate = useNavigate();
  const [order, setOrder] = useState<MorningStepId[]>(
    () => loadMorningStackPrefs().order ?? [...DEFAULT_MORNING_STACK],
  );
  const [activeIdx, setActiveIdx] = useState(0);
  const counts = useMemo(() => morningStepCounts(data), [data]);
  const since = useMemo(() => diffAlertKeysSincePriorDay(data), [data]);
  const weekend = isWeekendDay();

  useEffect(() => {
    saveMorningStackPrefs({ order });
  }, [order]);

  const go = (id: MorningStepId) => {
    if (id === "applied") {
      saveDashboardPrefs({ cat: "applied" });
      onApplied?.();
      return;
    }
    if (id === "expired") {
      void navigate({ to: "/alerts", search: { filter: "expired" } });
      return;
    }
    if (id === "soon") {
      saveDriverCardsPrefs({ exp: "d30", listScope: "company", tempNotesOnly: false });
      void navigate({ to: "/drivers", search: { exp: "d30", scope: "company" } });
      return;
    }
    if (id === "tempNotes") {
      saveDriverCardsPrefs({ tempNotesOnly: true, listScope: "company", exp: "all" });
      void navigate({ to: "/drivers", search: { tempNotes: "1", scope: "company" } });
      return;
    }
    if (id === "new") {
      saveDriverCardsPrefs({ listScope: "new", tempNotesOnly: false, exp: "all" });
      void navigate({ to: "/drivers", search: { scope: "new" } });
    }
  };

  const startMyDay = () => {
    setActiveIdx(0);
    const first = order[0] ?? "expired";
    go(first);
    toast.message("Start my day", {
      description: `Step 1 · ${MORNING_STEP_META[first].label}`,
    });
  };

  const nextStep = () => {
    const next = Math.min(activeIdx + 1, order.length - 1);
    setActiveIdx(next);
    go(order[next]!);
  };

  const copyDigest = async () => {
    try {
      await navigator.clipboard.writeText(buildSafetyDigest(data));
      toast.success("Safety Digest copied to clipboard!");
    } catch {
      toast.error("Could not copy Safety Digest");
    }
  };

  return (
    <section
      className="ui-lift space-y-3 rounded-2xl border bg-card p-4 shadow-card sm:p-5"
      aria-label="Start my day"
      data-morning-triage
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight">Start my day</h2>
          <p className="text-sm text-muted-foreground">
            Expired → Soon → Applied → Temp notes → New. Leave drivers stay muted from
            company alert counters (called out in Safety Digest).
            {weekend ? " Weekend preset recommended today." : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-copy-digest-morning
            onClick={() => void copyDigest()}
            className="ui-press inline-flex h-9 items-center gap-1.5 rounded-lg border-2 border-danger/30 bg-danger-soft px-3 text-sm font-bold text-danger hover:border-danger"
            title="Copy Safety Digest (pinned beside morning / expired path)"
          >
            <ClipboardCopy className="size-3.5" /> Copy Safety Digest
          </button>
          <button
            type="button"
            data-start-my-day
            onClick={startMyDay}
            className="ui-press inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3 text-sm font-bold text-ink-foreground hover:opacity-90"
          >
            <Play className="size-3.5" /> Start
          </button>
        </div>
      </div>

      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Morning stack order"
      >
        {order.map((id, idx) => {
          const meta = MORNING_STEP_META[id];
          const on = idx === activeIdx;
          const n = counts[id];
          return (
            <button
              key={id}
              type="button"
              data-morning-step={id}
              title={meta.hint}
              onClick={() => {
                setActiveIdx(idx);
                go(id);
              }}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-sm font-semibold",
                on && id === "expired" && "border-danger bg-danger text-primary-foreground",
                on && id !== "expired" && "border-primary bg-primary text-primary-foreground",
                !on && id === "expired" && "border-danger/40 text-danger hover:bg-danger-soft",
                !on && id !== "expired" && "border-border bg-muted/40 hover:border-primary/40",
              )}
            >
              <span className="opacity-70">{idx + 1}.</span>
              {meta.label}
              <span className="opacity-80">{n}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={nextStep}
          disabled={activeIdx >= order.length - 1}
          className="inline-flex h-9 items-center gap-1 rounded-md border border-border px-2.5 text-sm font-semibold hover:border-primary disabled:opacity-50"
          title="Next morning step"
        >
          Next <ArrowRight className="size-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-triage-preset="weekday"
          onClick={() => {
            setOrder([...WEEKDAY_MORNING_STACK]);
            setActiveIdx(0);
            toast.success("Weekday triage · full stack");
          }}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-bold hover:border-primary"
        >
          Weekday stack
        </button>
        <button
          type="button"
          data-triage-preset="weekend"
          onClick={() => {
            setOrder([...WEEKEND_MORNING_STACK]);
            setActiveIdx(0);
            toast.success("Weekend triage · Applied + Soon + Expired");
          }}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-bold hover:border-primary"
        >
          Weekend stack
        </button>
        <button
          type="button"
          onClick={() => {
            setOrder([...DEFAULT_MORNING_STACK]);
            setActiveIdx(0);
          }}
          className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
          title="Reset morning stack order to default"
        >
          <RotateCcw className="size-3" /> Reset order
        </button>
        {since.compared && (
          <span
            data-since-yesterday
            className="inline-flex items-center gap-1 rounded-md bg-info/10 px-2 py-1 text-xs font-semibold text-info"
            title={`Compared to snapshot from ${since.priorDay}`}
          >
            <Sparkles className="size-3" />
            Since {since.priorDay}: +{since.added.length} / −{since.removed.length} alert keys
          </span>
        )}
      </div>
    </section>
  );
}
