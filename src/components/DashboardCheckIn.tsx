import { useEffect, useId, useState } from "react";
import { Check, ClipboardList, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export type CheckInQuestion = {
  id: string;
  question: string;
  context?: string;
  review?: () => void;
};

const SNOOZE_MINUTES = 30;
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
}: {
  storageKey: string;
  questions: CheckInQuestion[];
}) {
  const date = useCheckInDate();
  const [progress, setProgress] = useState(() => ({ date, done: readProgress(storageKey, date) }));
  const done = progress.date === date ? progress.done : [];
  const [open, setOpen] = useState(false);
  const [remindAt, setRemindAt] = useState(0);
  const panelId = useId();
  const remaining = questions.filter(({ id }) => !done.includes(id)).length;

  useEffect(() => {
    if (!remaining) return;
    try {
      const seenKey = `${storageKey}:shown`;
      if (localStorage.getItem(seenKey) === date) return;
      localStorage.setItem(seenKey, date);
      setOpen(true);
    } catch {
      // The launcher remains available when browser storage is restricted.
    }
  }, [date, remaining, storageKey]);

  useEffect(() => {
    if (!remindAt) return;
    const timer = window.setTimeout(() => {
      if (remaining > 0) setOpen(true);
      setRemindAt(0);
    }, Math.max(0, remindAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [remindAt, remaining]);

  function toggleDone(id: string) {
    const next = done.includes(id) ? done.filter((item) => item !== id) : [...done, id];
    setProgress({ date, done: next });
    try {
      localStorage.setItem(storageKey, JSON.stringify({ date, done: next }));
    } catch {
      // Keep this session's answers even if storage is unavailable.
    }
  }

  return (
    <div className="tracker-no-print fixed right-3 bottom-3 z-30 flex max-w-[calc(100vw-1.5rem)] flex-col items-end gap-2 sm:right-5 sm:bottom-5">
      {open && (
        <section
          id={panelId}
          aria-label="Daily dashboard check-in"
          className="flex max-h-[70dvh] w-[26rem] max-w-full flex-col rounded-xl border bg-card text-card-foreground shadow-xl"
        >
          <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
            <div>
              <h2 className="text-base font-bold">Daily check-in</h2>
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {remaining === 0 ? "All caught up for today" : `${remaining} to review today`}
              </p>
            </div>
            <Button variant="ghost" size="icon" aria-label="Close daily check-in" onClick={() => setOpen(false)}>
              <X className="size-4" />
            </Button>
          </header>
          <ul className="divide-y overflow-auto">
            {questions.map(({ id, question, context, review }) => (
              <li key={id} className="space-y-2 p-4">
                <p className="text-sm font-semibold">{question}</p>
                {context && <p className="text-sm text-muted-foreground">{context}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" aria-pressed={done.includes(id)} onClick={() => toggleDone(id)}>
                    {done.includes(id) && <Check className="size-4" />}
                    {done.includes(id) ? "Done" : "Yes, done"}
                  </Button>
                  {review && (
                    <Button size="sm" variant="ghost" onClick={() => { setOpen(false); review(); }}>
                      Review in dashboard
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {remaining > 0 && (
            <div className="border-t px-4 py-2">
              <Button size="sm" variant="ghost" onClick={() => {
                setRemindAt(Date.now() + SNOOZE_MINUTES * 60_000);
                setOpen(false);
              }}>
                Remind me in 30 minutes
              </Button>
            </div>
          )}
        </section>
      )}
      <Button aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
        <ClipboardList className="size-4" />
        Daily check-in{remaining > 0 ? ` (${remaining})` : ""}
      </Button>
    </div>
  );
}
