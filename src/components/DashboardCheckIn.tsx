import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { BellOff, Bot, Check, ClipboardList, ExternalLink, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AccountabilityLauncher } from "@/components/accountability/AccountabilityCenter";
import { DashboardPersonalTasks, useDashboardTasks } from "./DashboardPersonalTasks";

export type CheckInQuestion = {
  id: string;
  question: string;
  context?: string;
  review?: () => void;
};

const SNOOZE_MINUTES = 30;
const QUIET_MS = 60 * 60_000;
const DRAG_THRESHOLD = 5;
const LAUNCHER_MARGIN = 8;

type LauncherPosition = { x: number; y: number };

function readLauncherPosition(key: string): LauncherPosition | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) return saved;
  } catch {
    // A launcher can still be moved when browser storage is unavailable.
  }
  return null;
}

function fitLauncher({ x, y }: LauncherPosition, { width, height }: DOMRect): LauncherPosition {
  return {
    x: Math.max(LAUNCHER_MARGIN, Math.min(x, window.innerWidth - width - LAUNCHER_MARGIN)),
    y: Math.max(LAUNCHER_MARGIN, Math.min(y, window.innerHeight - height - LAUNCHER_MARGIN)),
  };
}

function readQuietUntil(storageKey: string) {
  try {
    const value = Number(localStorage.getItem(`${storageKey}:quiet-until`));
    return value > Date.now() ? value : 0;
  } catch {
    return 0;
  }
}
const TWO_DIGITS = (n: number) => String(n).padStart(2, "0");

function checkInDate(date = new Date()) {
  return [date.getFullYear(), TWO_DIGITS(date.getMonth() + 1), TWO_DIGITS(date.getDate())].join("-");
}

export function useCheckInDate() {
  const [date, setDate] = useState(checkInDate);
  useEffect(() => {
    const refresh = () => setDate(checkInDate());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return date;
}

function readProgress(key: string, date: string): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (saved?.date === date && Array.isArray(saved.done)) {
      return saved.done.filter((id: unknown) => typeof id === "string");
    }
  } catch {
    // Browsers with disabled storage still support check-ins while the page is open.
  }
  return [];
}

