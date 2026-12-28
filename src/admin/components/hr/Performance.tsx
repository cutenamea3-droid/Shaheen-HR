import { resolveDeptAsOf } from "@/admin/lib/shift-assignment";
import { attendanceAssessment } from "@/admin/lib/attendance-assessment";
import { useMemo, useRef, useState } from "react";
import { useApp } from "@/admin/lib/store";
import { calcDay, prettyDate } from "@/admin/lib/calc";
import { autoNote, ratingTone } from "@/admin/lib/reports";
import { RATING_LABEL, type Rating } from "@/admin/lib/types";
import {
  PERF_LAYER_LABEL,
  assertLayersDistinct,
  collectPerfAssessment,
  collectPerfFacts,
  collectPerfStatements,
  usePerfFollowUps,
} from "@/admin/lib/perf-followups";
import { useHrAuditHistory } from "@/admin/lib/hr-audit-history";
import { isDateInClosedMonth, useMonthClosing } from "@/admin/lib/month-closing";
import { SectionTitle, Tone } from "./common";
import { useWorkDate } from "@/admin/lib/workdate";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

/**
 * Performance & Follow-Ups — facts ≠ statements ≠ assessment.
 * Facts come only from attendance calc; assessment is HR rating; statements are recorded text.
 */
export function Performance() {
  const { date, setDate } = useWorkDate();
  const {
    employees: employeesRaw,
    depts: deptsRaw,
    records: recordsRaw,
    perf: perfRaw,
    settings,
    setPerf,
  } = useApp();
  const employees = Array.isArray(employeesRaw) ? employeesRaw : [];
  const depts = Array.isArray(deptsRaw) ? deptsRaw : [];
  const records =
    recordsRaw && typeof recordsRaw === "object" && !Array.isArray(recordsRaw) ? recordsRaw : {};
  const perf = perfRaw && typeof perfRaw === "object" && !Array.isArray(perfRaw) ? perfRaw : {};
  const isClosedFn = useMonthClosing((s) => s.isClosed);
  const closed = isDateInClosedMonth(date, isClosedFn);
  const hrStatementsRaw = usePerfFollowUps((s) => s.hrStatements);
  const followUpsRaw = usePerfFollowUps((s) => s.followUps);
  const hrStatements = Array.isArray(hrStatementsRaw) ? hrStatementsRaw : [];
  const followUps = Array.isArray(followUpsRaw) ? followUpsRaw : [];
  const addFollowUp = usePerfFollowUps((s) => s.addFollowUp);
  const completeFollowUp = usePerfFollowUps((s) => s.completeFollowUp);
  const addHrStatement = usePerfFollowUps((s) => s.addHrStatement);
  const recordAudit = useHrAuditHistory((s) => s.record);

  const [fuEmp, setFuEmp] = useState("");
  const [fuTitle, setFuTitle] = useState("");
  const fuTitleRef = useRef<HTMLInputElement>(null);
  const [fuDue, setFuDue] = useState(date);
  const [stmtText, setStmtText] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");

  const list = employees.filter((e) => records[date]?.[e.id]);
  const openFu = useMemo(() => followUps.filter((f) => f.status === "open"), [followUps]);

  const onAddFollowUp = () => {
    const emp = employees.find((e) => e.id === fuEmp);
    const nextTitle = (asText(fuTitle).trim() || fuTitleRef.current?.value || "").trim();
    const r = addFollowUp({
      employeeId: fuEmp,
      employeeName: asText(emp?.name),
      due: fuDue,
      title: nextTitle,
      linkedDate: date,
    });
    if ("error" in r) {
      setMsg(r.error);
      return;
    }
    recordAudit({
      who: "HR",
      kind: "perf_followup_add",
      detail: `Follow-up “${asText(r.title)}” for ${asText(r.employeeName)}`,
      employeeId: r.employeeId,
      month: (date == null ? "" : typeof date === "string" ? date : String(date)).slice(0, 7),
    });
    setFuTitle("");
    setMsg("Follow-up added.");
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Performance & Follow-Ups"
        sub={`${prettyDate(date)} · Facts (attendance) ≠ Statements (text) ≠ Assessment (rating). Automatic ratings use attendance when HR has not selected a rating.`}
        right={<input type="date" className="field w-auto" value={asText(date)} onChange={(e) => e.target.value && setDate(e.target.value)} />}
      />

      {closed && (
        <p className="panel text-sm font-semibold text-destructive">
          This date falls in a closed month. Reopen the month from CEO Reports to edit. Closing ≠ Paid.
        </p>
      )}

      <section className="admin-emp-card space-y-3" aria-label="Follow-ups">
        <h3 className="font-bold tracking-tight">Performance follow-ups</h3>
        <p className="text-sm text-muted-foreground">Desk list only — not push or email. Separate from assessment ratings.</p>
        <div className="admin-toolbar flex-wrap">
          <select className="field w-auto" value={asText(fuEmp)} onChange={(e) => setFuEmp(e.target.value)} aria-label="Follow-up employee">
            <option value="">Employee</option>
            {employees.map((e) => (
              <option key={asText(e.id)} value={asText(e.id)}>
                {asText(e.name)}
              </option>
            ))}
          </select>
          <input
            ref={fuTitleRef}
            data-testid="admin-followup-title"
            className="field min-w-[180px] flex-1"
            placeholder="Follow-up title"
            value={asText(fuTitle)}
            onChange={(e) => setFuTitle(e.target.value)}
            onInput={(e) => setFuTitle((e.target as HTMLInputElement).value)}
          />
          <input type="date" className="field w-auto" value={asText(fuDue)} onChange={(e) => e.target.value && setFuDue(e.target.value)} />
          <button type="button" className="btn-primary" onClick={onAddFollowUp}>
            Add follow-up
          </button>
        </div>
        {msg && <p className="text-sm text-primary">{msg}</p>}
        <ul className="space-y-2 text-sm">
          {openFu.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 px-3 py-2">
              <span>
                <strong>{asText(f.employeeName)}</strong> — {asText(f.title)} · due {asText(f.due)}
              </span>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  completeFollowUp(f.id);
                  const due =
                    f.due == null ? "" : typeof f.due === "string" ? f.due : String(f.due);
                  recordAudit({
                    who: "HR",
                    kind: "perf_followup_done",
                    detail: `Completed follow-up “${asText(f.title)}”`,
                    employeeId: f.employeeId,
                    month: due.slice(0, 7),
                  });
                }}
              >
                Mark done
              </button>
            </li>
          ))}
          {!openFu.length && <li className="text-muted-foreground">No open performance follow-ups.</li>}
        </ul>
      </section>

      {!list.length && <p className="panel text-muted-foreground">No attendance entered for this day yet.</p>}
      <div className="space-y-3">
        {list.map((e) => {
          const rec = records[date]![e.id]!;
          const c = calcDay(e, resolveDeptAsOf(e, depts, date), date, rec, settings);
          const p = perf[date]?.[e.id] ?? { rating: "", note: "" };
          const effective = attendanceAssessment(rec, c, p);
          const tone = ratingTone(effective.rating);
          const auto = autoNote(c);
          const facts = collectPerfFacts({ employee: e, depts, date, rec, settings });
          const statements = collectPerfStatements({
            employeeId: e.id,
            date,
            rec,
            perf: p,
            hrStatements,
          });
          const assessment = collectPerfAssessment({ employeeId: e.id, date, perf: effective });
          void assertLayersDistinct(facts, assessment);

          return (
            <div key={e.id} className="admin-emp-card space-y-3">
              <div className="admin-emp-head">
                <span className="font-bold tracking-tight">
                  <span className="mr-2 text-muted-foreground">{employees.indexOf(e) + 1}.</span>
                  {asText(e.name)}
                </span>
                {rec.status !== "leave" && <select
                  className="field w-auto"
                  value={asText(p.rating)}
                  disabled={closed}
                  onChange={(ev) => setPerf(date, e.id, { rating: ev.target.value as Rating })}
                  aria-label={`${asText(e.name)} assessment rating`}
                >
                  <option value="">Automatic assessment</option>
                  {(Object.keys(RATING_LABEL) as Rating[]).map((r) => (
                    <option key={r} value={r}>
                      {RATING_LABEL[r]}
                    </option>
                  ))}
                </select>}
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <p className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">{PERF_LAYER_LABEL.fact}</p>
                  {facts.length ? (
                    <ul className="space-y-1 text-sm">
                      {facts.map((f, i) => (
                        <li key={`${f.kind}-${i}`}>
                          <Tone tone="note">
                            {asText(f.kind)}: {asText(f.detail)}
                          </Tone>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Tone tone="green">No attendance facts</Tone>
                  )}
                </div>
                <div>
                  <p className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">{PERF_LAYER_LABEL.statement}</p>
                  {statements.length ? (
                    <ul className="space-y-1 text-sm">
                      {statements.map((st, i) => (
                        <li key={`${st.source}-${i}`}>
                          <span className="text-muted-foreground">[{asText(st.source)}] </span>
                          {asText(st.text)}
                          {st.source === "performance_note" &&
                            c.satTargetMiss &&
                            /Saturday target missed\s*\(\s*\d+(?:\.\d+)?\s+of\s+\d+(?:\.\d+)?\s*h\s*\)/i.test(asText(st.text)) && (
                              <span className="ml-1 font-semibold text-amber-700 dark:text-amber-300">
                                · Calculated shortfall: {c.shortMin} min
                              </span>
                            )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">No statements</p>
                  )}
                  <textarea
                    className="field mt-2 h-14 py-2"
                    placeholder="Add HR statement (not a rating)"
                    disabled={closed}
                    value={stmtText[e.id] ?? ""}
                    onChange={(ev) => setStmtText((m) => ({ ...m, [e.id]: ev.target.value }))}
                    onInput={(ev) => setStmtText((m) => ({ ...m, [e.id]: (ev.target as HTMLInputElement).value }))}
                  />
                  <button
                    type="button"
                    className="mt-1 text-xs font-semibold text-primary underline"
                    disabled={closed}
                    onClick={() => {
                      const r = addHrStatement(e.id, date, stmtText[e.id] ?? "");
                      if ("error" in r) setMsg(r.error);
                      else {
                        setStmtText((m) => ({ ...m, [e.id]: "" }));
                        setMsg("HR statement recorded.");
                      }
                    }}
                  >
                    Save statement
                  </button>
                </div>
                <div>
                  <p className="mb-1 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">{PERF_LAYER_LABEL.assessment}</p>
                  <p className="text-sm">
                    {assessment.rating ? (
                      <Tone tone={tone}>{asText(assessment.ratingLabel)}</Tone>
                    ) : (
                      <span className="text-muted-foreground">Not assessed</span>
                    )}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {rec.status === "leave" ? "On leave" : p.rating ? "Selected by HR"
                      : assessment.rating ? "Automatic from attendance" : "Awaiting assessment"}
                  </p>
                </div>
              </div>

              <textarea
                className="field h-16 py-2"
                placeholder="Performance note (statement layer)"
                disabled={closed}
                value={asText(p.note)}
                onChange={(ev) => setPerf(date, e.id, { note: ev.target.value })}
                onInput={(ev) => setPerf(date, e.id, { note: (ev.target as HTMLInputElement).value })}
              />
              {c.violations.includes("Miss punch") && (
                <p className="text-xs text-muted-foreground">Automatic note · Missing punch</p>
              )}
              {auto && !asText(p.note) && !closed && (
                <button className="mt-1 text-xs font-semibold text-primary underline" onClick={() => setPerf(date, e.id, { note: auto })}>
                  Use auto note as statement
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
