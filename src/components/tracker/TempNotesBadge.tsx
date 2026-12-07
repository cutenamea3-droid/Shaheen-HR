import { StickyNote } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { collectTempNotes, countTempNotes } from "@/lib/driver-meta";
import { useData } from "@/lib/store";

/**
 * Info-tone badge by the driver name. Counts nonempty Temporary Notes
 * across sections. Click → popup grouped by section. Live via useData.
 * Never feeds violations / alerts / compliance (tempnote excluded from analyzeRow).
 * Never uses critical/danger red — temp notes stay separate from Notes attention.
 */
export function TempNotesBadge({
  driverId,
  className,
}: {
  driverId: string;
  className?: string;
}) {
  const data = useData();
  const count = countTempNotes(data, driverId);
  if (count <= 0) return null;
  const notes = collectTempNotes(data, driverId);
  const preview = (notes[0]?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const title = preview
    ? `${count} temporary note${count > 1 ? "s" : ""} — ${preview}${preview.length >= 80 ? "…" : ""}`
    : `${count} temporary note${count > 1 ? "s" : ""} — click to view`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={title}
          aria-label={`${count} temporary notes`}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "tracker-tempnote-badge inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-extrabold tracking-wide transition hover:brightness-95",
            className,
          )}
        >
          <StickyNote className="size-3.5 opacity-90" aria-hidden />
          <span>{count}</span>
          {preview ? (
            <span className="max-w-[7.5rem] truncate font-semibold opacity-90" title={preview}>
              {preview}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80 border-info/30 p-0 shadow-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-border/60 bg-info-soft/60 px-3 py-2">
          <div className="text-xs font-extrabold tracking-wider text-info uppercase">
            Temporary notes
          </div>
          <p className="mt-0.5 text-xs font-semibold text-muted-foreground">
            Reminders only — never critical red or Notes attention filter.
          </p>
        </div>
        <ul className="max-h-64 space-y-2 overflow-y-auto p-3">
          {notes.map((n) => (
            <li key={n.sectionId} className="rounded-lg border border-info/25 bg-card px-3 py-2">
              <div className="text-[11px] font-extrabold tracking-wider text-info uppercase">{n.short}</div>
              <div className="mt-0.5 text-xs font-semibold text-muted-foreground">{n.sectionTitle}</div>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-snug font-medium text-foreground">{n.text}</p>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