export function DashboardCheckIn({
  storageKey,
  questions,
  accountability,
}: {
  storageKey: string;
  questions: CheckInQuestion[];
  accountability?: AccountabilityLauncher;
}) {
  const date = useCheckInDate();
  const [progress, setProgress] = useState(() => ({ date, done: readProgress(storageKey, date) }));
  const done = progress.date === date ? progress.done : [];
  const [open, setOpen] = useState(false);
  const [remindAt, setRemindAt] = useState(0);
  const [quietUntil, setQuietUntil] = useState(() => readQuietUntil(storageKey));
  const panelId = useId();
  const tasks = useDashboardTasks(storageKey, quietUntil);
  const remaining = questions.filter(({ id }) => !done.includes(id)).length;
  const count = accountability?.shiftDate ? accountability.pending : remaining;
  const promptDay = accountability?.shiftDate || date;
  const quiet = !!quietUntil || (accountability?.quietUntil ?? 0) > Date.now();
  const canPrompt = !open && count > 0 && !quiet && !remindAt;
  const positionKey = `${storageKey}:launcher-position`;
  const [position, setPosition] = useState(() => readLauncherPosition(positionKey));
  const [dragging, setDragging] = useState(false);
  const launcher = useRef<HTMLDivElement>(null);
  const gesture = useRef<{
    id: number;
    start: LauncherPosition;
    rect: DOMRect;
    latest: LauncherPosition | null;
  } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    if (open) return;
    function fitPosition() {
      const rect = launcher.current?.getBoundingClientRect();
      if (!rect) return;
      setPosition((current) => {
        if (!current) return current;
        const next = fitLauncher(current, rect);
        return next.x === current.x && next.y === current.y ? current : next;
      });
    }
    fitPosition();
    window.addEventListener("resize", fitPosition);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fitPosition);
    if (launcher.current) observer?.observe(launcher.current);
    return () => {
      window.removeEventListener("resize", fitPosition);
      observer?.disconnect();
    };
  }, [open]);

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    suppressClick.current = false;
    if (open || !event.isPrimary || event.button !== 0 || !launcher.current) return;
    gesture.current = {
      id: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      rect: launcher.current.getBoundingClientRect(),
      latest: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveLauncher(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId || open) return;
    const dx = event.clientX - drag.start.x;
    const dy = event.clientY - drag.start.y;
    if (!drag.latest && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!drag.latest) setDragging(true);
    drag.latest = fitLauncher({ x: drag.rect.left + dx, y: drag.rect.top + dy }, drag.rect);
    setPosition(drag.latest);
  }

  function finishDrag(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    gesture.current = null;
    if (!drag.latest) return;
    suppressClick.current = true;
    setDragging(false);
    try {
      localStorage.setItem(positionKey, JSON.stringify(drag.latest));
    } catch {
      // Keep the selected position for this visit.
    }
  }

  useEffect(() => {
    if (!count || quiet) return;
    try {
      const seenKey = `${storageKey}:shown`;
      if (localStorage.getItem(seenKey) === promptDay) return;
      localStorage.setItem(seenKey, promptDay);
      setOpen(true);
    } catch {
      // The launcher remains available when browser storage is restricted.
    }
  }, [promptDay, count, storageKey, quiet]);

  useEffect(() => {
    if (!remindAt) return;
    const timer = window.setTimeout(() => {
      if (remaining > 0) setOpen(true);
      setRemindAt(0);
    }, Math.max(0, remindAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [remindAt, remaining]);

  useEffect(() => {
    if (!quietUntil) return;
    const timer = window.setTimeout(() => setQuietUntil(0), Math.max(0, quietUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [quietUntil]);

  function stopDisturbing() {
    const until = Date.now() + QUIET_MS;
    setQuietUntil(until);
    accountability?.snooze();
    setRemindAt(0);
    setOpen(false);
    try {
      localStorage.setItem(`${storageKey}:quiet-until`, String(until));
    } catch {
      // The timer still works during this visit.
    }
  }

  function toggleDone(id: string) {
    const next = done.includes(id) ? done.filter((item) => item !== id) : [...done, id];
    setProgress({ date, done: next });
    try {
      localStorage.setItem(storageKey, JSON.stringify({ date, done: next }));
    } catch {
      // Keep this session's answers even if storage is unavailable.
    }
  }

  const roaming = canPrompt && !position;
  const parked = !open ? position : null;
  return (
    <div
      ref={launcher}
      style={parked ? { left: parked.x, top: parked.y, right: "auto", bottom: "auto" } : undefined}
      className={`tracker-no-print fixed right-3 bottom-3 z-30 flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2 sm:right-5 sm:bottom-5 ${roaming ? "check-in-roaming" : ""}`}>
      {open && (
        <section
          id={panelId}
          aria-label="Daily dashboard check-in"
          className="flex max-h-[83dvh] w-[32rem] max-w-full flex-col overflow-hidden rounded-2xl border-2 border-primary/45 bg-card text-card-foreground shadow-xl"
        >
          <header className="flex items-center gap-3 border-b border-primary/30 bg-accent px-4 py-4">
            <div className="rounded-xl bg-primary px-2.5 py-2 text-primary-foreground">
              <Bot className="size-6" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-extrabold">Daily check-in</h2>
              <p className="text-sm font-semibold text-muted-foreground" aria-live="polite">
                {remaining === 0 ? "All caught up for today" : `${remaining} to review today`}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => document.getElementById(`${panelId}-tasks`)?.scrollIntoView({ block: "start" })}>My tasks</Button>
            <Button variant="outline" size="icon" aria-label="Close daily check-in" onClick={() => setOpen(false)}>
              <X className="size-5" />
            </Button>
          </header>
          <div className="min-h-0 overflow-y-auto p-3 sm:p-4">
            {accountability?.panel}
            <ul className="space-y-3">
              {questions.map(({ id, question, context, review }) => {
                const complete = done.includes(id);
                return (
                  <li key={id} className={`space-y-2 rounded-xl border border-s-4 p-3 sm:p-4 ${complete ? "border-ok/40 bg-ok-soft" : "border-primary/35 bg-accent/35"}`}>
                    <p className="text-base font-bold leading-snug">{question}</p>
                    {context && <p className="text-base leading-snug text-muted-foreground">{context}</p>}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button variant="outline" className="min-h-10 border-ok/55 bg-ok-soft text-sm font-bold text-ok hover:bg-ok-soft/75 hover:text-ok"
                        aria-pressed={complete} onClick={() => toggleDone(id)}>
                        <Check className="size-4" />{complete ? "Done" : "Yes, done"}
                      </Button>
                      {review && (
                        <Button variant="outline" className="min-h-10 border-info/55 bg-info-soft text-sm font-bold text-info hover:bg-info-soft/75 hover:text-info"
                          onClick={() => { setOpen(false); review(); }}>
                          <ExternalLink className="size-4" />Review in dashboard
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <DashboardPersonalTasks model={tasks} today={date} id={`${panelId}-tasks`} />
          </div>
          <div className="flex flex-wrap gap-2 border-t bg-muted/45 p-3">
            {remaining > 0 && (
              <Button size="sm" variant="outline" disabled={quiet} onClick={() => {
                setRemindAt(Date.now() + SNOOZE_MINUTES * 60_000);
                setOpen(false);
              }}>
                Remind me in 30 minutes
              </Button>
            )}
            <Button size="sm" variant="outline" disabled={quiet} onClick={stopDisturbing}>
              <BellOff className="size-4" />{quiet ? "Quiet for 1 hour" : "Stop disturbing me for 1 hour"}
            </Button>
          </div>
        </section>
      )}
      <div className="relative flex items-center gap-1">
        {roaming && <span aria-hidden="true" className="check-in-bot-prompt pointer-events-none absolute right-1 bottom-full mb-2 whitespace-nowrap rounded-xl border border-primary/45 bg-card px-3 py-1.5 font-extrabold shadow-md">Open me!</span>}
        <Button
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onPointerDown={startDrag}
          onPointerMove={moveLauncher}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onLostPointerCapture={finishDrag}
          onClick={(event) => {
            if (!event.detail || !suppressClick.current) setOpen(!open);
            suppressClick.current = false;
          }}
          title={open ? undefined : "Click to open or drag to move"}
          className={`min-h-12 rounded-full border-2 border-amber-600/70 px-4 shadow-lg ${open ? "" : `touch-none select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}`}
        >
          {open ? <ClipboardList className="size-5" /> : <Bot className="size-6" />}
          Daily check-in
          {count > 0 && <span className={`rounded-full px-2 py-1 text-base font-extrabold leading-none text-white ${!accountability || accountability.urgent ? "bg-red-900" : "bg-orange-700"}`}> ({count})</span>}
        </Button>
        {canPrompt && (
          <Button type="button" variant="outline" size="icon" className="rounded-full bg-card shadow" onClick={stopDisturbing}
            aria-label="Stop disturbing me for 1 hour" title="Stop disturbing me for 1 hour">
            <BellOff className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
