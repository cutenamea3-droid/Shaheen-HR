import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/admin/lib/store";
import { useAdminNav } from "@/admin/lib/admin-nav";
import {
  SYNTHETIC_EMPLOYEES,
  useEmployeeFinanceMock,
} from "@/admin/lib/employee-finance-mock";
import { useEmployeeFinanceLive } from "@/admin/lib/employee-finance-live";
import {
  BANK_PROFILE_LABEL,
  EMPLOYMENT_STATUS_LABEL,
  tenureFromJoiningDate,
  type BankProfileCompleteness,
  type EmploymentStatus,
} from "@/admin/lib/employee-finance-types";
import {
  employeeFinanceModeLabel,
  getEmployeeFinanceMode,
  shouldShowFinanceMockUi,
} from "@/admin/lib/employee-finance-mode";
import {
  PK_INSTITUTION_OTHER_ID,
  PK_PAYMENT_INSTITUTIONS,
  PK_PAYMENT_INSTITUTIONS_REF_DATE,
  institutionDisplayLabel,
  pkInstitutionKindLabel,
  searchPkInstitutions,
} from "@/admin/lib/pk-payment-institutions";
import { formatPkIbanGroups, isValidPkIban, maskPkIban, normalizePkIban } from "@/admin/lib/pk-iban";
import { SectionTitle } from "./common";

function maskedRef(row: { isIban: boolean; accountLast4: string; accountRef?: string }, revealed?: string) {
  if (revealed) return row.isIban ? formatPkIbanGroups(revealed) : revealed;
  if (row.accountRef && row.isIban) return maskPkIban(row.accountRef);
  return `••••${row.accountLast4}`;
}

type DirectoryRow = {
  id: string;
  name: string;
  deptLabel: string;
  source: "live" | "mock";
};

