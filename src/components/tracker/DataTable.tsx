import { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Columns3,
  Info,
  ChevronUp,
  Trash2,
  Pencil,
  Check,
  X,
  Bell,
  Clock,
  UserPlus,
  RotateCcw,
  FileDown,
  Printer,
} from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  analyzeRow,
  complianceScore,
  fmtDate,
  isExpiredIssue,
  parseISO,
  rowIsActive,
  rowIssueBorderKind,
  rowIssueDotClass,
  rowIssueSurfaceClass,
  statusExpiryCol,
} from "@/lib/alerts";
import { buildDriverSearchIndex, driverSearch } from "@/lib/driver-search";
import { primaryRowForDriver } from "@/lib/driver-selectors";
import { suggestPlanForCell, toISODateLocal } from "@/lib/plan-dates";
import { isNewDriver, listScopeOf, matchesListScope, type ListScope } from "@/lib/driver-meta";
import {
  enrollmentPhase,
  healEnrollmentFilter,
  isDelCompleted,
  isEnrolled,
  matchesEnrollmentFilter,
  type EnrollmentFilterId,
} from "@/lib/dmv-enrollment";
import {
  CLEARINGHOUSE_QUERY_FILTERS,
  QUERIES_COLS,
  matchesClearinghouseQueryFilter,
  rowHasMultipleActive,
  type ClearinghouseQueryFilter,
} from "@/lib/clearinghouse-queries";
import {
  downloadNeedsReviewAnnualCsv,
  printDmvEnrollmentRoster,
} from "@/lib/driver-print-exports";
import { cellsOf, headersOf, rowsOf, sectionById, type QueryType } from "@/lib/sections";
import {
  addRowForDriver,
  deleteDriver,
  patchSection,
  setAnnualQueryTypeBatch,
  setCell,
  setRowHeight,
  useData,
} from "@/lib/store";
import { isLinkedPreEmploymentStatus } from "@/lib/driver-hr/preemployment-document-status";
import { ActiveToggle, DateCell, EditableText, LicenseStateCell, StatusToggle } from "./cells";
import { AddDriverDialog } from "./AddDriverDialog";
import { FuturePlanCell } from "./FuturePlanCell";
import { ListScopeFilter } from "./ListScopeFilter";
import { TempNotesBadge } from "./TempNotesBadge";
import { DensityToggle } from "./DensityToggle";
import { FilterGroup, FilterRack } from "./FilterRack";
import { useDensity } from "@/lib/density";
import {
  defaultAlertsOnly,
  defaultDataTableEmployment,
} from "@/lib/compliance-default-filters";
import {
  loadDataTablePrefs,
  resetComplianceDefaultFilterStorage,
  saveDataTablePrefs,
} from "@/lib/uiprefs";
import { useWorkMode } from "@/lib/workmode";
import { useViewMode } from "@/lib/viewmode";
import { setResizeLock, useResizeLock } from "@/lib/resizelock";
import { Lock, Unlock } from "lucide-react";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

/** Work Mode chip labels — shorter so Clearinghouse fits one dense row. */
const CH_FILTER_SHORT: Partial<Record<ClearinghouseQueryFilter, string>> = {
  all: "All",
  pre_employment: "Pre-Emp",
  annual_limited: "Ann Lim",
  annual_full: "Ann Full",
  current: "Current",
  historical: "Old",
  multiple_active: "Multi",
  missing_required: "Missing",
  annual_due_soon: "Due Soon",
  needs_review: "Review",
};

/** Employment filter — "Show all" excludes New Drivers (use New scope instead). */
type Filter = "all" | "active" | "inactive";
/** The six main sections that must list the same drivers line by line. */
const CORE = ["dmv", "medical", "queries", "ssccdl", "docs", "info"];
const MEDICAL_EXPIRY_COLUMN = "medical-expiry";
const MEDICAL_EXPIRY_WIDTH = 110;

/** Compact DMV filter chips aligned to the DEL / Enrolled pills. */
const ENROLLMENT_FILTERS: { id: EnrollmentFilterId; label: string }[] = [
  { id: "all", label: "All" },
  { id: "del", label: "DEL" },
  { id: "enrolled", label: "Enrolled" },
  { id: "enrolled_only", label: "Enrolled−DEL" },
];

