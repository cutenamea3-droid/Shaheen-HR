import { useEffect, useRef, useState } from "react";
import { fmtTime, isCompleteTimeDraft, parseTime } from "@/admin/lib/calc";
import { reportStatusClass, type ReportTone } from "@/admin/lib/report-status";

export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Paste-friendly time box. Accepts "5:59 AM", "05:59:12", "17:02". */
export function TimeInput({ value, onChange, label, disabled }: { value: number | null; onChange: (v: number | null) => void; label: string; disabled?: boolean }) {
  const [txt, setTxt] = useState(fmtTime(value));
  const [bad, setBad] = useState(false);
  const focusedRef = useRef(false);
  // While focused, do not rewrite the draft from parent value — that turns "5:00" into
  // "5:00 AM" mid-type and breaks entering "5:00 PM".
  useEffect(() => {
    if (!focusedRef.current) setTxt(fmtTime(value));
  }, [value]);
  const commit = (s: string) => {
    if (!s.trim()) {
      setBad(false);
      onChange(null);
      return;
    }
    const v = parseTime(s);
    setBad(v == null);
    if (v != null) {
      onChange(v);
      setTxt(fmtTime(v));
    }
  };
  const hintId = bad ? `${label.replace(/\s+/g, "-").toLowerCase()}-time-hint` : undefined;
  return (
    <label className="block min-w-0">
      <span className="lbl">{label}</span>
      <input
        className={`field ${bad ? "border-destructive" : ""}`}
        placeholder={disabled ? "No break" : "e.g. 5:59 AM"}
        value={disabled ? "" : txt}
        disabled={disabled}
        aria-invalid={bad || undefined}
        aria-describedby={hintId}
        onFocus={() => {
          focusedRef.current = true;
        }}
        onChange={(e) => setTxt(e.target.value)}
        onInput={(e) => {
          // Autofill / DOM-only mutations often skip React onChange + blur.
          const t = (e.target as HTMLInputElement).value;
          setTxt(t);
          if (!t.trim()) {
            setBad(false);
            onChange(null);
            return;
          }
          // Keep ambiguous 12h drafts (e.g. "5:00") local until AM/PM or blur.
          if (!isCompleteTimeDraft(t)) return;
          const v = parseTime(t);
          if (v != null) {
            setBad(false);
            onChange(v);
          }
        }}
        onBlur={(e) => {
          focusedRef.current = false;
          commit(e.target.value);
        }}
        onPaste={(e) => {
          e.preventDefault();
          const t = e.clipboardData.getData("text");
          setTxt(t);
          commit(t);
        }}
      />
      {bad && (
        <span id={hintId} className="admin-form-hint" role="alert">
          Use a time like 5:59 AM or 17:02
        </span>
      )}
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium">
      <input type="checkbox" className="h-4 w-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Report / badge tone — Good/Average/Poor via shared report-status system. */
export function Tone({ tone, children }: { tone?: ReportTone | undefined; children: React.ReactNode }) {
  const cls = reportStatusClass(tone);
  return <span className={cls || undefined}>{children}</span>;
}

export function SectionTitle({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-display text-xl font-extrabold tracking-tight">{title}</h2>
        {sub && <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{sub}</p>}
      </div>
      {right ? <div className="admin-toolbar">{right}</div> : null}
    </div>
  );
}
