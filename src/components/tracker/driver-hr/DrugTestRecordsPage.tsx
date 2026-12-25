/**
 * Sidebar Drug Test Records — searchable multi-driver register.
 * Same secure RPCs as the in-card Drug panel. Matched ≠ clearance.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  ChevronDown,
  Eye,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useOptionalPortalAccount } from "@/components/tracker/LockGate";
import { useViewMode } from "@/lib/viewmode";
import { buildDriverSearchIndex, driverSearch } from "@/lib/driver-search";
import { useData } from "@/lib/store";
import {
  addDrugTestEvent,
  deleteDrugTestEvent,
  linkDrugTestEvents,
  listDrugTestsForDrivers,
  restoreDrugTestEvent,
  subscribeDrugTestMock,
  unlinkDrugTestEvent,
  updateDrugTestEvent,
} from "@/lib/driver-hr/drug-test-api";
import {
  canPersistDrugTests,
  driverDrugTestModeLabel,
  drugTestPersistBlockedReason,
  getDriverDrugTestMode,
} from "@/lib/driver-hr/drug-test-mode";
import {
  listManualMatchOptions,
  resolvePairing,
  type MatchCandidate,
  type PairingMode,
} from "@/lib/driver-hr/drug-test-matching";
import {
  DRUG_DOC_KIND_LABEL,
  DRUG_PAIR_STATUS_LABEL,
  DRUG_PAIR_STATUS_PRIMARY,
  asDrugText,
  countDrugPairIssues,
  filterDrugPairs,
  formatDrugDocKind,
  newTestingEventId,
  pairDrugTestEvents,
  type DrugDocKind,
  type DrugPairRow,
  type DrugPairStatus,
  type DrugTestEvent,
} from "@/lib/driver-hr/drug-tests";
import {
  applyPaperworkReviews,
  canConfirmPaperwork,
  preEmploymentGaps,
  type DrugPaperworkReview,
} from "@/lib/driver-hr/drug-paperwork-review";
import {
  secureConfirmDrugPaperwork,
  secureListDrugPaperworkReviews,
} from "@/lib/driver-hr/drug-test-secure";
import { filterRosterDrivers, listRosterDrivers } from "@/lib/driver-hr/roster-drivers";
import {
  DrugTestEventEditor,
  DRUG_STATUS_TONE,
  type DrugEventDraft,
  type DrugEventSaveOpts,
} from "./DrugTestForm";

type TableRow = DrugPairRow & { driverId: string; driverName: string };

export function DrugTestRecordsPage() {
  const role = useOptionalPortalAccount()?.account.role;
  const actor = useOptionalPortalAccount()?.account.email ?? "portal";
  const view = useViewMode();
  const isAdmin = role === "admin";
  const data = useData();
  const roster = useMemo(() => {
    const list = listRosterDrivers(data);
    return Array.isArray(list) ? list : [];
  }, [data]);
  const mode = getDriverDrugTestMode();
  const persistOk = canPersistDrugTests();
  const blocked = drugTestPersistBlockedReason(mode);

  const actionTrigger = useRef<HTMLElement | null>(null);
  const rememberTrigger = () => {
    if (document.activeElement instanceof HTMLElement)
      actionTrigger.current = document.activeElement;
  };
  const [reviews, setReviews] = useState<DrugPaperworkReview[]>([]);
  const [reviewsAvailable, setReviewsAvailable] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [showCoverage, setShowCoverage] = useState(false);
  const [coverageQuery, setCoverageQuery] = useState("");
  const [addReason, setAddReason] = useState("");
  const [events, setEvents] = useState<DrugTestEvent[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<DrugPairStatus | "all">("all");
  const [reasonFilter, setReasonFilter] = useState("all");
  /** Default OFF — paperwork issues only when enabled (excludes Matched). */
  const [onlyIssues, setOnlyIssues] = useState(false);
  /** Always default ON; visit-only toggle — remount/refresh resets to grouped. */
  const [groupByDriver, setGroupByDriver] = useState(true);
  /** Add panel collapsed by default. */
  const [adding, setAdding] = useState(false);
  const [addFormKey, setAddFormKey] = useState(0);
  const [driverPickQ, setDriverPickQ] = useState("");
  const [pickedDriverId, setPickedDriverId] = useState("");
  const [addKind, setAddKind] = useState<DrugDocKind | "">("federal_drug");
  const [viewRow, setViewRow] = useState<TableRow | null>(null);
  const [editEv, setEditEv] = useState<DrugTestEvent | null>(null);
  const [addSideFor, setAddSideFor] = useState<{
    driverId: string;
    testingEventId: string;
    kind: DrugDocKind;
    specimenId: string;
    reason: string;
  } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{ id: string; label: string } | null>(null);
  const [ambiguousCandidates, setAmbiguousCandidates] = useState<MatchCandidate[] | undefined>();
  const [similarCandidates, setSimilarCandidates] = useState<MatchCandidate[] | undefined>();
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [pairingHint, setPairingHint] = useState<string | null>(null);

  const nameById = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of roster) m.set(d.driverId, d.name || d.driverId);
    return m;
  }, [roster]);

  useEffect(() => {
    let request = 0;
    let alive = true;
    const reload = () => {
      const current = ++request;
      if (!isAdmin || !persistOk) {
        if (alive) {
          setEvents([]);
          setLoadError(blocked);
          setLoading(false);
        }
        return;
      }
      setLoading(true);
      void Promise.all([
        listDrugTestsForDrivers(
          roster.map((d) => d.driverId),
          actor,
        ),
        secureListDrugPaperworkReviews().catch(() => null),
      ]).then(([res, savedReviews]) => {
        if (!alive || current !== request) return;
        setReviewsAvailable(savedReviews !== null);
        if (savedReviews) setReviews(savedReviews);
        setEvents(Array.isArray(res.events) ? res.events : []);
        setLoadError(res.error);
        setLoading(false);
      });
    };
    reload();
    const unsub = subscribeDrugTestMock(reload);
    return () => {
      alive = false;
      unsub();
    };
  }, [roster, actor, persistOk, blocked, isAdmin]);

  const safeEvents = Array.isArray(events) ? events : [];

  const pairsByDriver = useMemo(() => {
    const byDriver = new Map<string, DrugTestEvent[]>();
    for (const ev of safeEvents) {
      const list = byDriver.get(ev.driverId) ?? [];
      list.push(ev);
      byDriver.set(ev.driverId, list);
    }
    const rows: TableRow[] = [];
    for (const [driverId, list] of byDriver) {
      const paired = pairDrugTestEvents(list);
      for (const p of paired) {
        rows.push({
          ...p,
          driverId,
          driverName: nameById.get(driverId) ?? driverId,
        });
      }
    }
    rows.sort((a, b) => {
      const da = asDrugText(a.eventDate || a.collectionContext || "");
      const db = asDrugText(b.eventDate || b.collectionContext || "");
      if (da !== db) return db.localeCompare(da);
      return asDrugText(a.driverName).localeCompare(asDrugText(b.driverName), undefined, {
        sensitivity: "base",
      });
    });
    return applyPaperworkReviews(rows, reviews);
  }, [safeEvents, nameById, reviews]);

  const coverage = useMemo(() => preEmploymentGaps(roster, pairsByDriver), [roster, pairsByDriver]);
  const shownCoverage = filterRosterDrivers(coverage, coverageQuery);
  const currentViewRow = viewRow
    ? (pairsByDriver.find((row) => row.driverId === viewRow.driverId && row.id === viewRow.id) ??
      viewRow)
    : null;

  const confirmReview = async (row: TableRow) => {
    if (
      !isAdmin ||
      view ||
      !persistOk ||
      !reviewsAvailable ||
      confirming ||
      !canConfirmPaperwork(row) ||
      !row.federal ||
      !row.medical
    )
      return;
    setConfirming(true);
    try {
      const saved = await secureConfirmDrugPaperwork(row.federal, row.medical);
      setReviews((current) => [
        ...current.filter((r) => r.ccfId !== saved.ccfId || r.mroId !== saved.mroId),
        saved,
      ]);
      toast.success("Paperwork review confirmed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not confirm review");
    } finally {
      setConfirming(false);
    }
  };

  const reasonOptions = useMemo(() => {
    const s = new Set<string>();
    for (const r of pairsByDriver) {
      const reason = asDrugText(r.reason).trim();
      if (reason) s.add(reason);
    }
    return [...s].sort((a, b) => a.localeCompare(b));
  }, [pairsByDriver]);

  const issueCount = useMemo(() => countDrugPairIssues(pairsByDriver), [pairsByDriver]);

  const filtered = useMemo(
    () =>
      filterDrugPairs(pairsByDriver, {
        status: statusFilter,
        q,
        onlyIssues,
        reason: reasonFilter,
        extraHaystack: (r) => `${asDrugText(r.driverName)} ${asDrugText(r.driverId)}`,
      }),
    [pairsByDriver, statusFilter, q, onlyIssues, reasonFilter],
  );

  /** Real totals from loaded events (not filter-scoped). */
  const totalEvents = pairsByDriver.length;
  const totalDrivers = useMemo(
    () => new Set(pairsByDriver.map((r) => r.driverId)).size,
    [pairsByDriver],
  );
  const showingEvents = filtered.length;
  const showingDrivers = useMemo(() => new Set(filtered.map((r) => r.driverId)).size, [filtered]);
  const isFiltered =
    asDrugText(q).trim() !== "" || statusFilter !== "all" || reasonFilter !== "all" || onlyIssues;

  const grouped = useMemo(() => {
    if (!groupByDriver) return null;
    const map = new Map<string, TableRow[]>();
    for (const r of filtered) {
      const list = map.get(r.driverId) ?? [];
      list.push(r);
      map.set(r.driverId, list);
    }
    return [...map.entries()].sort((a, b) => {
      const na = asDrugText(nameById.get(a[0]) ?? a[0]);
      const nb = asDrugText(nameById.get(b[0]) ?? b[0]);
      return na.localeCompare(nb, undefined, { sensitivity: "base" });
    });
  }, [filtered, groupByDriver, nameById]);

  const driverIndex = useMemo(() => buildDriverSearchIndex(data), [data]);
  const driverChoices = useMemo(() => {
    const matches = driverSearch(driverPickQ);
    return roster.filter(({ driverId, name }) =>
      driverId === pickedDriverId || matches(driverIndex.get(driverId), [name]) > 0);
  }, [driverIndex, driverPickQ, pickedDriverId, roster]);

  const clearPairingFeedback = () => {
    setAmbiguousCandidates(undefined);
    setSimilarCandidates(undefined);
    setConflictMessage(null);
    setPairingHint(null);
  };

  const closeAdd = () => {
    setAdding(false);
    setDriverPickQ("");
    setPickedDriverId("");
    setAddKind("federal_drug");
    setAddReason("");
    clearPairingFeedback();
  };

  const driverEvents = useMemo(
    () =>
      pickedDriverId ? safeEvents.filter((e) => e.driverId === pickedDriverId && !e.deletedAt) : [],
    [safeEvents, pickedDriverId],
  );

  const saveNewEvent = async (draft: DrugEventDraft, opts?: DrugEventSaveOpts) => {
    const addAnother = Boolean(opts?.addAnother);
    if (!persistOk) {
      toast.error(blocked ?? "Saving disabled");
      return;
    }
    if (!pickedDriverId) {
      toast.error("Pick a driver first");
      return;
    }

    const mode: PairingMode = opts?.pairingMode ?? "automatic";
    // Keep filters; clear prior pairing errors before re-resolve.
    clearPairingFeedback();

    const resolution = resolvePairing({
      mode,
      incoming: {
        driverId: pickedDriverId,
        kind: draft.kind,
        specimenId: draft.specimenId,
        reason: draft.reason,
        collectionContext: draft.collectionContext,
        eventDate: draft.eventDate,
      },
      existingEvents: driverEvents,
      manualTestingEventId: opts?.manualTestingEventId,
      selectedTestingEventId: opts?.selectedTestingEventId,
      confirmSeparate: opts?.confirmSeparate,
    });

    if (resolution.status === "ambiguous") {
      setAmbiguousCandidates(resolution.candidates);
      setPairingHint(resolution.message);
      toast.error(resolution.message);
      return;
    }
    if (resolution.status === "conflict") {
      setConflictMessage(resolution.message);
      setAmbiguousCandidates(resolution.candidates);
      toast.error(resolution.message);
      return;
    }
    if (resolution.status === "need_manual_pick" || resolution.status === "blocked") {
      setConflictMessage(resolution.message);
      toast.error(resolution.message);
      return;
    }
    if (resolution.status === "need_separate_confirm") {
      setSimilarCandidates(resolution.candidates);
      setPairingHint(resolution.message);
      toast.error(resolution.message);
      return;
    }

    const testingEventId =
      resolution.status === "attach"
        ? resolution.testingEventId
        : asDrugText(draft.testingEventId).trim() || newTestingEventId();

    try {
      await addDrugTestEvent(
        {
          ...draft,
          driverId: pickedDriverId,
          testingEventId,
        },
        actor,
      );
      toast.success(
        resolution.status === "attach"
          ? addAnother
            ? `${asDrugText(resolution.message)} — add another`
            : asDrugText(resolution.message)
          : addAnother
            ? "Event saved — add another"
            : "Event saved",
      );
      clearPairingFeedback();
      if (addAnother) {
        // Keep driver + filters; remount editor blank (new independent event next time).
        setAddKind(draft.kind || "federal_drug");
        setAddFormKey((k) => k + 1);
      } else {
        closeAdd();
      }
    } catch (e) {
      // Keep form open; clear transient pairing UI noise but surface RPC error.
      clearPairingFeedback();
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  };

  const softDelete = async (ev: DrugTestEvent, label: string) => {
    if (!persistOk) {
      toast.error(blocked ?? "Saving disabled");
      return;
    }
    if (!confirm(`Soft-delete this ${label}? History stays recoverable.`)) return;
    try {
      await deleteDrugTestEvent(ev.id, actor);
      setPendingRestore({ id: ev.id, label });
      toast.success(`${label} soft-deleted`, {
        action: {
          label: "Restore",
          onClick: () => {
            void restoreDrugTestEvent(ev.id, actor)
              .then(() => {
                setPendingRestore(null);
                toast.success("Restored");
              })
              .catch((err) => toast.error(err instanceof Error ? err.message : "Restore failed"));
          },
        },
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  };

  /** Persist logical pair into shared testing_event_id (staff). Prefer link-to-existing. */
  const persistLink = async (row: TableRow) => {
    if (!persistOk) {
      toast.error(blocked ?? "Saving disabled");
      return;
    }
    if (!row.federal || !row.medical) {
      toast.error("Both CCF and MRO required to persist a link.");
      return;
    }
    const sameTe =
      asDrugText(row.federal.testingEventId).trim() ===
        asDrugText(row.medical.testingEventId).trim() &&
      asDrugText(row.federal.testingEventId).trim() !== "";
    if (sameTe) {
      toast.message("Already linked on the same testing event.");
      return;
    }
    const target =
      asDrugText(row.federal.testingEventId).trim() ||
      asDrugText(row.medical.testingEventId).trim();
    const moving =
      asDrugText(row.federal.testingEventId).trim() === target ? row.medical : row.federal;
    if (!target || !moving) {
      toast.error("Missing testing event id for link.");
      return;
    }
    if (
      !confirm(
        `Link CCF + MRO onto one testing event?\nSpecimen ${asDrugText(row.specimenId)} · ${asDrugText(row.reason)}\nThis updates testing_event_id only (no delete).`,
      )
    ) {
      return;
    }
    try {
      await linkDrugTestEvents({
        movingEventId: moving.id,
        targetTestingEventId: target,
        driverId: row.driverId,
        actor,
      });
      toast.success("Linked CCF ↔ MRO (audit recorded)");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Link failed");
    }
  };

  const persistUnlink = async (row: TableRow, side: "federal" | "medical") => {
    if (!persistOk) {
      toast.error(blocked ?? "Saving disabled");
      return;
    }
    const ev = side === "federal" ? row.federal : row.medical;
    if (!ev) return;
    if (
      !confirm(
        `Unlink this ${side === "federal" ? "CCF" : "MRO"} into its own testing event? Docs are kept.`,
      )
    ) {
      return;
    }
    try {
      await unlinkDrugTestEvent({ eventId: ev.id, driverId: row.driverId, actor });
      toast.success("Unlinked (audit recorded)");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Unlink failed");
    }
  };

  const startAddMissing = (row: TableRow, kind: DrugDocKind) => {
    const existing = kind === "federal_drug" ? row.medical : row.federal;
    if (!existing?.testingEventId) return;
    if (!showCoverage) rememberTrigger();
    setShowCoverage(false);
    setViewRow(null);
    setAddSideFor({
      driverId: row.driverId,
      testingEventId: existing.testingEventId,
      kind,
      specimenId: existing.specimenId,
      reason: existing.reason,
    });
  };

  const openView = (row: TableRow) => {
    rememberTrigger();
    setViewRow(row);
  };
  const openEdit = (ev: DrugTestEvent) => {
    rememberTrigger();
    setEditEv(ev);
    setViewRow(null);
  };
  const closeRecordDialog = () => {
    if (confirming) return;
    setEditEv(null);
    setViewRow(null);
    setAddSideFor(null);
    setShowCoverage(false);
    if (adding) closeAdd();
  };
  const startPreEmployment = (driverId: string, kind: DrugDocKind) => {
    const gap = coverage.find((entry) => entry.driverId === driverId);
    const opposite = gap?.rows.filter((r) =>
      kind === "federal_drug" ? !r.federal && r.medical : r.federal && !r.medical,
    );
    if (opposite?.length === 1 && opposite[0]) {
      startAddMissing({ ...opposite[0], driverId, driverName: gap?.name ?? driverId }, kind);
      return;
    }
    setShowCoverage(false);
    setPickedDriverId(driverId);
    setDriverPickQ("");
    setAddKind(kind);
    setAddReason("Pre-Employment");
    setAddFormKey((k) => k + 1);
    clearPairingFeedback();
    setAdding(true);
  };

  if (!isAdmin) {
    return (
      <div className="flex w-full min-w-0 items-start gap-3 rounded-xl border border-foreground/10 bg-card p-6 text-[15px] text-muted-foreground">
        <Lock className="mt-0.5 size-5 shrink-0 text-brand" aria-hidden />
        <div>
          <h2 className="font-display text-xl font-extrabold text-foreground sm:text-[22px]">
            Drug Test Records
          </h2>
          <p className="mt-1">Authorized admin accounts only. Not stored in shared driver JSON.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full min-w-0 max-w-none flex-col gap-3 overflow-x-hidden">
      {/* Thin Shaheen navy/orange summary — real (unfiltered) counts */}
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--brand-slate)] px-3 py-2.5 text-sidebar-foreground shadow-sm sm:px-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="font-display text-xl font-extrabold tracking-tight text-[var(--brand-orange)] sm:text-[22px]">
              Drug Test Records
            </h2>
            <span className="text-xs font-semibold text-sidebar-foreground/70 sm:text-[13px]">
              CCF · MRO · Matched ≠ clearance
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-sidebar-foreground/65 sm:text-[13px]">
            Paperwork pairing only — not Negative, clearance, or approval.{" "}
            {driverDrugTestModeLabel(mode)}.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3 text-right">
          <div className="leading-tight">
            <div className="text-xl font-extrabold tabular-nums text-[var(--brand-orange)] sm:text-[22px]">
              {totalEvents}
            </div>
            <div className="text-xs font-semibold uppercase tracking-wide text-sidebar-foreground/60">
              event{totalEvents === 1 ? "" : "s"}
            </div>
          </div>
          <div className="h-8 w-px bg-sidebar-foreground/20" aria-hidden />
          <div className="leading-tight">
            <div className="text-xl font-extrabold tabular-nums text-sidebar-foreground sm:text-[22px]">
              {totalDrivers}
            </div>
            <div className="text-xs font-semibold uppercase tracking-wide text-sidebar-foreground/60">
              driver{totalDrivers === 1 ? "" : "s"}
            </div>
          </div>
          {isFiltered && (
            <div className="hidden rounded bg-card/10 px-2 py-1 text-xs font-semibold text-sidebar-foreground/80 sm:block">
              Showing {showingEvents}/{totalEvents} · {showingDrivers} driver
              {showingDrivers === 1 ? "" : "s"}
            </div>
          )}
        </div>
      </header>

      {(blocked || loadError) && (
        <div
          role="alert"
          className="rounded-lg border border-danger/40 bg-danger-soft px-3 py-2.5 text-[15px] font-semibold text-danger"
        >
          {blocked ?? loadError}
          {!persistOk && (
            <span className="mt-1 block text-[14px] font-normal text-danger/90">
              Enable <code className="font-mono">VITE_DRIVER_DRUG_TESTS_SECURE=1</code> on
              Cloudflare Pages (Preview/Production) after Driver SQL is applied, then redeploy. Do
              not use mock/localStorage as a real save.
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <div className="relative min-w-[10rem] flex-1 basis-[12rem]">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search driver, specimen, reason, status…"
            className="w-full rounded-lg border bg-card py-1.5 pr-3 pl-9 text-[14px]"
            aria-label="Search drug test records"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as DrugPairStatus | "all")}
          className="rounded-lg border bg-card px-2 py-1.5 text-[13px] font-semibold sm:text-[14px]"
          aria-label="Pair status filter"
        >
          <option value="all">All pair statuses</option>
          {DRUG_PAIR_STATUS_PRIMARY.map((s) => (
            <option key={s} value={s}>
              {DRUG_PAIR_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <select
          value={reasonFilter}
          onChange={(e) => setReasonFilter(e.target.value)}
          className="rounded-lg border bg-card px-2 py-1.5 text-[13px] font-semibold sm:text-[14px]"
          aria-label="Reason filter"
        >
          <option value="all">All reasons</option>
          {reasonOptions.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-pressed={onlyIssues}
          title="Show only paperwork issues (excludes Matched). Matched ≠ clearance."
          onClick={() => {
            setOnlyIssues((on) => {
              const next = !on;
              // Enabling Only Issues resets restrictive pair-status so all issue categories show.
              if (next && statusFilter !== "all") setStatusFilter("all");
              return next;
            });
          }}
          className={cn(
            "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[13px] font-bold sm:text-[14px]",
            onlyIssues
              ? "border-danger bg-danger text-primary-foreground"
              : "border-danger/40 bg-card text-danger hover:bg-danger-soft",
          )}
        >
          <Bell className="size-3.5 shrink-0" aria-hidden />
          Only Issues ({issueCount})
        </button>
        <label className="inline-flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-[13px] font-semibold sm:text-[14px]">
          <input
            type="checkbox"
            checked={groupByDriver}
            onChange={(e) => setGroupByDriver(e.target.checked)}
          />
          Group by driver
        </label>
        <button
          type="button"
          disabled={loading || Boolean(loadError) || !persistOk}
          onClick={() => {
            rememberTrigger();
            setCoverageQuery("");
            setShowCoverage(true);
          }}
          className="rounded-lg border bg-card px-2.5 py-1.5 text-[13px] font-bold disabled:opacity-50"
        >
          Pre-employment gaps ({coverage.length})
        </button>
        {!view && (
          <button
            type="button"
            disabled={!persistOk}
            aria-expanded={adding}
            onClick={() => {
              if (adding) {
                closeAdd();
              } else {
                rememberTrigger();
                setAdding(true);
                setAddFormKey((k) => k + 1);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-orange)] px-3 py-1.5 text-[13px] font-bold text-primary-foreground disabled:opacity-50 sm:text-[14px]"
          >
            {adding ? <X className="size-4" /> : <Plus className="size-4" />}
            {adding ? "Close" : "Add"}
          </button>
        )}
        {pendingRestore && persistOk && !view && (
          <button
            type="button"
            onClick={() => {
              void restoreDrugTestEvent(pendingRestore.id, actor)
                .then(() => {
                  setPendingRestore(null);
                  toast.success("Restored");
                })
                .catch((e) => toast.error(e instanceof Error ? e.message : "Restore failed"));
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[13px] font-bold sm:text-[14px]"
          >
            <RotateCcw className="size-4" /> Restore last
          </button>
        )}
      </div>

      <Dialog
        open={Boolean(adding || addSideFor || editEv || currentViewRow || showCoverage)}
        onOpenChange={(open) => {
          if (!open) closeRecordDialog();
        }}
      >
        <DialogContent
          className="max-h-[90dvh] max-w-4xl overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            actionTrigger.current?.focus({ preventScroll: true });
            actionTrigger.current = null;
          }}
        >
          <DialogDescription className="sr-only">
            Drug test paperwork record management.
          </DialogDescription>
          {adding && !view && (
            <div className="w-full min-w-0 space-y-2 rounded-lg border border-[color-mix(in_srgb,var(--brand-orange)_35%,transparent)] bg-card px-3 py-2.5 sm:px-4">
              <div className="flex items-center justify-between gap-2">
                <DialogTitle className="font-display text-lg font-extrabold text-foreground">
                  Add drug test event
                </DialogTitle>
                <span className="text-xs font-semibold text-muted-foreground sm:text-[13px]">
                  Automatic / Manual / Separate · CCF↔MRO · Matched ≠ clearance
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-[13px] sm:col-span-2 lg:col-span-2">
                  <span className="mb-1 block font-bold text-muted-foreground">
                    Driver (searchable)
                  </span>
                  <input
                    value={driverPickQ}
                    onChange={(e) => setDriverPickQ(e.target.value)}
                    placeholder="Search name, CDL, or phone…"
                    className="mb-1.5 w-full rounded-lg border px-2.5 py-1.5 text-[14px]"
                    aria-label="Search drivers"
                  />
                  <select
                    value={pickedDriverId}
                    onChange={(e) => {
                      setPickedDriverId(e.target.value);
                      clearPairingFeedback();
                    }}
                    className="w-full rounded-lg border px-2.5 py-1.5 text-[14px]"
                    aria-label="Select driver"
                  >
                    <option value="">Select driver…</option>
                    {driverChoices.map((d) => (
                      <option key={d.driverId} value={d.driverId}>
                        {d.name || d.driverId}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-[13px]">
                  <span className="mb-1 block font-bold text-muted-foreground">Starting doc</span>
                  <select
                    value={addKind}
                    onChange={(e) => setAddKind((e.target.value || "") as DrugDocKind | "")}
                    className="w-full rounded-lg border px-2.5 py-1.5 text-[14px]"
                  >
                    <option value="federal_drug">{DRUG_DOC_KIND_LABEL.federal_drug}</option>
                    <option value="medical_review">{DRUG_DOC_KIND_LABEL.medical_review}</option>
                    <option value="">Incomplete (no kind yet)</option>
                  </select>
                </label>
              </div>
              {pickedDriverId ? (
                <DrugTestEventEditor
                  key={pickedDriverId + ":" + addKind + ":" + addFormKey}
                  compact
                  showAddAnother
                  enablePairing
                  driverId={pickedDriverId}
                  existingEvents={driverEvents}
                  ambiguousCandidates={ambiguousCandidates}
                  similarCandidates={similarCandidates}
                  conflictMessage={conflictMessage}
                  pairingHint={pairingHint}
                  disabled={!persistOk}
                  initial={{
                    id: "",
                    driverId: pickedDriverId,
                    testingEventId: "",
                    kind: addKind,
                    specimenId: "",
                    reason: addReason,
                    collectionContext: "",
                    eventDate: "",
                    notes: "",
                    createdAt: 0,
                  }}
                  onCancel={closeAdd}
                  onSave={async (draft, opts) => {
                    await saveNewEvent(draft, opts);
                  }}
                />
              ) : (
                <p className="text-[15px] text-muted-foreground">Pick a driver to continue.</p>
              )}
            </div>
          )}

          {addSideFor && !view && (
            <div className="w-full min-w-0 rounded-lg border border-[color-mix(in_srgb,var(--brand-orange)_35%,transparent)] bg-card px-3 py-2.5 sm:px-4">
              <DialogTitle className="mb-2 text-foreground">
                Add {formatDrugDocKind(addSideFor.kind)}
              </DialogTitle>
              <p className="mb-3 text-sm text-muted-foreground">
                {nameById.get(addSideFor.driverId) ?? addSideFor.driverId} · Linked to existing
                testing event
              </p>
              <DrugTestEventEditor
                compact
                fixedKind
                disabled={!persistOk}
                initial={{
                  id: "",
                  driverId: addSideFor.driverId,
                  testingEventId: addSideFor.testingEventId,
                  kind: addSideFor.kind,
                  specimenId: addSideFor.specimenId,
                  reason: addSideFor.reason,
                  collectionContext: "",
                  eventDate: "",
                  notes: "",
                  createdAt: 0,
                }}
                onCancel={() => setAddSideFor(null)}
                onSave={async (draft) => {
                  try {
                    // Link to the existing testing event — do not mint a replacement id.
                    await addDrugTestEvent(
                      {
                        ...draft,
                        driverId: addSideFor.driverId,
                        testingEventId: addSideFor.testingEventId,
                        kind: addSideFor.kind,
                      },
                      actor,
                    );
                    setAddSideFor(null);
                    toast.success("Event saved");
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Save failed");
                  }
                }}
              />
            </div>
          )}

          {editEv && !view && (
            <div className="w-full min-w-0 rounded-lg border border-[color-mix(in_srgb,var(--brand-orange)_35%,transparent)] bg-card px-3 py-2.5 sm:px-4">
              <DialogTitle className="mb-2 text-foreground">
                Edit {formatDrugDocKind(editEv.kind) || "event"}
              </DialogTitle>
              <p className="mb-3 text-sm text-muted-foreground">
                {nameById.get(editEv.driverId) ?? editEv.driverId}
              </p>
              <DrugTestEventEditor
                compact
                disabled={!persistOk}
                key={editEv.id}
                initial={editEv}
                linkOptions={listManualMatchOptions(editEv.driverId, editEv.kind, safeEvents)
                  .filter((candidate) => !candidate.hasIncomingKind)
                  .map((candidate) => ({ id: candidate.testingEventId, label: candidate.label }))}
                onCancel={() => setEditEv(null)}
                onSave={async (draft) => {
                  try {
                    await updateDrugTestEvent(editEv.id, draft, actor);
                    setEditEv(null);
                    toast.success("Event updated");
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Update failed");
                  }
                }}
              />
            </div>
          )}

          {currentViewRow && (
            <div className="space-y-4">
              <DialogTitle>Testing event · {currentViewRow.driverName}</DialogTitle>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span
                  className={cn(
                    "rounded-md px-2 py-1 font-bold",
                    DRUG_STATUS_TONE[currentViewRow.status],
                  )}
                >
                  {DRUG_PAIR_STATUS_LABEL[currentViewRow.status]}
                </span>
                <span>{currentViewRow.reason || "No reason entered"}</span>
                {currentViewRow.reviewedAt && (
                  <span className="text-muted-foreground">
                    Reviewed {new Date(currentViewRow.reviewedAt).toLocaleString()}
                  </span>
                )}
              </div>
              {currentViewRow.warning && (
                <p className="rounded-lg border px-3 py-2 text-sm">{currentViewRow.warning}</p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["federal_drug", currentViewRow.federal],
                    ["medical_review", currentViewRow.medical],
                  ] as const
                ).map(([kind, event]) => (
                  <section key={kind} className="space-y-2 rounded-lg border p-3">
                    <h3 className="font-bold">{DRUG_DOC_KIND_LABEL[kind]}</h3>
                    {event ? (
                      <>
                        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                          <dt className="text-muted-foreground">Specimen</dt>
                          <dd>{event.specimenId || "—"}</dd>
                          <dt className="text-muted-foreground">Reason</dt>
                          <dd>{event.reason || "—"}</dd>
                          <dt className="text-muted-foreground">
                            {kind === "federal_drug" ? "Collection date" : "Review date"}
                          </dt>
                          <dd>{event.eventDate || "—"}</dd>
                          <dt className="text-muted-foreground">Context</dt>
                          <dd className="break-words">{event.collectionContext || "—"}</dd>
                          <dt className="text-muted-foreground">Notes</dt>
                          <dd className="whitespace-pre-wrap break-words">{event.notes || "—"}</dd>
                        </dl>
                        {!view && persistOk && (
                          <button
                            type="button"
                            className="rounded-md border px-2 py-1 text-sm font-bold"
                            onClick={() => {
                              setEditEv(event);
                              setViewRow(null);
                            }}
                          >
                            Edit {kind === "federal_drug" ? "CCF" : "MRO"}
                          </button>
                        )}
                      </>
                    ) : (
                      <p className="text-sm font-semibold text-danger">
                        Missing {kind === "federal_drug" ? "CCF" : "MRO"}
                      </p>
                    )}
                  </section>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                This review covers paperwork only and does not indicate a test result or clearance.
              </p>
              {!view && persistOk && canConfirmPaperwork(currentViewRow) && (
                <button
                  type="button"
                  disabled={confirming || !reviewsAvailable}
                  onClick={() => void confirmReview(currentViewRow)}
                  className="rounded-lg bg-brand px-3 py-2 text-sm font-bold text-primary-foreground disabled:opacity-50"
                >
                  {confirming ? "Saving review…" : "Confirm reviewed · OK"}
                </button>
              )}
              {!view && canConfirmPaperwork(currentViewRow) && !reviewsAvailable && (
                <p role="status" className="text-sm text-warn">
                  Review confirmations could not be loaded from secure storage.
                </p>
              )}
            </div>
          )}
          {showCoverage && (
            <div className="space-y-3">
              <DialogTitle>Pre-employment paperwork gaps</DialogTitle>
              <p className="text-sm text-muted-foreground">
                Drivers without a matched or reviewed pre-employment CCF and MRO pair.
              </p>
              <input
                value={coverageQuery}
                onChange={(e) => setCoverageQuery(e.target.value)}
                aria-label="Find driver with missing paperwork"
                placeholder="Find a driver…"
                className="w-full rounded-lg border bg-card px-3 py-2"
              />
              {!shownCoverage.length && (
                <p className="text-sm">No paperwork gaps match this search.</p>
              )}
              <ul className="divide-y rounded-lg border">
                {shownCoverage.map((driver) => (
                  <li
                    key={driver.driverId}
                    className="flex flex-wrap items-center justify-between gap-2 p-3"
                  >
                    <div>
                      <p className="font-bold">{driver.name || driver.driverId}</p>
                      <p className="text-sm font-semibold text-warn">
                        {driver.missing.length
                          ? "Missing " +
                            driver.missing
                              .map((kind) => (kind === "federal_drug" ? "CCF" : "MRO"))
                              .join(" and ")
                          : "Pair needs review"}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(!view && persistOk ? driver.missing : []).map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          className="rounded-lg border px-3 py-1.5 text-sm font-bold"
                          onClick={() => startPreEmployment(driver.driverId, kind)}
                        >
                          Add {kind === "federal_drug" ? "CCF" : "MRO"}
                        </button>
                      ))}
                      {!driver.missing.length && (
                        <button
                          type="button"
                          className="rounded-lg border px-3 py-1.5 text-sm font-bold"
                          onClick={() => {
                            setShowCoverage(false);
                            setQ(driver.name || driver.driverId);
                            setOnlyIssues(false);
                            setStatusFilter("all");
                            setReasonFilter("all");
                          }}
                        >
                          Show driver records
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Full-width table */}
      <div className="w-full min-w-0 overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-[920px] border-collapse text-[15px]">
          <thead className="bg-[color-mix(in_srgb,var(--brand-slate)_8%,white)] text-left text-[13px] font-extrabold tracking-wider text-[var(--brand-slate)] uppercase">
            <tr>
              <th className="px-3 py-2.5">Driver</th>
              <th className="px-3 py-2.5">Reason</th>
              <th className="px-3 py-2.5">Collection Date</th>
              <th className="px-3 py-2.5">Specimen</th>
              <th className="px-3 py-2.5">Federal Drug</th>
              <th className="px-3 py-2.5">Medical Review</th>
              <th className="px-3 py-2.5">Pair Status</th>
              <th className="px-3 py-2.5">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && !safeEvents.length && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-muted-foreground">
                  Loading drug test records…
                </td>
              </tr>
            )}
            {!groupByDriver &&
              filtered.map((row) => (
                <RecordRow
                  key={`${row.driverId}_${row.id}`}
                  row={row}
                  view={view}
                  persistOk={persistOk}
                  onView={() => openView(row)}
                  onEdit={openEdit}
                  onAddCcf={() => startAddMissing(row, "federal_drug")}
                  onAddMro={() => startAddMissing(row, "medical_review")}
                  onLink={() => void persistLink(row)}
                  onUnlink={(side) => void persistUnlink(row, side)}
                  onDelete={softDelete}
                />
              ))}
            {groupByDriver &&
              grouped?.flatMap(([driverId, rows]) => [
                <tr key={`g_${driverId}`} className="border-t border-foreground/10 bg-muted/40">
                  <td colSpan={8} className="px-3 py-2.5 text-base font-extrabold text-foreground">
                    {nameById.get(driverId) ?? driverId}
                    <span className="ml-2 text-[13px] font-semibold text-muted-foreground">
                      {rows.length} event{rows.length === 1 ? "" : "s"}
                    </span>
                  </td>
                </tr>,
                ...rows.map((row) => (
                  <RecordRow
                    key={`${row.driverId}_${row.id}`}
                    row={row}
                    hideDriver
                    view={view}
                    persistOk={persistOk}
                    onView={() => openView(row)}
                    onEdit={openEdit}
                    onAddCcf={() => startAddMissing(row, "federal_drug")}
                    onAddMro={() => startAddMissing(row, "medical_review")}
                    onLink={() => void persistLink(row)}
                    onUnlink={(side) => void persistUnlink(row, side)}
                    onDelete={softDelete}
                  />
                )),
              ])}
          </tbody>
        </table>
        {!loading && !filtered.length && (
          <p className="px-3 py-6 text-[15px] text-muted-foreground">
            {loadError || blocked
              ? "Could not load drug test records — see the alert above."
              : safeEvents.length
                ? onlyIssues
                  ? "No paperwork issues match this filter."
                  : "No rows match this filter."
                : persistOk
                  ? "No drug test events yet — use + Add with a searchable driver."
                  : "Saving disabled until secure backend is enabled."}
          </p>
        )}
      </div>

      {!adding && !view && persistOk && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground sm:text-[13px]">
          <ChevronDown className="size-3.5" aria-hidden />
          Add stays collapsed until you need it — CCF-first or MRO-first both work.
        </p>
      )}
    </div>
  );
}

function RecordRow({
  row,
  hideDriver,
  view,
  persistOk,
  onView,
  onEdit,
  onAddCcf,
  onAddMro,
  onLink,
  onUnlink,
  onDelete,
}: {
  row: TableRow;
  hideDriver?: boolean;
  view: boolean;
  persistOk: boolean;
  onView: () => void;
  onEdit: (ev: DrugTestEvent) => void;
  onAddCcf: () => void;
  onAddMro: () => void;
  onLink: () => void;
  onUnlink: (side: "federal" | "medical") => void;
  onDelete: (ev: DrugTestEvent, label: string) => void;
}) {
  const canPersistLink =
    Boolean(row.federal && row.medical) &&
    (row.logicalPair ||
      row.status === "review_needed" ||
      asDrugText(row.federal?.testingEventId) !== asDrugText(row.medical?.testingEventId));
  const linkedSameTe =
    Boolean(row.federal && row.medical) &&
    asDrugText(row.federal?.testingEventId).trim() !== "" &&
    asDrugText(row.federal?.testingEventId).trim() ===
      asDrugText(row.medical?.testingEventId).trim();

  return (
    <tr className="border-t border-foreground/10 align-top">
      <td className="px-3 py-2.5 font-semibold">{hideDriver ? "" : asDrugText(row.driverName)}</td>
      <td className="px-3 py-2.5">{asDrugText(row.reason) || "—"}</td>
      <td className="px-3 py-2.5 text-[14px]">
        <div>{asDrugText(row.eventDate) || asDrugText(row.collectionContext) || "—"}</div>
        {row.mroReviewDate ? (
          <div className="text-[12px] text-muted-foreground">
            MRO review {asDrugText(row.mroReviewDate)}
          </div>
        ) : null}
      </td>
      <td className="px-3 py-2.5 font-mono text-[14px] font-semibold">
        {asDrugText(row.specimenId) || "—"}
      </td>
      <td className="px-3 py-2.5 text-[14px]">
        {row.federal ? (
          <button
            type="button"
            disabled={view || !persistOk}
            onClick={() => onEdit(row.federal!)}
            className="text-left hover:underline disabled:no-underline"
          >
            <div className="font-bold">{formatDrugDocKind(row.federal.kind)}</div>
            <div className="font-mono text-muted-foreground">
              {asDrugText(row.federal.specimenId) || "no specimen"}
            </div>
          </button>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className="px-3 py-2.5 text-[14px]">
        {row.medical ? (
          <button
            type="button"
            disabled={view || !persistOk}
            onClick={() => onEdit(row.medical!)}
            className="text-left hover:underline disabled:no-underline"
          >
            <div className="font-bold">{formatDrugDocKind(row.medical.kind)}</div>
            <div className="font-mono text-muted-foreground">
              {asDrugText(row.medical.specimenId) || "no specimen"}
            </div>
          </button>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className="px-3 py-2.5">
        <span
          className={cn(
            "inline-flex rounded-md px-2 py-0.5 text-[13px] font-bold",
            DRUG_STATUS_TONE[row.status],
          )}
        >
          {asDrugText(DRUG_PAIR_STATUS_LABEL[row.status])}
        </span>
        {row.warning ? (
          <div className="mt-1 max-w-[220px] text-[11px] leading-snug text-muted-foreground">
            {asDrugText(row.warning)}
          </div>
        ) : null}
      </td>
      <td className="px-3 py-2.5">
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            title="View"
            aria-label="View testing event"
            onClick={onView}
            className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Eye className="size-3.5" />
          </button>
          {!view && (
            <>
              {(row.federal || row.medical) && (
                <button
                  type="button"
                  title="Edit"
                  aria-label="Edit event"
                  disabled={!persistOk}
                  onClick={() => onEdit(row.federal ?? row.medical!)}
                  className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  <Pencil className="size-3.5" />
                </button>
              )}
              {!row.federal && (
                <button
                  type="button"
                  title="Add Missing CCF (link to existing first)"
                  aria-label="Add Missing Federal Drug CCF"
                  disabled={!persistOk}
                  onClick={onAddCcf}
                  className="rounded px-1.5 py-1 text-[13px] font-extrabold tracking-wide text-[var(--brand-orange)] hover:bg-accent disabled:opacity-40"
                >
                  +CCF
                </button>
              )}
              {!row.medical && (
                <button
                  type="button"
                  title="Add Missing MRO (link to existing first)"
                  aria-label="Add Missing Medical Review MRO"
                  disabled={!persistOk}
                  onClick={onAddMro}
                  className="rounded px-1.5 py-1 text-[13px] font-extrabold tracking-wide text-[var(--brand-orange)] hover:bg-accent disabled:opacity-40"
                >
                  +MRO
                </button>
              )}
              {canPersistLink && !linkedSameTe && (
                <button
                  type="button"
                  title="Persist link (shared testing event)"
                  aria-label="Link CCF and MRO"
                  disabled={!persistOk}
                  onClick={onLink}
                  className="rounded px-1.5 py-1 text-[12px] font-bold text-[var(--brand-slate)] hover:bg-muted disabled:opacity-40"
                >
                  Link
                </button>
              )}
              {linkedSameTe && row.federal && (
                <button
                  type="button"
                  title="Unlink CCF"
                  aria-label="Unlink Federal Drug"
                  disabled={!persistOk}
                  onClick={() => onUnlink("federal")}
                  className="rounded px-1.5 py-1 text-[12px] font-bold text-muted-foreground hover:bg-muted disabled:opacity-40"
                >
                  Unlink CCF
                </button>
              )}
              {linkedSameTe && row.medical && (
                <button
                  type="button"
                  title="Unlink MRO"
                  aria-label="Unlink Medical Review"
                  disabled={!persistOk}
                  onClick={() => onUnlink("medical")}
                  className="rounded px-1.5 py-1 text-[12px] font-bold text-muted-foreground hover:bg-muted disabled:opacity-40"
                >
                  Unlink MRO
                </button>
              )}
              {row.federal && (
                <button
                  type="button"
                  title="Soft-delete Federal Drug"
                  aria-label="Soft-delete Federal Drug"
                  disabled={!persistOk}
                  onClick={() => onDelete(row.federal!, "Federal Drug (CCF)")}
                  className="rounded p-1.5 text-muted-foreground hover:bg-danger-soft hover:text-danger disabled:opacity-40"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
              {row.medical && (
                <button
                  type="button"
                  title="Soft-delete Medical Review"
                  aria-label="Soft-delete Medical Review"
                  disabled={!persistOk}
                  onClick={() => onDelete(row.medical!, "Medical Review (MRO)")}
                  className="rounded p-1.5 text-muted-foreground hover:bg-danger-soft hover:text-danger disabled:opacity-40"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </>
          )}
        </div>
      </td>
    </tr>
  );
}