export function DataTable({
  sectionId,
  focusRow,
}: {
  sectionId: string;
  focusRow?: string | undefined;
}) {
  const data = useData();
  const def = sectionById(sectionId)!;
  const rawSec = data.sections[sectionId];
  // Corrupt/missing cloud section must not crash the table shell (hooks still run).
  const sectionMissing = !rawSec || !Array.isArray(rawSec.rows);
  const sec = sectionMissing
    ? {
        headers: [] as string[],
        widths: [] as number[],
        hidden: [] as boolean[],
        rows: [],
        dismissed: [] as string[],
      }
    : rawSec;
  const [q, setQ] = useState("");
  // Employment + Issues: universal defaults on enter — never restore from storage.
  const [filter, setFilterState] = useState<Filter>(() => defaultDataTableEmployment(sectionId));
  const [listScope, setListScopeState] = useState<ListScope>(
    () => loadDataTablePrefs(sectionId).listScope ?? "company",
  );
  const [enrollmentFilter, setEnrollmentFilterState] = useState<EnrollmentFilterId>(
    () =>
      sectionId === "dmv"
        ? healEnrollmentFilter(loadDataTablePrefs(sectionId).enrollmentFilter)
        : "all",
  );
  const [chQueryFilter, setChQueryFilterState] = useState<ClearinghouseQueryFilter>(
    () =>
      sectionId === "queries"
        ? (loadDataTablePrefs(sectionId).clearinghouseQueryFilter ?? "all")
        : "all",
  );
  const [alertsOnly, setAlertsOnlyState] = useState(() => defaultAlertsOnly());
  const [issueWindow, setIssueWindow] = useState<"all" | "expired" | "expiring">("all");
  const expiredOnly = issueWindow === "expired";
  const expiringOnly = sectionId === "dmv" && issueWindow === "expiring";
  /** Only Issues: drop fixed rows immediately instead of waiting for Refresh (#27). */
  const [autoCollapseFixed, setAutoCollapseFixed] = useState(
    () => Boolean(loadDataTablePrefs(sectionId).autoCollapseFixed),
  );
  /** Queries batch selection for Annual type mark (#39). */
  const [batchIds, setBatchIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    resetComplianceDefaultFilterStorage();
    const p = loadDataTablePrefs(sectionId);
    setFilterState(defaultDataTableEmployment(sectionId));
    setListScopeState(p.listScope ?? "company");
    setEnrollmentFilterState(
      sectionId === "dmv" ? healEnrollmentFilter(p.enrollmentFilter) : "all",
    );
    setChQueryFilterState(
      sectionId === "queries" ? (p.clearinghouseQueryFilter ?? "all") : "all",
    );
    setAlertsOnlyState(defaultAlertsOnly());
    setIssueWindow("all");
    setAutoCollapseFixed(Boolean(p.autoCollapseFixed));
    setBatchIds(new Set());
  }, [sectionId]);
  const setFilter = (v: Filter) => {
    // In-section only — do not persist Employment (re-entry restores Active).
    setFilterState(v);
  };
  const setListScope = (v: ListScope) => {
    setListScopeState(v);
    saveDataTablePrefs(sectionId, { listScope: v });
  };
  const setEnrollmentFilter = (v: EnrollmentFilterId) => {
    setEnrollmentFilterState(v);
    if (sectionId === "dmv") saveDataTablePrefs(sectionId, { enrollmentFilter: v });
  };
  const setChQueryFilter = (v: ClearinghouseQueryFilter) => {
    setChQueryFilterState(v);
    if (sectionId === "queries") {
      saveDataTablePrefs(sectionId, { clearinghouseQueryFilter: v });
    }
  };
  // rows shown under "Only Issues" stay on screen after being fixed, until Refresh
  const keepRef = useRef(new Set<string>());
  const [keepTick, setKeepTick] = useState(0);
  useEffect(() => {
    keepRef.current = new Set();
  }, [sectionId]);
  const setAlertsOnly = (v: boolean) => {
    // In-section only — do not persist Issues (re-entry restores Show All).
    keepRef.current = new Set();
    setAlertsOnlyState(v);
    setIssueWindow("all");
  };
  const filtersAtDefaults =
    filter === defaultDataTableEmployment(sectionId) &&
    listScope === "company" &&
    !alertsOnly &&
    enrollmentFilter === "all" &&
    chQueryFilter === "all" &&
    !asText(q).trim();
  const resetFilters = () => {
    setFilterState(defaultDataTableEmployment(sectionId));
    setListScopeState("company");
    setEnrollmentFilterState("all");
    setChQueryFilterState("all");
    setAlertsOnlyState(false);
    setIssueWindow("all");
    keepRef.current = new Set();
    setQ("");
    saveDataTablePrefs(sectionId, {
      listScope: "company",
      ...(sectionId === "dmv" ? { enrollmentFilter: "all" as const } : {}),
      ...(sectionId === "queries" ? { clearinghouseQueryFilter: "all" as const } : {}),
    });
  };
  const [showRules, setShowRules] = useState(true);
  const work = useWorkMode();
  const view = useViewMode();
  const density = useDensity();
  const rlock = useResizeLock();
  const [editHead, setEditHead] = useState<number | null>(null);
  const [headDraft, setHeadDraft] = useState("");
  const [widths, setWidths] = useState(Array.isArray(sec.widths) ? sec.widths : []);
  const [addOpen, setAddOpen] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && setSel(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  useEffect(() => setWidths(Array.isArray(sec.widths) ? sec.widths : []), [sec.widths]);

  const safeRows = Array.isArray(sec.rows) ? sec.rows : [];
  const safeHeaders = headersOf(sec);
  const safeHidden = Array.isArray(sec.hidden) ? sec.hidden : [];

  const analyzed = useMemo(
    () =>
      safeRows.map((r) => ({
        row: r,
        ...analyzeRow(def, safeHeaders, r),
        active: rowIsActive(def, r, data),
      })),
    [safeRows, safeHeaders, def, data],
  );
  // one main name per driver (first main section that has them) so rows sort identically everywhere
  const nameOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const id of [...CORE, "inactive"]) {
      const rows = data.sections[id]?.rows;
      if (!Array.isArray(rows)) continue;
      for (const r of rows) {
        const name = cellsOf(r)[0]?.trim();
        if (!m.has(r.driverId) && name) m.set(r.driverId, name);
      }
    }
    return m;
  }, [data]);
  const canon = (r: { driverId: string; cells?: unknown }) =>
    nameOf.get(r.driverId) ?? (cellsOf(r)[0] ?? "").trim();
  const scopeCounts = useMemo(() => {
    const c: Record<ListScope, number> = { company: 0, owner_operator: 0, new: 0 };
    for (const a of analyzed) c[listScopeOf(data, a.row.driverId)]++;
    return c;
  }, [analyzed, data]);
  const searchIndex = useMemo(() => buildDriverSearchIndex(data), [data]);
  const matchSearch = driverSearch(asText(q));
  const scopedRows = analyzed.filter((a) => {
    // reactivated drivers no longer appear in Inactive Drivers
    if (sectionId === "inactive" && a.active) return false;
    // New Drivers never appear in company/OO employment lists (including Show all).
    if (!matchesListScope(data, a.row.driverId, listScope)) return false;
    if (listScope !== "new") {
      if (filter === "active" && !a.active) return false;
      if (filter === "inactive" && a.active) return false;
    }
    if (sectionId === "dmv") return matchesEnrollmentFilter(a.row, enrollmentFilter);
    if (sectionId === "queries") return matchesClearinghouseQueryFilter(a.row, chQueryFilter);
    return true;
  });
  const matchesSearch = (a: (typeof analyzed)[number]) => {
    const searchableCells = asText(q).trim()
      ? cellsOf(a.row).filter((_, column) => def.types[column] !== "secret")
      : [];
    return matchSearch(searchIndex.get(a.row.driverId), searchableCells) > 0;
  };
  // DMV's status and expiry cell tones already apply the yellow date rules.
  const expiringRows = sectionId === "dmv"
    ? scopedRows.filter((a) => (a.cellTone[2] === "warn" || a.cellTone[3] === "warn") && matchesSearch(a))
    : [];
  const expiringCount = new Set(expiringRows.map((a) => a.row.driverId)).size;
  const rows = (expiringOnly ? expiringRows : scopedRows.filter((a) => {
      if (alertsOnly) {
        const hasIssues = a.issues.length > 0;
        const hasExpired = a.issues.some(isExpiredIssue);
        if (expiredOnly) {
          if (hasExpired) keepRef.current.add(a.row.id);
          else if (autoCollapseFixed) {
            keepRef.current.delete(a.row.id);
            return false;
          } else if (!keepRef.current.has(a.row.id)) return false;
        } else if (hasIssues) {
          keepRef.current.add(a.row.id);
        } else if (autoCollapseFixed) {
          keepRef.current.delete(a.row.id);
          return false;
        } else if (!keepRef.current.has(a.row.id)) {
          return false;
        }
      }
      return matchesSearch(a);
    }))
    .sort((a, b) =>
      // A–Z by the driver's main name, same in every section (display only; stored order unchanged)
      canon(a.row).localeCompare(canon(b.row), undefined, { sensitivity: "base" }),
    );
  // drivers who are in other main sections but missing here — shown in place so every section lines up
  const missing = useMemo(() => {
    if (!CORE.includes(sectionId)) return [];
    const dismissed = Array.isArray(sec.dismissed) ? sec.dismissed : [];
    const here = new Set([...safeRows.map((r) => r.driverId), ...dismissed]);
    const out = new Map<string, string>();
    for (const id of CORE)
      for (const r of rowsOf(data.sections[id])) {
        if (here.has(r.driverId) || out.has(r.driverId)) continue;
        if (!matchesListScope(data, r.driverId, listScope)) continue;
        out.set(r.driverId, nameOf.get(r.driverId) ?? cellsOf(r)[0]);
      }
    return [...out].map(([driverId, name]) => ({ driverId, name }));
  }, [data, sec, sectionId, nameOf, listScope, safeRows]);
  const showMissing = listScope !== "new" && filter === "all" && !alertsOnly;
  const shownMissing = showMissing
    ? missing.filter((m) => matchSearch(searchIndex.get(m.driverId)) > 0)
    : [];
  type Item =
    { kind: "row"; a: (typeof rows)[number] } | { kind: "missing"; driverId: string; name: string };
  const items: Item[] = [
    ...rows.map((a) => ({ kind: "row" as const, a })),
    ...shownMissing.map((m) => ({ kind: "missing" as const, ...m })),
  ].sort((x, y) => {
    const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));
    const nx = x.kind === "row" ? canon(x.a.row) : asText(x.name).trim();
    const ny = y.kind === "row" ? canon(y.a.row) : asText(y.name).trim();
    return nx.localeCompare(ny, undefined, { sensitivity: "base" });
  });
  void keepTick;
  const fixedIds = new Set(
    alertsOnly ? rows.filter((a) => !a.issues.length).map((a) => a.row.id) : [],
  );
  // Ordinary "Only Issues" count: company active only (excludes New + Owner Op).
  const alertCount = analyzed.filter(
    (a) => a.active && a.issues.length && matchesListScope(data, a.row.driverId, "company"),
  ).length;
  const expiredAlertCount = analyzed.filter(
    (a) =>
      a.active &&
      a.issues.some(isExpiredIssue) &&
      matchesListScope(data, a.row.driverId, "company"),
  ).length;
  const enrollmentCounts = useMemo(() => {
    const c = { all: 0, del: 0, enrolled: 0, enrolled_only: 0 };
    if (sectionId !== "dmv") return c;
    for (const a of analyzed) {
      if (!matchesListScope(data, a.row.driverId, listScope)) continue;
      c.all++;
      if (isDelCompleted(a.row)) c.del++;
      if (isEnrolled(a.row)) c.enrolled++;
      if (enrollmentPhase(a.row) === "enrolled_only") c.enrolled_only++;
    }
    return c;
  }, [analyzed, data, listScope, sectionId]);
  const needsReviewCount = useMemo(() => {
    if (sectionId !== "queries") return 0;
    return analyzed.filter(
      (a) =>
        matchesListScope(data, a.row.driverId, listScope) &&
        matchesClearinghouseQueryFilter(a.row, "needs_review"),
    ).length;
  }, [analyzed, data, listScope, sectionId]);
  const multiActiveCount = useMemo(() => {
    if (sectionId !== "queries") return 0;
    return analyzed.filter(
      (a) =>
        matchesListScope(data, a.row.driverId, listScope) && rowHasMultipleActive(a.row),
    ).length;
  }, [analyzed, data, listScope, sectionId]);
  const annualDueSoonFirstId = useMemo(() => {
    if (sectionId !== "queries") return null;
    const hit = analyzed.find(
      (a) =>
        matchesListScope(data, a.row.driverId, listScope) &&
        matchesClearinghouseQueryFilter(a.row, "annual_due_soon"),
    );
    return hit?.row.id ?? null;
  }, [analyzed, data, listScope, sectionId]);
  const firstDelNeededId = useMemo(() => {
    if (sectionId !== "dmv") return null;
    const hit = analyzed.find(
      (a) =>
        a.active &&
        matchesListScope(data, a.row.driverId, listScope) &&
        !isDelCompleted(a.row),
    );
    return hit?.row.id ?? null;
  }, [analyzed, data, listScope, sectionId]);
  const jumpToRow = (id: string | null) => {
    if (!id) return;
    setSel(id);
    requestAnimationFrame(() => {
      document.getElementById("row-" + id)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  useEffect(() => {
    if (!focusRow) return;
    setFilter("all");
    setAlertsOnly(false);
    if (sectionId === "dmv") setEnrollmentFilter("all");
    setQ("");
    const t = setTimeout(() => {
      const el = document.getElementById("row-" + focusRow);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.remove("animate-flash");
        void el.offsetWidth;
        el.classList.add("animate-flash");
      }
    }, 150);
    return () => clearTimeout(t);
  }, [focusRow]);

  const visible = def.types.map((_, i) => !safeHidden[i]);
  // Status (Active/Inactive) column is always shown last; stored data order is unchanged
  const order = def.types
    .map((_, i) => i)
    .sort((a, b) => Number(def.types[a] === "active") - Number(def.types[b] === "active"));
  // Presentation only. The saved DMV column indices and row data stay independent.
  const displayColumns = order.flatMap((i): (number | typeof MEDICAL_EXPIRY_COLUMN)[] => {
    const columns = visible[i] ? [i] : [];
    if (sectionId === "dmv" && i === 3) return [...columns, MEDICAL_EXPIRY_COLUMN];
    return columns;
  });

  function startColResize(e: React.MouseEvent, i: number) {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = widths[i];
    let latest = widths;
    const move = (ev: MouseEvent) => {
      latest = widths.map((w, j) => (j === i ? Math.max(60, w0 + ev.clientX - x0) : w));
      setWidths(latest);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      patchSection(sectionId, { widths: latest });
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }
  function startRowResize(e: React.MouseEvent, rowId: string) {
    e.preventDefault();
    const tr = (e.currentTarget as HTMLElement).closest("tr")!;
    const y0 = e.clientY;
    const h0 = tr.getBoundingClientRect().height;
    let h = h0;
    const move = (ev: MouseEvent) => {
      h = Math.max(36, h0 + ev.clientY - y0);
      tr.style.height = h + "px";
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      setRowHeight(sectionId, rowId, Math.round(h));
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }

  if (sectionMissing) {
    return (
      <div className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
        This section is unavailable (missing or corrupt cloud data). Sync again or restore a backup
        — other sections are unaffected.
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col",
        work || density === "compact" ? "gap-2" : "gap-3",
      )}
    >
      {/* Alert rules */}
      {!work && (
        <div className="rounded-xl border border-primary/30 bg-card shadow-card">
          <button
            type="button"
            onClick={() => setShowRules(!showRules)}
            className="flex w-full items-center justify-between px-4 py-2 text-left"
          >
            <span className="flex items-center gap-2 font-display text-base font-bold">
              <Info className="size-5 text-primary" /> How alerts work in {asText(def.title)}
            </span>
            <span className="flex items-center gap-1 text-sm font-semibold text-muted-foreground">
              {showRules ? "Hide" : "Show"}{" "}
              <ChevronUp className={cn("size-4 transition", !showRules && "rotate-180")} />
            </span>
          </button>
          {showRules && (
            <ul className="grid gap-2 px-5 pb-4 md:grid-cols-2">
              {(Array.isArray(def.rules) ? def.rules : []).map((r) => (
                <li
                  key={r}
                  className="rounded-lg border border-primary/20 bg-accent/40 px-3 py-1.5 text-sm font-medium"
                >
                  {r}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Toolbar — Work Mode uses a compact filter strip (no bulky labels/Density) */}
      <div className={cn("tracker-toolbar", work && "tracker-toolbar-work")}>
        <div className={cn("relative flex-1", work ? "min-w-40 max-w-xs" : "min-w-72")}>
          <Search
            className={cn(
              "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground",
              work ? "left-2.5 size-3.5" : "left-3.5 size-5",
            )}
          />
          <input
            value={asText(q)}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${asText(def.title)}…`}
            className="tracker-search"
            aria-label={`Search ${asText(def.title)}`}
          />
        </div>
        <FilterRack compact={work}>
          <FilterGroup label="Scope" hideLabel={work}>
            <ListScopeFilter value={listScope} onChange={setListScope} counts={scopeCounts} />
          </FilterGroup>
          {listScope !== "new" && (
            <FilterGroup label="Employment" hideLabel={work}>
              <div className="tracker-filter-group" role="group" aria-label="Employment filter">
                {(["all", "active", "inactive"] as Filter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilter(f)}
                    onDoubleClick={() => setFilter(defaultDataTableEmployment(sectionId))}
                    aria-pressed={filter === f}
                    title="Double-click any chip to reset Employment to default"
                    className={cn(
                      "tracker-filter-btn capitalize",
                      filter === f && "tracker-filter-btn-on",
                    )}
                  >
                    {f === "all" ? "Show all" : f}
                  </button>
                ))}
              </div>
            </FilterGroup>
          )}
          <FilterGroup label="Issues" hideLabel={work}>
            <div
              className="tracker-filter-group border-danger/30"
              role="group"
              aria-label="Issues filter"
            >
              <button
                type="button"
                onClick={() => setAlertsOnly(false)}
                onDoubleClick={() => setAlertsOnly(false)}
                aria-pressed={!alertsOnly}
                title="Double-click Issues chips to clear back to Show All"
                className={cn(
                  "tracker-filter-btn",
                  !alertsOnly ? "bg-ink text-ink-foreground" : "",
                )}
              >
                Show All
              </button>
              <button
                type="button"
                onClick={() => setAlertsOnly(true)}
                onDoubleClick={() => setAlertsOnly(false)}
                aria-pressed={alertsOnly && issueWindow === "all"}
                title="Show only drivers with expired, expiring, missing, applied or note items · double-click to clear"
                className={cn(
                  "tracker-filter-btn inline-flex items-center gap-1",
                  alertsOnly && issueWindow === "all" ? "bg-danger text-primary-foreground" : "text-danger",
                )}
              >
                <Bell className={work ? "size-3" : "size-4"} /> Only Issues ({alertCount})
              </button>
              {alertsOnly && (
                <button
                  type="button"
                  onClick={() => {
                    keepRef.current = new Set();
                    setIssueWindow(expiredOnly ? "all" : "expired");
                  }}
                  onDoubleClick={() => setAlertsOnly(false)}
                  aria-pressed={expiredOnly}
                  data-expired-only
                  title="Narrow Only Issues to expired dates only · double-click to clear Issues"
                  className={cn(
                    "tracker-filter-btn inline-flex items-center gap-1",
                    expiredOnly ? "bg-danger text-primary-foreground" : "text-danger",
                  )}
                >
                  Expired only ({expiredAlertCount})
                </button>
              )}
              {sectionId === "dmv" && (
                <button
                  type="button"
                  onClick={() => {
                    setAlertsOnly(!expiringOnly);
                    if (!expiringOnly) setIssueWindow("expiring");
                  }}
                  aria-pressed={expiringOnly}
                  title="Show drivers with a yellow DMV expiration warning"
                  className={cn(
                    "tracker-filter-btn inline-flex items-center gap-1",
                    expiringOnly ? "bg-warn-soft text-warn ring-1 ring-warn" : "text-warn",
                  )}
                >
                  <Clock className={work ? "size-3" : "size-4"} /> Expiring Soon ({expiringCount})
                </button>
              )}
            </div>
          </FilterGroup>
          {sectionId === "dmv" && (
            <FilterGroup label="Enrollment" hideLabel={work}>
              <div className="tracker-filter-group flex-wrap" role="group" aria-label="Enrollment filter">
                {ENROLLMENT_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setEnrollmentFilter(f.id)}
                    onDoubleClick={() => setEnrollmentFilter("all")}
                    aria-pressed={enrollmentFilter === f.id}
                    data-enrollment-filter={f.id}
                    title={
                      f.id === "enrolled_only"
                        ? "Audit: Enrolled ON without DEL completed · double-click to clear"
                        : `${f.label} · double-click to clear Enrollment filter`
                    }
                    className={cn(
                      "tracker-filter-btn",
                      enrollmentFilter === f.id && "tracker-filter-btn-on",
                    )}
                  >
                    {f.label}{" "}
                    <span className="opacity-75" data-enrollment-count={f.id}>
                      {enrollmentCounts[f.id]}
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  data-open-first-del
                  disabled={!firstDelNeededId}
                  onClick={() => jumpToRow(firstDelNeededId)}
                  className="tracker-filter-btn text-xs disabled:opacity-50"
                  title="Scroll to first company active row still needing DEL"
                >
                  Open first DEL-needed
                </button>
                <button
                  type="button"
                  data-print-enrollment-roster
                  onClick={() => {
                    if (printDmvEnrollmentRoster(data)) {
                      toast.success("DMV enrollment roster opened for print");
                    } else {
                      toast.error("Could not open print window — allow pop-ups");
                    }
                  }}
                  className="tracker-filter-btn inline-flex items-center gap-1 text-xs"
                  title="Print DMV DEL / Enrolled roster for audit day"
                >
                  <Printer className={work ? "size-3" : "size-3.5"} /> Print roster
                </button>
              </div>
            </FilterGroup>
          )}
          {sectionId === "queries" && (
            <FilterGroup label="Clearinghouse" hideLabel={work}>
              <div
                className="tracker-filter-group flex-wrap"
                role="group"
                aria-label="Clearinghouse query filter"
              >
                {CLEARINGHOUSE_QUERY_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setChQueryFilter(f.id);
                      if (f.id === "annual_due_soon") jumpToRow(annualDueSoonFirstId);
                    }}
                    onDoubleClick={() => setChQueryFilter("all")}
                    aria-pressed={chQueryFilter === f.id}
                    data-ch-filter={f.id}
                    title={
                      f.id === "needs_review"
                        ? `${f.label} (${needsReviewCount}) — Annual type unset or review flags · double-click to clear`
                        : f.id === "annual_due_soon"
                          ? "Jump to first Annual Due Soon row · double-click to clear"
                          : f.id === "multiple_active"
                            ? `Multiple Active (${multiActiveCount}) · double-click to clear`
                            : `${f.label} · double-click to clear`
                    }
                    className={cn(
                      "tracker-filter-btn",
                      chQueryFilter === f.id && "tracker-filter-btn-on",
                    )}
                  >
                    {work ? (CH_FILTER_SHORT[f.id] ?? f.label) : f.label}
                    {f.id === "needs_review" && (
                      <span className="ml-1 opacity-75" data-needs-review-count>
                        {needsReviewCount}
                      </span>
                    )}
                    {f.id === "multiple_active" && (
                      <span className="ml-1 opacity-75" data-multi-active-count>
                        {multiActiveCount}
                      </span>
                    )}
                  </button>
                ))}
                <button
                  type="button"
                  data-export-needs-review-csv
                  onClick={() => {
                    const n = downloadNeedsReviewAnnualCsv(data);
                    toast.success(
                      n
                        ? `Needs Review Annual CSV downloaded (${n})`
                        : "Needs Review Annual CSV downloaded (empty)",
                    );
                  }}
                  className="tracker-filter-btn inline-flex items-center gap-1 text-xs"
                  title="Export CSV of Needs Review Annual types for morning FMCSA session"
                >
                  <FileDown className={work ? "size-3" : "size-3.5"} /> Review CSV
                </button>
              </div>
            </FilterGroup>
          )}
          {!work && (
            <FilterGroup label="Density">
              <DensityToggle />
            </FilterGroup>
          )}
        </FilterRack>
        {alertsOnly && (
          <button
            type="button"
            data-auto-collapse-fixed
            aria-pressed={autoCollapseFixed}
            onClick={() => {
              const next = !autoCollapseFixed;
              setAutoCollapseFixed(next);
              saveDataTablePrefs(sectionId, { autoCollapseFixed: next });
              if (next) {
                keepRef.current = new Set();
                setKeepTick((t) => t + 1);
              }
            }}
            title="When on, fixed Only Issues rows drop off immediately (optional)"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-sm font-bold",
              autoCollapseFixed
                ? "border-ok/40 bg-ok-soft text-ok"
                : "border-border bg-card text-muted-foreground hover:border-primary",
            )}
          >
            Auto-collapse {autoCollapseFixed ? "ON" : "OFF"}
          </button>
        )}
        {alertsOnly && fixedIds.size > 0 && !autoCollapseFixed && (
          <button
            type="button"
            onClick={() => {
              keepRef.current = new Set();
              setKeepTick((t) => t + 1);
            }}
            title="Remove fixed drivers from this list"
            className="inline-flex items-center gap-1.5 rounded-xl border-2 border-ok/40 bg-ok-soft px-3 py-1.5 text-sm font-bold text-ok"
          >
            <Check className="size-4" /> {fixedIds.size} fixed — Refresh list
          </button>
        )}
        {sectionId === "queries" && batchIds.size > 0 && !view && (
          <div
            data-batch-annual-bar
            className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border-2 border-primary/30 bg-accent/40 px-2 py-1"
          >
            <span className="px-1 text-xs font-bold">{batchIds.size} selected</span>
            {(["limited", "full"] as QueryType[]).map((t) => (
              <button
                key={t}
                type="button"
                data-batch-annual={t}
                onClick={() => {
                  setAnnualQueryTypeBatch([...batchIds], t);
                  toast.success(
                    `Marked ${batchIds.size} row${batchIds.size === 1 ? "" : "s"} Annual ${t === "full" ? "Full" : "Limited"}`,
                  );
                  setBatchIds(new Set());
                }}
                className="tracker-filter-btn capitalize"
              >
                Mark {t}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setBatchIds(new Set())}
              className="tracker-filter-btn text-xs"
            >
              Clear selection
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={resetFilters}
          disabled={filtersAtDefaults}
          title="Reset scope, employment, issues, section filters, and search"
          data-reset-filters
          className="inline-flex h-10 items-center gap-2 rounded-xl border-2 bg-card px-4 text-sm font-bold shadow-card hover:border-primary disabled:cursor-default disabled:opacity-50"
        >
          <RotateCcw className={work ? "size-3.5" : "size-4"} /> Reset filters
        </button>
        <button
          type="button"
          onClick={() => setResizeLock(!rlock)}
          title="Lock column and row sizes so they can't be changed by accident"
          className={cn(
            "inline-flex h-10 items-center gap-2 rounded-xl border-2 px-4 text-sm font-bold shadow-card",
            rlock
              ? "border-primary bg-brand text-primary-foreground"
              : "bg-card hover:border-primary",
          )}
        >
          {rlock ? <Lock className="size-4" /> : <Unlock className="size-4" />} Resize:{" "}
          {rlock ? "Locked" : "Unlocked"}
        </button>
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex h-10 items-center gap-2 rounded-xl border-2 bg-card px-4 text-sm font-bold shadow-card hover:border-primary"
            >
              <Columns3 className="size-4" /> Show / hide columns
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-80 p-3" align="end">
            <p className="mb-2 text-sm font-bold">Columns</p>
            <div className="grid gap-1.5">
              {safeHeaders.map((h, i) => (
                <label
                  key={i}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
                >
                  <input
                    type="checkbox"
                    checked={visible[i]}
                    disabled={i === 0}
                    onChange={() =>
                      patchSection(sectionId, {
                        hidden: safeHidden.map((x, j) => (j === i ? !x : x)),
                      })
                    }
                    className="size-4 accent-primary"
                  />
                  {h.trim() || `Column ${i + 1}`}
                </label>
              ))}
            </div>
            <button
              type="button"
              onClick={() => patchSection(sectionId, { hidden: safeHidden.map(() => false) })}
              className="mt-2 w-full rounded-lg bg-muted py-1.5 text-sm font-semibold"
            >
              Show all columns
            </button>
          </PopoverContent>
        </Popover>
        {def.inWizard && !view && (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="ui-press inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-5 text-base font-bold text-primary-foreground shadow-pop hover:brightness-105"
          >
            <UserPlus className="size-5" /> Add Driver
          </button>
        )}
      </div>
      {!filtersAtDefaults && (
        <div
          data-filter-mini-bar
          className="sticky top-0 z-20 flex flex-wrap items-center gap-2 rounded-xl border-2 border-primary/20 bg-card/95 px-3 py-2 text-sm shadow-card backdrop-blur-sm"
        >
          <span className="font-bold text-muted-foreground">Active filters:</span>
          <span className="font-semibold" data-filter-summary>
            {[
              listScope === "company"
                ? "Company"
                : listScope === "owner_operator"
                  ? "Owner Op"
                  : "New",
              filter === "all" ? "Show all" : filter === "active" ? "Active" : "Inactive",
              expiringOnly ? "Expiring Soon" : alertsOnly ? (expiredOnly ? "Expired only" : "Only Issues") : null,
              sectionId === "dmv" && enrollmentFilter !== "all"
                ? `Enrollment: ${ENROLLMENT_FILTERS.find((f) => f.id === enrollmentFilter)?.label ?? enrollmentFilter}`
                : null,
              sectionId === "queries" && chQueryFilter !== "all"
                ? `CH: ${CLEARINGHOUSE_QUERY_FILTERS.find((f) => f.id === chQueryFilter)?.label ?? chQueryFilter}`
                : null,
              asText(q).trim() ? `Search “${asText(q).trim()}”` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <button
            type="button"
            onClick={resetFilters}
            data-reset-filters-mini
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg border-2 bg-card px-3 py-1 text-xs font-bold hover:border-primary"
          >
            <RotateCcw className="size-3.5" /> Reset
          </button>
        </div>
      )}
      {!work && (
        <p className="-mt-1 text-sm text-muted-foreground">
          Showing <b className="text-foreground">{rows.length}</b> of {safeRows.length} rows · drag
          column edges or the row grip to resize · click any cell to edit, then press the green ✓
          {missing.length > 0 && (
            <>
              {" "}
              ·{" "}
              <b className="text-warn">
                {missing.length} driver{missing.length > 1 ? "s" : ""} missing here
              </b>{" "}
              (highlighted in the list)
            </>
          )}
        </p>
      )}

      {/* Table */}
      <div
        className={cn(
          "ui-lift ui-row-hover tracker-table-wrap",
          density === "compact" && "tracker-table-compact",
        )}
      >
        <table
          className="tracker-table table-fixed border-separate border-spacing-0"
          style={{
            width: 70 + widths.reduce((a, w, i) => a + (visible[i] ? w : 0), 0) + 60
              + (sectionId === "dmv" ? MEDICAL_EXPIRY_WIDTH : 0),
          }}
          aria-label={`${asText(def.title)} driver rows`}
        >
          <colgroup>
            <col style={{ width: sectionId === "queries" && !view ? 92 : 70 }} />
            {displayColumns.map((i) => (
              <col key={i} style={{ width: i === MEDICAL_EXPIRY_COLUMN ? MEDICAL_EXPIRY_WIDTH : widths[i] }} />
            ))}
            <col style={{ width: 60 }} />
          </colgroup>
          <thead className="sticky top-0 z-20">
            <tr className="bg-brand text-primary-foreground">
              <th
                scope="col"
                className="sticky left-0 z-30 bg-brand px-2.5 py-2 text-left text-base font-extrabold"
              >
                {sectionId === "queries" && !view ? (
                  <span className="inline-flex items-center gap-1.5" title="Select rows to batch-mark Annual type">
                    <input
                      type="checkbox"
                      data-batch-select-all
                      aria-label="Select all visible rows for batch Annual mark"
                      checked={
                        rows.length > 0 && rows.every((a) => batchIds.has(a.row.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setBatchIds(new Set(rows.map((a) => a.row.id)));
                        } else {
                          setBatchIds(new Set());
                        }
                      }}
                      className="size-4 accent-primary"
                    />
                    #
                  </span>
                ) : (
                  "#"
                )}
              </th>
              {displayColumns.map((i) => {
                if (i === MEDICAL_EXPIRY_COLUMN) {
                  return (
                    <th key={i} scope="col" title="Read-only date from Medical Certificate"
                      className="border-l border-ink-foreground/10 px-2.5 py-2 text-left text-sm font-extrabold">
                      Medical Exp.
                    </th>
                  );
                }
                const h = safeHeaders[i];
                return (
                      <th
                        key={i}
                        scope="col"
                        className={cn(
                          "relative border-l border-ink-foreground/10 px-2.5 py-2 text-left align-middle",
                          i === 0 && "freeze-edge sticky left-[70px] z-30 bg-brand",
                        )}
                      >
                        {editHead === i ? (
                          <div className="flex items-center gap-1">
                            <input
                              autoFocus
                              data-testid={`datatable-header-edit-${i}`}
                              value={headDraft}
                              onChange={(e) => setHeadDraft(e.target.value)}
                              onInput={(e) => setHeadDraft((e.target as HTMLInputElement).value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  const next =
                                    headDraft.trim() ||
                                    (e.currentTarget as HTMLInputElement).value ||
                                    "";
                                  patchSection(sectionId, {
                                    headers: safeHeaders.map((x, j) => (j === i ? next : x)),
                                  });
                                  setEditHead(null);
                                }
                                if (e.key === "Escape") setEditHead(null);
                              }}
                              className="min-w-0 flex-1 rounded-md bg-card px-2 py-1 text-base text-foreground"
                            />
                            <button
                              type="button"
                              onClick={(e) => {
                                const dom =
                                  (e.currentTarget.previousElementSibling as HTMLInputElement | null)
                                    ?.value ?? "";
                                const next = headDraft.trim() || dom;
                                patchSection(sectionId, {
                                  headers: safeHeaders.map((x, j) => (j === i ? next : x)),
                                });
                                setEditHead(null);
                              }}
                              className="rounded-md bg-ok p-1"
                              aria-label="Save header"
                            >
                              <Check className="size-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditHead(null)}
                              className="rounded-md bg-ink-foreground/20 p-1"
                              aria-label="Cancel"
                            >
                              <X className="size-4" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (view) return;
                              setHeadDraft(h);
                              setEditHead(i);
                            }}
                            className="group flex w-full items-center gap-2 text-left text-base font-extrabold leading-tight whitespace-pre-wrap break-words"
                          >
                            {h.trim() || `Column ${i + 1}`}
                            {!view && (
                              <Pencil className="size-3.5 shrink-0 text-gold opacity-60 group-hover:opacity-100" />
                            )}
                          </button>
                        )}
                        {!rlock && (
                          <span
                            onMouseDown={(e) => startColResize(e, i)}
                            className="absolute top-0 right-0 h-full w-2 cursor-col-resize hover:bg-gold/60"
                          />
                        )}
                      </th>
                );
              })}
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {items.map((it, ri) => {
              if (it.kind === "missing")
                return (
                  <tr key={"miss-" + it.driverId} className="bg-warn-soft">
                    <td className="sticky left-0 z-10 border-b border-r border-l-4 border-foreground/35 border-l-warn bg-warn-soft px-2 py-1.5 align-top text-sm font-bold text-warn">
                      {ri + 1}
                    </td>
                    <td
                      colSpan={displayColumns.length + 1}
                      className="border-b border-foreground/35 bg-warn-soft px-3 py-2"
                    >
                      <div className="sticky left-[78px] flex flex-wrap items-center gap-3">
                        <b className="text-base text-foreground">{asText(it.name)}</b>
                        <span className="rounded-md bg-warn px-2 py-0.5 text-xs font-bold text-primary-foreground">
                          MISSING IN THIS SECTION
                        </span>
                        <span className="text-sm text-muted-foreground">
                          This driver is in other sections but not here.
                        </span>
                        {!view && (
                          <>
                            <button
                              type="button"
                              onClick={() => addRowForDriver(sectionId, it.driverId, it.name)}
                              className="inline-flex items-center gap-1 rounded-lg bg-brand px-3 py-1 text-sm font-bold text-primary-foreground hover:brightness-105"
                            >
                              <UserPlus className="size-4" /> Add to this section
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                patchSection(sectionId, {
                                  dismissed: [
                                    ...(Array.isArray(sec.dismissed) ? sec.dismissed : []),
                                    it.driverId,
                                  ],
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border bg-card px-3 py-1 text-sm font-bold text-foreground hover:bg-muted"
                            >
                              <X className="size-4" /> Not needed here
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  confirm(
                                    `Delete ${(it.name == null ? "" : typeof it.name === "string" ? it.name : String(it.name)).trim()} from ALL sections? This cannot be undone.`,
                                  )
                                )
                                  deleteDriver(it.driverId);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg px-3 py-1 text-sm font-bold text-danger hover:bg-danger-soft"
                            >
                              <Trash2 className="size-4" /> Delete driver
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              const { row, cellTone, issues, active } = it.a;
              const borderKind = rowIssueBorderKind(issues);
              const surface = rowIssueSurfaceClass(borderKind);
              return (
                <tr
                  key={row.id}
                  id={"row-" + row.id}
                  style={row.height ? { height: row.height } : undefined}
                  className={cn(
                    "group/row bg-card",
                    !active && "opacity-60",
                    sel === row.id && "row-selected",
                  )}
                >
                  <td
                    onClick={() => setSel(sel === row.id ? null : row.id)}
                    data-issue-border={borderKind}
                    title={
                      isNewDriver(data, row.driverId)
                        ? "New Driver (onboarding) — not in company lists until Move to Active"
                        : issues.length
                          ? issues.map((x) => x.label).join("\n")
                          : "Click to select this driver's row"
                    }
                    className={cn(
                      "sticky left-0 z-10 cursor-pointer select-none border-b border-r border-foreground/35 px-2 py-1.5 align-top text-sm font-bold text-foreground",
                      surface,
                      borderKind !== "none" && "border-l-4 border-l-danger text-danger",
                      borderKind === "expired" && "border-l-[6px]",
                    )}
                  >
                    <div className="relative h-full">
                      <span className="inline-flex items-center gap-1.5">
                        {sectionId === "queries" && !view && (
                          <input
                            type="checkbox"
                            data-batch-select-row={row.id}
                            aria-label={`Select ${canon(row) || "row"} for batch Annual mark`}
                            checked={batchIds.has(row.id)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              setBatchIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(row.id);
                                else next.delete(row.id);
                                return next;
                              });
                            }}
                            className="size-4 accent-primary"
                          />
                        )}
                        {ri + 1}
                      </span>
                      {isNewDriver(data, row.driverId) && (
                        <span className="mt-1 block rounded bg-info/15 px-1 text-[10px] font-bold text-info">
                          NEW
                        </span>
                      )}
                      {issues.length > 0 && (
                        <span
                          className={cn("tracker-status-dot mt-1 block", rowIssueDotClass(borderKind))}
                          title={issues.map((x) => x.label).join("\n")}
                          aria-label={`${issues.length} issue${issues.length > 1 ? "s" : ""}`}
                        />
                      )}
                    </div>
                    {!rlock && (
                      <span
                        onMouseDown={(e) => startRowResize(e, row.id)}
                        title="Drag to resize row"
                        className="absolute right-0 bottom-0 left-0 h-2 cursor-row-resize hover:bg-primary/40"
                      />
                    )}
                  </td>
                  {displayColumns.map((ci) => {
                      if (ci === MEDICAL_EXPIRY_COLUMN) {
                        const medical = primaryRowForDriver(data, "medical", row.driverId);
                        const raw = (cellsOf(medical)[2] ?? "").trim();
                        const date = parseISO(raw);
                        return (
                          <td key={ci} className={cn(
                            "whitespace-nowrap border-b border-r border-foreground/35 px-2 py-2 align-top text-sm tabular-nums",
                            surface,
                          )}>
                            {date && toISODateLocal(date) === raw ? <time dateTime={raw}>{fmtDate(date)}</time> : "—"}
                          </td>
                        );
                      }
                      const t = def.types[ci];
                      const cells = cellsOf(row);
                      const v = cells[ci] ?? "";
                      const save = (nv: string) => setCell(sectionId, row.id, ci, nv);
                      const tone = cellTone[ci];
                      const flagged = !!tone && tone !== "ok" && tone !== "muted";
                      return (
                        <td
                          key={ci}
                          className={cn(
                            "border-b border-r border-foreground/35 px-2 py-1.5 align-top text-foreground",
                            surface,
                            flagged && "tracker-cell-flag",
                            ci === 0 && "freeze-edge sticky left-[70px] z-10",
                          )}
                        >
                          {t === "name" && (
                            <span data-driver-name className="flex flex-wrap items-start gap-1.5">
                              <EditableText value={v} onSave={save} bold className="text-base" />
                              <TempNotesBadge driverId={row.driverId} className="mt-0.5" />
                              {fixedIds.has(row.id) && (
                                <span className="mt-1 shrink-0 rounded-md bg-ok-soft px-1.5 py-0.5 text-xs font-bold text-ok">
                                  Fixed ✓
                                </span>
                              )}
                            </span>
                          )}
                          {t === "name" && sectionId === "inactive" && row.offboarding && (
                            <div className="mt-2 space-y-1 rounded-md border border-border bg-card p-2 text-xs">
                              {row.offboarding.reason && (
                                <p className="break-words"><strong>Reason:</strong> {row.offboarding.reason}</p>
                              )}
                              <p><strong>Accident:</strong> {row.offboarding.accident ? "Yes" : "No"}</p>
                              <p>Removed from DMV enrollment: {row.offboarding.dmvRemoved ? "Yes" : "No"}</p>
                              <p>Removed from LoadStop: {row.offboarding.loadStopRemoved ? "Yes" : "No"}</p>
                            </div>
                          )}
                          {t === "text" && (
                            <EditableText
                              value={v}
                              onSave={save}
                              boxed={!!tone}
                              tone={tone}
                            />
                          )}
                          {t === "state" && (
                            <LicenseStateCell
                              value={v}
                              needsReview={row.licenseStateNeedsReview === true}
                              onSave={save}
                              boxed
                              tone={tone}
                            />
                          )}
                          {t === "secret" && (
                            <EditableText value={v} onSave={save} mask tone={tone} boxed={!!tone} />
                          )}
                          {t === "plan" && (
                            <FuturePlanCell
                              sectionId={sectionId}
                              rowId={row.id}
                              planCol={ci}
                              value={v}
                              onSave={save}
                              suggestion={suggestPlanForCell(sectionId, ci, row)}
                              row={row}
                              compact
                              sectionTable
                            />
                          )}
                          {(t === "note" || t === "tempnote") && (
                            <EditableText
                              value={v}
                              onSave={save}
                              boxed
                              tone={tone}
                              className={cn(
                                "border-solid text-sm placeholder:text-muted-foreground",
                                !tone && (t === "tempnote"
                                  ? "border-info/35 bg-info-soft/50"
                                  : "border-primary/30 bg-accent/40"),
                              )}
                              placeholder={
                                t === "tempnote"
                                  ? "Add temporary reminder (never highlights)"
                                  : "Add note"
                              }
                            />
                          )}
                          {t === "date" && (
                            <DateCell
                              value={v}
                              onSave={save}
                              tone={tone}
                              appliedStatus={
                                // Pair Exact Expiration with its status column (DMV / Queries Applied).
                                def.types.findIndex(
                                  (x, idx) =>
                                    x === "status" && statusExpiryCol(sectionId, idx) === ci,
                                ) >= 0
                                  ? cells[
                                      def.types.findIndex(
                                        (x, idx) =>
                                          x === "status" && statusExpiryCol(sectionId, idx) === ci,
                                      )
                                    ]
                                  : undefined
                              }
                              onSetLegacyOld={
                                sectionId === "queries" && ci === QUERIES_COLS.preEmpExpiry
                                  ? () => save("Old")
                                  : undefined
                              }
                            />
                          )}
                          {t === "status" && (
                            <StatusToggle
                              value={v}
                              options={def.statusOptions}
                              onSave={save}
                              expiryValue={(() => {
                                const exp = statusExpiryCol(sectionId, ci);
                                return exp != null ? cells[exp] : undefined;
                              })()}
                            />
                          )}
                          {t === "status" && isLinkedPreEmploymentStatus(row, ci) && (
                            <p className="mt-1 text-xs text-muted-foreground">Linked to Pre-Employment paperwork</p>
                          )}
                          {t === "active" && <ActiveToggle value={v} onSave={save} />}
                          {t === "score" && <ScoreBar value={complianceScore(row)} />}
                        </td>
                      );
                    })}
                  <td
                    className={cn(
                      "border-b border-foreground/35 px-2 py-3 align-top",
                      surface,
                    )}
                  >
                    {!view && (
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            confirm(
                              `Delete ${(cellsOf(row)[0] ?? "").trim() || "driver"} from ALL sections? This cannot be undone.`,
                            )
                          )
                            deleteDriver(row.driverId);
                        }}
                        className="rounded-lg p-2 text-muted-foreground hover:bg-danger-soft hover:text-danger"
                        aria-label="Delete driver"
                      >
                        <Trash2 className="size-5" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!items.length && (
              <tr>
                <td
                  colSpan={displayColumns.length + 2}
                  className="p-10 text-center text-lg text-muted-foreground"
                >
                  No rows match the search and current filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <AddDriverDialog open={addOpen} onOpenChange={setAddOpen} />
    </div>
  );
}

function ScoreBar({ value }: { value: number }) {
  const tone = value === 100 ? "bg-ok" : value >= 75 ? "bg-warn" : "bg-danger";
  const txt = value === 100 ? "text-ok" : value >= 75 ? "text-warn" : "text-danger";
  return (
    <div>
      <div className={cn("font-display text-xl font-extrabold", txt)}>{value}%</div>
      <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}