export function EmployeeDirectory() {
  const liveEmployeesRaw = useApp((s) => s.employees);
  const deptsRaw = useApp((s) => s.depts);
  const updateEmployee = useApp((s) => s.updateEmployee);
  const liveEmployees = Array.isArray(liveEmployeesRaw) ? liveEmployeesRaw : [];
  const depts = Array.isArray(deptsRaw) ? deptsRaw : [];
  const liveById = useMemo(() => {
    const m = new Map(liveEmployees.map((e) => [e.id, e]));
    return m;
  }, [liveEmployees]);
  const financeMode = getEmployeeFinanceMode();
  const showMockUi = shouldShowFinanceMockUi();
  const mockMeta = useEmployeeFinanceMock((s) => s.meta);
  const liveMeta = useEmployeeFinanceLive((s) => s.meta);
  const mockRevealIds = useEmployeeFinanceMock((s) => s.revealAccountIds);
  const liveRevealIds = useEmployeeFinanceLive((s) => s.revealAccountIds);
  const meta = showMockUi ? mockMeta : liveMeta;
  const revealAccountIds = showMockUi ? mockRevealIds : liveRevealIds;
  const finance = showMockUi ? useEmployeeFinanceMock.getState() : useEmployeeFinanceLive.getState();
  const ensureMeta = finance.ensureMeta;
  const setStatus = finance.setStatus;
  const currentBanking = finance.currentBanking;
  const bankingHistory = finance.bankingHistory;
  const addBankingChange = finance.addBankingChange;
  const toggleReveal = finance.toggleReveal;
  const getRevealedPlaintext = finance.getRevealedPlaintext;
  const setJoiningDate = finance.setJoiningDate;
  const setDesignation = finance.setDesignation;
  const resetMockSeed = useEmployeeFinanceMock.getState().resetMockSeed;

  const focusEmployeeId = useAdminNav((s) => s.focusEmployeeId);
  const clearFocusEmployee = useAdminNav((s) => s.clearFocusEmployee);

  const [statusFilter, setStatusFilter] = useState<"all" | EmploymentStatus>("active");
  const [bankFilter, setBankFilter] = useState<"all" | BankProfileCompleteness>("all");
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDeactivateId, setShowDeactivateId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DirectoryRow | null>(null);
  const [bankErr, setBankErr] = useState("");
  const [contactSaved, setContactSaved] = useState("");
  const [instQuery, setInstQuery] = useState("");
  const accountTitleRef = useRef<HTMLInputElement>(null);
  const accountRefRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    institutionId: "hbl",
    otherLabel: "",
    accountTitle: "",
    accountRef: "",
    isIban: true,
    effectiveFrom: new Date().toISOString().slice(0, 10),
    note: "",
  });

  const rows: DirectoryRow[] = useMemo(() => {
    const live: DirectoryRow[] = liveEmployees.map((e) => ({
      id: e.id,
      name: e.name,
      deptLabel: depts.find((d) => d.id === e.deptId)?.name ?? "—",
      source: "live" as const,
    }));
    // Synthetic MOCK rows only when mock chrome is allowed (preview/dev).
    if (!showMockUi) return live;
    const mock: DirectoryRow[] = SYNTHETIC_EMPLOYEES.map((e) => ({
      id: e.id,
      name: e.name,
      deptLabel: e.deptLabel,
      source: "mock" as const,
    }));
    return [...live, ...mock];
  }, [liveEmployees, depts, showMockUi]);

  useEffect(() => {
    if (!focusEmployeeId) return;
    setSelectedId(focusEmployeeId);
    setStatusFilter("all");
    clearFocusEmployee();
  }, [focusEmployeeId, clearFocusEmployee]);

  useEffect(() => {
    // Same render as a focus deep-link: do not clobber with rows[0].
    if (focusEmployeeId) return;
    if (selectedId && rows.some((r) => r.id === selectedId)) return;
    setSelectedId(rows[0]?.id ?? null);
  }, [rows, selectedId, focusEmployeeId]);

  useEffect(() => {
    for (const r of rows) ensureMeta(r.id);
  }, [rows, ensureMeta]);

  const bankStatus = (id: string): BankProfileCompleteness =>
    currentBanking(id) ? "complete" : "missing";

  const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

  /** Durable Team soft when present; finance-meta status for mock/session chrome. */
  const statusOf = (id: string): EmploymentStatus => {
    const live = liveById.get(id);
    if (live?.inactive) return "inactive";
    return meta[id]?.status ?? "active";
  };

  const filtered = rows.filter((r) => {
    const st = statusOf(r.id);
    if (statusFilter !== "all" && st !== statusFilter) return false;
    if (bankFilter !== "all" && bankStatus(r.id) !== bankFilter) return false;
    const needle = asText(q).trim().toLowerCase();
    if (needle) {
      const live = liveById.get(r.id);
      const hay = `${asText(r.name)} ${asText(r.deptLabel)} ${asText(r.id)} ${asText(meta[r.id]?.designation)} ${asText(live?.email)} ${asText(live?.phone)}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const selectedLive = selected ? liveById.get(selected.id) : undefined;
  const hist = selected ? bankingHistory(selected.id) : [];
  const current = selected ? currentBanking(selected.id) : undefined;
  const institutions = searchPkInstitutions(instQuery);
  const tenure = selected ? tenureFromJoiningDate(meta[selected.id]?.joiningDate) : null;
  const canEditTeamProfile = Boolean(selected && selected.source === "live" && selectedLive);

  const counts = {
    all: rows.length,
    active: rows.filter((r) => statusOf(r.id) === "active").length,
    inactive: rows.filter((r) => statusOf(r.id) === "inactive").length,
    leave: rows.filter((r) => statusOf(r.id) === "leave").length,
    bankComplete: rows.filter((r) => bankStatus(r.id) === "complete").length,
    bankMissing: rows.filter((r) => bankStatus(r.id) === "missing").length,
  };

  /**
   * Soft-delete (durable): mark live Team employee inactive in employees/app_state.
   * Never remove the row or touch records/perf/tasks — safe refresh + no empty wipe.
   * Mock synthetics only get session meta inactive.
   */
  const confirmDelete = () => {
    if (!deleteTarget) return;
    const { id, source } = deleteTarget;
    if (source === "live") {
      updateEmployee(id, { inactive: true });
    }
    setStatus(id, "inactive", true);
    if (selectedId === id) setSelectedId(null);
    setDeleteTarget(null);
  };

  const reactivateEmployee = (id: string) => {
    if (liveById.has(id)) {
      updateEmployee(id, { inactive: false });
    }
    setStatus(id, "active");
  };

  const saveBanking = () => {
    if (!selected) return;
    setBankErr("");
    const nextTitle = (
      asText(form.accountTitle).trim() ||
      accountTitleRef.current?.value ||
      ""
    ).trim();
    const nextRef = (
      asText(form.accountRef).trim() ||
      accountRefRef.current?.value ||
      ""
    ).trim();
    const res = addBankingChange({
      employeeId: selected.id,
      ...form,
      accountTitle: nextTitle,
      accountRef: nextRef,
    });
    if (!res.ok) setBankErr(res.error ?? "Failed");
    else {
      setForm((f) => ({ ...f, accountRef: "", note: "", accountTitle: "" }));
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Employee directory"
        sub={
          showMockUi
            ? "Reuse Team employee IDs. Banking never writes to localStorage or app_state. Joining date is date-only finance meta — it does not overwrite Team leave-accrual joinMonth."
            : "Click an employee for the side card: name, email, phone, hiring date, and bank details. Masked banking + hire meta sync via Admin cloud; full IBAN stays session-only."
        }
        right={
          showMockUi ? (
            <button type="button" className="btn-ghost" onClick={() => resetMockSeed()}>
              Reset mock seed
            </button>
          ) : undefined
        }
      />

      {showMockUi ? (
        <div className="rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-sm font-semibold text-warn" role="status">
          Mode: {employeeFinanceModeLabel(financeMode)}. Synthetic MOCK banking for UI tests.
          Institution list ref {PK_PAYMENT_INSTITUTIONS_REF_DATE} (incl. Easypaisa, JazzCash, SadaPay, NayaPay wallets).
          Dedicated secure vault SQL remains owner-gated — mock chrome is opt-in only.
        </div>
      ) : (
        <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm font-semibold text-foreground" role="status">
          Mode: {employeeFinanceModeLabel(financeMode)}. Roster + contact + finance meta + masked accounts sync with Admin cloud.
          Full IBAN reveal is session-only. Dedicated secure vault tables still need owner-approved migration.
        </div>
      )}

      <p className="text-sm text-muted-foreground">
        {showMockUi ? (
          <>
            Help: Bank profiles show <strong>Complete</strong> when a current masked account exists, otherwise{" "}
            <strong>Missing</strong>. Reveal is session-only and audited in secure mode. Exports never include full IBAN.
          </>
        ) : (
          <>
            Help: Status filter defaults to Active. Side card edits persist name/email/phone/leave-from via Team
            <code className="mx-1">employees</code>, hire date + masked bank via <code>hrFinance</code>. Soft-delete
            keeps the same employee ID.
          </>
        )}
      </p>

      {counts.bankMissing > 0 && (
        <div className="panel text-sm" role="status" data-testid="directory-bank-missing-banner">
          <span className="font-semibold text-destructive">
            {counts.bankMissing} employee{counts.bankMissing === 1 ? "" : "s"} missing bank details.
          </span>{" "}
          <button
            type="button"
            className="font-semibold text-primary underline"
            onClick={() => setBankFilter("missing")}
          >
            Show bank missing
          </button>
        </div>
      )}

      <div className="admin-toolbar flex-wrap gap-2">
        <input
          className="field w-48"
          placeholder="Search name / email / phone"
          value={asText(q)}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Filter employees"
        />
        {(["all", "active", "inactive", "leave"] as const).map((f) => (
          <button
            key={f}
            type="button"
            className={statusFilter === f ? "btn-primary" : "btn-ghost"}
            onClick={() => setStatusFilter(f)}
            title={f === "inactive" ? "Show inactive employees (Directory only)" : undefined}
          >
            {f === "all"
              ? `All (${counts.all})`
              : f === "inactive"
                ? `Show inactive (${counts.inactive})`
                : `${EMPLOYMENT_STATUS_LABEL[f]} (${counts[f]})`}
          </button>
        ))}
        {(["all", "complete", "missing"] as const).map((f) => (
          <button
            key={`bank-${f}`}
            type="button"
            className={bankFilter === f ? "btn-primary" : "btn-ghost"}
            onClick={() => setBankFilter(f)}
          >
            {f === "all"
              ? "Bank: all"
              : `${BANK_PROFILE_LABEL[f]} (${f === "complete" ? counts.bankComplete : counts.bankMissing})`}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.05fr_1fr]">
        <div className="space-y-2">
          {filtered.map((r) => {
            const st = statusOf(r.id);
            const live = liveById.get(r.id);
            return (
              <div
                key={r.id}
                className={`admin-emp-card grid gap-2 md:grid-cols-[1fr_auto_auto] md:items-center ${selectedId === r.id ? "ring-2 ring-primary/40" : ""}`}
              >
                <button type="button" className="text-left" onClick={() => setSelectedId(r.id)}>
                  <div className="font-bold tracking-tight">{asText(r.name)}</div>
                  <div className="text-sm text-muted-foreground">
                    {r.deptLabel} · ID {r.id}
                    {r.source === "mock" ? " · synthetic" : ""}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {live?.email ? `${asText(live.email)} · ` : ""}
                    {live?.phone ? `${asText(live.phone)} · ` : ""}
                    {meta[r.id]?.designation ? `${meta[r.id]!.designation} · ` : ""}
                    {meta[r.id]?.joiningDate ? `Hired ${meta[r.id]!.joiningDate} · ` : ""}
                    {currentBanking(r.id)
                      ? `Pay to: ${institutionDisplayLabel(currentBanking(r.id)!.institutionId, currentBanking(r.id)!.otherLabel)} · ${maskedRef(currentBanking(r.id)!)}`
                      : "No banking on file"}
                  </div>
                </button>
                <div className="flex flex-col items-start gap-1">
                  <span
                    className={`rounded-md px-2 py-1 text-xs font-bold ${
                      st === "active" ? "bg-success/15 text-success" : st === "leave" ? "bg-info/15 text-info" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {EMPLOYMENT_STATUS_LABEL[st]}
                  </span>
                  <span
                    className={`rounded-md px-2 py-1 text-xs font-bold ${
                      bankStatus(r.id) === "complete" ? "bg-primary/10 text-primary" : "bg-destructive/10 text-destructive"
                    }`}
                  >
                    Bank: {BANK_PROFILE_LABEL[bankStatus(r.id)]}
                  </span>
                </div>
                <div className="admin-toolbar justify-end gap-1">
                  {st !== "active" && (
                    <button
                      type="button"
                      className="btn-primary px-3"
                      onClick={() => reactivateEmployee(r.id)}
                      title="Reactivate same employee ID (no duplicate)"
                    >
                      Reactivate
                    </button>
                  )}
                  {st !== "leave" && st === "active" && (
                    <button type="button" className="btn-ghost px-3" onClick={() => setStatus(r.id, "leave")}>
                      Leave
                    </button>
                  )}
                  {st !== "inactive" && (
                    <button type="button" className="btn-ghost px-3" onClick={() => setShowDeactivateId(r.id)}>
                      Deactivate
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-danger px-3"
                    onClick={() => setDeleteTarget(r)}
                    title="Soft-delete from Directory (confirm required)"
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && <p className="text-sm text-muted-foreground">No employees match this filter.</p>}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start" aria-label="Employee side card">
          {selected ? (
            <>
              <div className="admin-emp-card space-y-4">
                <header className="space-y-1 border-b border-border/70 pb-3">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Employee card</p>
                  <h3 className="font-display text-xl font-extrabold tracking-tight">{asText(selectedLive?.name ?? selected.name)}</h3>
                  <p className="text-sm text-muted-foreground">
                    {asText(selected.deptLabel)}
                    {tenure ? ` · Tenure ${asText(tenure.label)}` : ""}
                    {` · Bank ${BANK_PROFILE_LABEL[bankStatus(selected.id)]}`}
                  </p>
                </header>

                <section className="space-y-2" aria-label="Contact">
                  <h4 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">Contact</h4>
                  <label>
                    <span className="lbl">Full name</span>
                    <input
                      className="field"
                      data-testid="admin-card-full-name"
                      disabled={!canEditTeamProfile}
                      value={asText(selectedLive?.name ?? selected.name)}
                      onChange={(e) => {
                        if (!canEditTeamProfile) return;
                        updateEmployee(selected.id, { name: e.target.value });
                        setContactSaved("");
                      }}
                      onInput={(e) => {
                        if (!canEditTeamProfile) return;
                        updateEmployee(selected.id, { name: (e.target as HTMLInputElement).value });
                        setContactSaved("");
                      }}
                    />
                  </label>
                  <label>
                    <span className="lbl">Email</span>
                    <input
                      type="email"
                      className="field"
                      data-testid="admin-card-email"
                      disabled={!canEditTeamProfile}
                      placeholder="name@company.com"
                      value={asText(selectedLive?.email)}
                      onChange={(e) => {
                        if (!canEditTeamProfile) return;
                        updateEmployee(selected.id, { email: e.target.value });
                        setContactSaved("");
                      }}
                      onInput={(e) => {
                        if (!canEditTeamProfile) return;
                        updateEmployee(selected.id, { email: (e.target as HTMLInputElement).value });
                        setContactSaved("");
                      }}
                    />
                  </label>
                  <label>
                    <span className="lbl">Phone</span>
                    <input
                      type="tel"
                      className="field"
                      data-testid="admin-card-phone"
                      disabled={!canEditTeamProfile}
                      placeholder="+92 …"
                      value={asText(selectedLive?.phone)}
                      onChange={(e) => {
                        if (!canEditTeamProfile) return;
                        updateEmployee(selected.id, { phone: e.target.value });
                        setContactSaved("");
                      }}
                      onInput={(e) => {
                        if (!canEditTeamProfile) return;
                        updateEmployee(selected.id, { phone: (e.target as HTMLInputElement).value });
                        setContactSaved("");
                      }}
                    />
                  </label>
                  {canEditTeamProfile ? (
                    <div className="admin-toolbar justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        Saves with Team roster / Admin cloud <code>employees</code>.
                      </p>
                      <button
                        type="button"
                        className="btn-primary px-3"
                        data-testid="admin-card-save-contact"
                        onClick={() => setContactSaved("Contact saved")}
                      >
                        Save contact
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">Synthetic mock row — contact fields are live-Team only.</p>
                  )}
                  {contactSaved ? (
                    <p className="text-xs font-semibold text-success" role="status">
                      {contactSaved}
                    </p>
                  ) : null}
                </section>

                <section className="space-y-2 border-t border-border/70 pt-3" aria-label="Hiring">
                  <h4 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">Hiring</h4>
                  <label>
                    <span className="lbl">Hiring / join date</span>
                    <input
                      type="date"
                      className="field"
                      data-testid="admin-card-hire-date"
                      value={meta[selected.id]?.joiningDate ?? ""}
                      onChange={(e) => e.target.value && setJoiningDate(selected.id, e.target.value)}
                    />
                  </label>
                  <label>
                    <span className="lbl">Leave-from month (accrual)</span>
                    <input
                      type="month"
                      className="field"
                      data-testid="admin-card-leave-from"
                      disabled={!canEditTeamProfile}
                      value={asText(selectedLive?.joinMonth)}
                      onChange={(e) => {
                        if (!canEditTeamProfile || !e.target.value) return;
                        updateEmployee(selected.id, { joinMonth: e.target.value });
                      }}
                    />
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Hire date is finance meta (<code>hrFinance</code>). Leave-from month drives Leave balances and stays on
                    the Team employee row — they are independent on purpose.
                  </p>
                  <label>
                    <span className="lbl">Designation (optional)</span>
                    <input
                      className="field"
                      data-testid="admin-designation"
                      value={meta[selected.id]?.designation ?? ""}
                      onChange={(e) => setDesignation(selected.id, e.target.value)}
                      onInput={(e) => setDesignation(selected.id, (e.target as HTMLInputElement).value)}
                      placeholder="e.g. Accounts Lead"
                    />
                  </label>
                  <label>
                    <span className="lbl">Employment status</span>
                    <select
                      className="field"
                      value={meta[selected.id]?.status ?? "active"}
                      onChange={(e) => {
                        const next = e.target.value as EmploymentStatus;
                        if (next === "inactive") setShowDeactivateId(selected.id);
                        else setStatus(selected.id, next);
                      }}
                    >
                      {(Object.keys(EMPLOYMENT_STATUS_LABEL) as EmploymentStatus[]).map((s) => (
                        <option key={s} value={s}>
                          {EMPLOYMENT_STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                </section>

                <section className="space-y-2 border-t border-border/70 pt-3" aria-label="Bank details">
                  <h4 className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">Bank details</h4>
                  <p className="text-sm text-muted-foreground">
                    Bank: <strong>{BANK_PROFILE_LABEL[bankStatus(selected.id)]}</strong>. Same Salary pay vault pattern —
                    masked last4 + institution in cloud; full IBAN/account only in this browser session after save/reveal.
                  </p>

                  {current ? (
                    <div className="rounded-md bg-muted/40 px-3 py-2 text-sm">
                      <div className="font-semibold">{institutionDisplayLabel(current.institutionId, current.otherLabel)}</div>
                      <div>{current.accountTitle}</div>
                      <div className="font-mono text-xs">
                        {maskedRef(current, revealAccountIds.has(current.id) ? getRevealedPlaintext(current.id) : undefined)}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="btn-ghost h-8 px-2 text-xs"
                          onClick={() => toggleReveal(current.id)}
                          disabled={!getRevealedPlaintext(current.id) && !revealAccountIds.has(current.id)}
                          title={
                            getRevealedPlaintext(current.id)
                              ? "Toggle full account for this session"
                              : "Full account available only until this browser session ends"
                          }
                        >
                          {revealAccountIds.has(current.id) ? "Hide" : "Reveal"} account
                        </button>
                        <button
                          type="button"
                          className="btn-ghost h-8 px-2 text-xs"
                          data-testid="directory-copy-bank"
                          title="Copy masked bank line for accounting handoff"
                          onClick={async () => {
                            const revealed = revealAccountIds.has(current.id)
                              ? getRevealedPlaintext(current.id)
                              : undefined;
                            const line = [
                              asText(selected?.name),
                              institutionDisplayLabel(current.institutionId, current.otherLabel),
                              asText(current.accountTitle),
                              maskedRef(current, revealed),
                            ]
                              .filter(Boolean)
                              .join(" · ");
                            try {
                              await navigator.clipboard.writeText(line);
                              setContactSaved("Bank details copied");
                              setTimeout(() => setContactSaved(""), 2500);
                            } catch {
                              setBankErr("Clipboard copy failed — copy manually from the card.");
                            }
                          }}
                        >
                          Copy bank details
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No current account — add one below.</p>
                  )}

                  <form
                    className="grid gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveBanking();
                    }}
                  >
                    <label>
                      <span className="lbl">Search institution</span>
                      <input
                        className="field"
                        value={asText(instQuery)}
                        onChange={(e) => setInstQuery(e.target.value)}
                        onInput={(e) => setInstQuery((e.target as HTMLInputElement).value)}
                        placeholder="HBL, Meezan, JazzCash…"
                      />
                    </label>
                    <label>
                      <span className="lbl">Institution</span>
                      <select
                        className="field"
                        value={asText(form.institutionId)}
                        onChange={(e) => setForm((f) => ({ ...f, institutionId: e.target.value }))}
                      >
                        {institutions.map((i) => (
                          <option key={asText(i.id)} value={asText(i.id)}>
                            {asText(i.name)} — {pkInstitutionKindLabel(i.kind)}
                            {!i.isBank ? " (wallet)" : ""}
                          </option>
                        ))}
                        <option value={PK_INSTITUTION_OTHER_ID}>Other…</option>
                      </select>
                    </label>
                    {form.institutionId === PK_INSTITUTION_OTHER_ID && (
                      <label>
                        <span className="lbl">Other label</span>
                        <input
                          className="field"
                          data-testid="admin-bank-other-label"
                          value={asText(form.otherLabel)}
                          onChange={(e) => setForm((f) => ({ ...f, otherLabel: e.target.value }))}
                          onInput={(e) =>
                            setForm((f) => ({ ...f, otherLabel: (e.target as HTMLInputElement).value }))
                          }
                        />
                      </label>
                    )}
                    <label className="inline-flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-primary"
                        checked={form.isIban}
                        onChange={(e) => setForm((f) => ({ ...f, isIban: e.target.checked }))}
                      />
                      Pakistan IBAN (uncheck for wallet / mobile number)
                    </label>
                    <label>
                      <span className="lbl">Account title</span>
                      <input
                        ref={accountTitleRef}
                        data-testid="admin-bank-account-title"
                        className="field"
                        value={asText(form.accountTitle)}
                        onChange={(e) => setForm((f) => ({ ...f, accountTitle: e.target.value }))}
                        onInput={(e) => setForm((f) => ({ ...f, accountTitle: (e.target as HTMLInputElement).value }))}
                      />
                    </label>
                    <label>
                      <span className="lbl">{form.isIban ? "IBAN" : "Wallet / account ref"}</span>
                      <input
                        ref={accountRefRef}
                        data-testid="admin-bank-account-ref"
                        className="field font-mono"
                        value={asText(form.accountRef)}
                        onChange={(e) => setForm((f) => ({ ...f, accountRef: e.target.value }))}
                        onInput={(e) => setForm((f) => ({ ...f, accountRef: (e.target as HTMLInputElement).value }))}
                        aria-invalid={
                          form.isIban &&
                          asText(form.accountRef).trim().length >= 4 &&
                          !isValidPkIban(form.accountRef)
                            ? true
                            : undefined
                        }
                      />
                      {form.isIban && asText(form.accountRef).trim().length >= 4 ? (
                        isValidPkIban(form.accountRef) ? (
                          <span
                            className="mt-1 block text-xs text-muted-foreground"
                            data-testid="admin-iban-early-ok"
                          >
                            IBAN check OK · {formatPkIbanGroups(normalizePkIban(form.accountRef))}
                          </span>
                        ) : (
                          <span
                            className="mt-1 block text-xs font-semibold text-destructive"
                            role="alert"
                            data-testid="admin-iban-early-error"
                          >
                            Invalid Pakistan IBAN (need PK + check digits + bank + 16 digits)
                          </span>
                        )
                      ) : null}
                    </label>
                    <label>
                      <span className="lbl">Effective from</span>
                      <input
                        type="date"
                        className="field"
                        value={asText(form.effectiveFrom)}
                        onChange={(e) => e.target.value && setForm((f) => ({ ...f, effectiveFrom: e.target.value }))}
                      />
                    </label>
                    <label>
                      <span className="lbl">Note</span>
                      <input
                        className="field"
                        data-testid="admin-bank-note"
                        value={asText(form.note)}
                        onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
                        onInput={(e) => setForm((f) => ({ ...f, note: (e.target as HTMLInputElement).value }))}
                      />
                    </label>
                    {bankErr && (
                      <p className="text-sm text-destructive" role="alert">
                        {bankErr}
                      </p>
                    )}
                    <button type="submit" className="btn-primary" data-testid="admin-card-save-bank">
                      Save bank details
                    </button>
                  </form>
                </section>
              </div>

              {hist.length > 0 ? (
                <div className="admin-emp-card space-y-2">
                  <h4 className="font-bold">Account change history</h4>
                  {hist.map((h) => (
                    <div key={h.id} className="border-b border-border/60 py-2 text-sm last:border-0">
                      <div className="font-semibold">
                        {institutionDisplayLabel(h.institutionId, h.otherLabel)}
                        {h.supersededAt ? (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">superseded {h.supersededAt}</span>
                        ) : (
                          <span className="ml-2 text-xs font-bold text-success">current</span>
                        )}
                      </div>
                      <div className="font-mono text-xs">
                        {maskedRef(h, revealAccountIds.has(h.id) ? getRevealedPlaintext(h.id) : undefined)}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        From {h.effectiveFrom}
                        {h.note ? ` · ${asText(h.note)}` : ""}
                      </div>
                      <button
                        type="button"
                        className="btn-ghost mt-1 h-7 px-2 text-xs"
                        onClick={() => toggleReveal(h.id)}
                        disabled={!getRevealedPlaintext(h.id) && !revealAccountIds.has(h.id)}
                      >
                        {revealAccountIds.has(h.id) ? "Hide" : "Reveal"}
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              {showMockUi ? (
                <div className="admin-emp-card text-xs text-muted-foreground">
                  Directory lists {PK_PAYMENT_INSTITUTIONS.length} institutions (ref {PK_PAYMENT_INSTITUTIONS_REF_DATE}).
                  EMI/PSP entries are labelled wallets — not banks.
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Select an employee to open the side card.</p>
          )}
        </aside>
      </div>

      {showDeactivateId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="deactivate-title">
          <div className="admin-emp-card max-w-md space-y-3 bg-background shadow-lg">
            <h3 id="deactivate-title" className="font-display text-lg font-extrabold">
              Confirm deactivate
            </h3>
            <p className="text-sm text-muted-foreground">
              Mark this employee inactive? They stay under the same ID (no duplicate on reactivate). Attendance history is preserved.
            </p>
            <div className="admin-toolbar justify-end">
              <button type="button" className="btn-ghost" onClick={() => setShowDeactivateId(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  setStatus(showDeactivateId, "inactive", true);
                  setShowDeactivateId(null);
                }}
              >
                Deactivate
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-title"
        >
          <div className="admin-emp-card max-w-md space-y-3 bg-background shadow-lg">
            <h3 id="delete-title" className="font-display text-lg font-extrabold">
              Remove {asText(deleteTarget.name)}?
            </h3>
            <p className="text-sm text-muted-foreground">
              {deleteTarget.source === "live"
                ? "Soft-delete: marks them inactive on the live Team roster (synced via localStorage + Admin cloud). Same employee ID is kept — attendance, performance, and other app_state keys are not wiped. Use Reactivate to restore."
                : "Soft-delete: marks this synthetic mock employee inactive in-session. Attendance and other cloud modules are not wiped."}
            </p>
            <div className="admin-toolbar justify-end">
              <button type="button" className="btn-ghost" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button type="button" className="btn-danger" onClick={confirmDelete}>
                Confirm delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
