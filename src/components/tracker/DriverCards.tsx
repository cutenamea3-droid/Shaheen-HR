import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Search, FolderOpen, Trash2, X, Printer, RotateCcw, AlertTriangle, FileDown } from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import {
  SECTIONS,
  cellsOf,
  formatDriverStatus,
  headersOf,
  type DriverStatus,
  type Row,
} from "@/lib/sections";
import {
  alertsMuteBanner,
  analyzeRow,
  complianceScore,
  matchesExpFilter,
  rowDriverStatus,
  rowIssueSurfaceClass,
  statusExpiryCol,
  type ExpFilter,
  type RowIssueBorderKind,
} from "@/lib/alerts";
import { buildDriverSearchIndex, driverSearch } from "@/lib/driver-search";
import { suggestPlanForCell } from "@/lib/plan-dates";
import { countTempNotes, listScopeOf, matchesListScope, type ListScope } from "@/lib/driver-meta";
import { dateOfHireOf, formatHireDateDisplay, lengthOfService } from "@/lib/driver-hr/hire-date";
import { downloadDriverDossierPdf, printDriverDossier } from "@/lib/driver-dossier";
import { downloadDriverIssuesPdf } from "@/lib/driver-issues-report";
import {
  buildDriverProfileCompletion,
  findDuplicateDriverWarnings,
  duplicateWarningForDriver,
  type DriverProfileCompletion,
  type DuplicateDriverWarning,
} from "@/lib/driver-profile-completion";
import {
  allComplianceDriverIds,
  buildDriverCardModel,
  primaryRowForDriver,
} from "@/lib/driver-selectors";
import { deleteDriver, setCell, useData } from "@/lib/store";
import { useDensity } from "@/lib/density";
import { COMPLIANCE_DEFAULT_EMPLOYMENT } from "@/lib/compliance-default-filters";
import {
  loadDriverCardsPrefs,
  resetComplianceDefaultFilterStorage,
  saveDriverCardsPrefs,
} from "@/lib/uiprefs";
import { useViewMode } from "@/lib/viewmode";
import { useWorkMode } from "@/lib/workmode";
import { ActiveToggle, DateCell, EditableText, LicenseStateCell, StatusToggle } from "./cells";
import { CompletionDetails } from "./CompletionDetails";
import { DensityToggle } from "./DensityToggle";
import { ExpirationFilter } from "./ExpirationFilter";
import { FilterGroup, FilterRack } from "./FilterRack";
import { FuturePlanCell } from "./FuturePlanCell";
import { ListScopeFilter } from "./ListScopeFilter";
import { TempNotesBadge } from "./TempNotesBadge";
import { useOptionalPortalAccount } from "./LockGate";
import { DriverOtherDocuments } from "./DriverOtherDocuments";
import { DriverManageControls } from "./DriverManageControls";
import { isLinkedPreEmploymentStatus } from "@/lib/driver-hr/preemployment-document-status";
import { DrugTestRegister } from "./driver-hr/DrugTestRegister";
import { HireDateField } from "./driver-hr/HireDateField";
import { wageDriverIds } from "@/lib/driver-hr/required-wages";
import { OnboardingWageCard, useOnboardingWageCards, wageCardIssue } from "./driver-hr/OnboardingWageCard";
import { RateCardPanel } from "./driver-hr/RateCardPanel";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

// The cards read and write the exact same rows as the sections — no copies.
const CARD_SECTIONS = SECTIONS.filter((s) => s.id !== "inactive");

interface Driver {
  driverId: string;
  name: string;
  active: boolean;
  status: DriverStatus;
  issues: number;
  issueBorder: RowIssueBorderKind;
  phone: string;
  cdl: string;
  state: string;
  /** Profile completion from saved section records (single reliable calc). */
  completion: DriverProfileCompletion;
  scope: ListScope;
  /** Section/row/col to write employment status from the cards list. */
  statusTarget?: { sectionId: string; rowId: string; col: number };
}

type StatusFilter = "active" | "leave" | "inactive" | "all";

const STATUS_BADGE: Record<DriverStatus, string> = {
  active: "bg-ok-soft text-ok",
  leave: "bg-warn-soft text-warn",
  inactive: "bg-muted text-muted-foreground",
};

export function DriverCards({
  focusDriver,
  initialScope,
  initialExp,
  initialTempNotes,
}: {
  focusDriver?: string | undefined;
  initialScope?: ListScope;
  initialExp?: ExpFilter;
  initialTempNotes?: boolean;
} = {}) {
  const data = useData();
  const navigate = useNavigate();
  const prefs = loadDriverCardsPrefs();
  const [q, setQ] = useState("");
  const [issuesOnly, setIssuesOnly] = useState(false);
  // Employment: universal Active on enter (temp-notes deep-link widens to All in-session).
  const [statusFilter, setStatusFilterState] = useState<StatusFilter>(() =>
    initialTempNotes ? "all" : COMPLIANCE_DEFAULT_EMPLOYMENT,
  );
  const [listScope, setListScopeState] = useState<ListScope>(
    () => initialScope ?? prefs.listScope ?? "company",
  );
  const [exp, setExpState] = useState<ExpFilter>(() => initialExp ?? prefs.exp ?? "all");
  const [tempNotesOnly, setTempNotesOnlyState] = useState(
    () => initialTempNotes ?? prefs.tempNotesOnly ?? false,
  );
  /** Keep deep-link search in sync so Reset/reload cannot resurrect stale exp/scope. */
  const syncDriversSearch = (next: {
    scope?: ListScope;
    exp?: ExpFilter;
    tempNotesOnly?: boolean;
  }) => {
    const scope = next.scope ?? "company";
    const nextExp = next.exp ?? "all";
    const temp = next.tempNotesOnly ?? false;
    void navigate({
      to: "/drivers",
      search: {
        driver: undefined,
        scope: scope === "company" ? undefined : scope,
        exp: nextExp === "all" ? undefined : nextExp,
        tempNotes: temp ? "1" : undefined,
      },
      replace: true,
    });
  };
  const setStatusFilter = (v: StatusFilter) => {
    // In-section only — do not persist Employment.
    setStatusFilterState(v);
  };
  const setListScope = (v: ListScope) => {
    setListScopeState(v);
    saveDriverCardsPrefs({ listScope: v, tempNotesOnly: false });
    setTempNotesOnlyState(false);
    syncDriversSearch({ scope: v, exp, tempNotesOnly: false });
  };
  const setExp = (v: ExpFilter) => {
    setExpState(v);
    saveDriverCardsPrefs({ exp: v });
    syncDriversSearch({ scope: listScope, exp: v, tempNotesOnly });
  };
  const setTempNotesOnly = (v: boolean) => {
    setTempNotesOnlyState(v);
    saveDriverCardsPrefs({
      tempNotesOnly: v,
      ...(v ? { exp: "all" as const } : {}),
    });
    if (v) {
      setStatusFilterState("all");
      setExpState("all");
      syncDriversSearch({ scope: listScope, exp: "all", tempNotesOnly: true });
    } else {
      setStatusFilterState(COMPLIANCE_DEFAULT_EMPLOYMENT);
      syncDriversSearch({ scope: listScope, exp, tempNotesOnly: false });
    }
  };
  const filtersAtDefaults =
    statusFilter === COMPLIANCE_DEFAULT_EMPLOYMENT &&
    listScope === "company" &&
    exp === "all" &&
    !tempNotesOnly &&
    !issuesOnly &&
    !asText(q).trim();
  const resetFilters = () => {
    setIssuesOnly(false);
    setStatusFilterState(COMPLIANCE_DEFAULT_EMPLOYMENT);
    setListScopeState("company");
    setExpState("all");
    setTempNotesOnlyState(false);
    setQ("");
    saveDriverCardsPrefs({
      listScope: "company",
      exp: "all",
      tempNotesOnly: false,
    });
    syncDriversSearch({ scope: "company", exp: "all", tempNotesOnly: false });
  };
  const jumpExpired = () => {
    setIssuesOnly(false);
    setTempNotesOnlyState(false);
    setListScopeState("company");
    setStatusFilterState(COMPLIANCE_DEFAULT_EMPLOYMENT);
    setExpState("expired");
    setQ("");
    saveDriverCardsPrefs({
      listScope: "company",
      exp: "expired",
      tempNotesOnly: false,
    });
    syncDriversSearch({ scope: "company", exp: "expired", tempNotesOnly: false });
  };
  const view = useViewMode();
  const work = useWorkMode();
  const density = useDensity();
  const [openId, setOpenId] = useState<string | null>(null);

  // Strip stale Employment/Issues storage so remount cannot restore them.
  useEffect(() => {
    resetComplianceDefaultFilterStorage();
  }, []);

  // Deep-link from Daily Summary chips (scope / exp / temp notes).
  useEffect(() => {
    if (initialScope) setListScopeState(initialScope);
    if (initialExp) setExpState(initialExp);
    if (initialTempNotes != null) {
      setTempNotesOnlyState(initialTempNotes);
      if (initialTempNotes) setStatusFilterState("all");
    }
  }, [initialScope, initialExp, initialTempNotes]);

  const duplicateWarnings = useMemo(() => findDuplicateDriverWarnings(data), [data]);

  const canViewWages = useOptionalPortalAccount()?.account.role === "admin";
  const wageIds = useMemo(() => wageDriverIds(data), [data]);
  const wageCards = useOnboardingWageCards(wageIds, canViewWages);
  const allDrivers = useMemo(() => {
    const asName = (v: unknown) =>
      (v == null ? "" : typeof v === "string" ? v : String(v)).trim();
    // One shared model per stable driverId — phone/CDL/% from the same primary rows.
    return allComplianceDriverIds(data)
      .map((driverId) => {
        const m = buildDriverCardModel(data, driverId);
        const d: Driver = {
          driverId: m.driverId,
          name: m.name,
          active: m.active,
          status: m.status,
          issues: m.issues + (wageIds.has(driverId) && wageCardIssue(wageCards?.get(driverId)) ? 1 : 0),
          issueBorder: m.issueBorder,
          phone: m.phone,
          cdl: m.cdl,
          state: m.state,
          completion: buildDriverProfileCompletion(data, driverId),
          scope: m.scope,
        };
        if (m.statusTarget) d.statusTarget = m.statusTarget;
        return d;
      })
      .sort((a, b) =>
        asName(a.name).localeCompare(asName(b.name), undefined, { sensitivity: "base" }),
      );
  }, [data, wageIds, wageCards]);

  const scopeCounts = useMemo(() => {
    const c: Record<ListScope, number> = { company: 0, owner_operator: 0, new: 0 };
    for (const d of allDrivers) c[d.scope]++;
    return c;
  }, [allDrivers]);

  const searchIndex = useMemo(() => buildDriverSearchIndex(data), [data]);
  const drivers = useMemo(() => {
    const matchSearch = driverSearch(asText(q));
    return (
      allDrivers
        .filter((d) => matchesListScope(data, d.driverId, listScope))
        // Show all / Active / Leave / Inactive never include New when viewing company or OO.
        .filter((d) => {
          if (listScope === "new") return true;
          if (statusFilter === "all") return true;
          return d.status === statusFilter;
        })
        .filter((d) => matchesExpFilter(data, d.driverId, exp))
        .filter((d) => !issuesOnly || d.issues > 0)
        // Temp notes filter is UI-only — never an issue/alert category.
        .filter((d) => !tempNotesOnly || countTempNotes(data, d.driverId) > 0)
        .filter((d) => matchSearch(searchIndex.get(d.driverId), [d.state]) > 0)
    );
  }, [allDrivers, data, q, statusFilter, listScope, exp, tempNotesOnly, issuesOnly, searchIndex]);

  // Quick Find / deep link: clear filters, open sheet, scroll+flash the row.
  useEffect(() => {
    if (!focusDriver) return;
    setIssuesOnly(false);
    setStatusFilter("all");
    setListScope(listScopeOf(data, focusDriver));
    setExp("all");
    setQ("");
    setOpenId(focusDriver);
    const t = setTimeout(() => {
      const el = document.getElementById("driver-" + focusDriver);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.remove("animate-flash");
        void (el as HTMLElement).offsetWidth;
        el.classList.add("animate-flash");
      }
      void navigate({ to: "/drivers", search: { driver: undefined }, replace: true });
    }, 150);
    return () => clearTimeout(t);
  }, [focusDriver, navigate]);

  const open = allDrivers.find((d) => d.driverId === openId) ?? null;
  const th = "px-4 py-3 text-left text-xs font-extrabold tracking-wider uppercase";

  return (
    <div
      className={cn(
        "flex h-full flex-col overflow-hidden px-3 py-3 sm:p-5",
        density === "compact" ? "gap-2" : "gap-4",
      )}
    >
      <div
        className={cn(
          "tracker-no-print tracker-toolbar",
          work && "tracker-toolbar-work",
        )}
      >
        <div className={cn("relative flex-1", work ? "min-w-40 max-w-xs" : "max-w-md min-w-56")}>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={asText(q)}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search driver, CDL, phone or state…"
            className="tracker-search"
            aria-label="Search drivers"
          />
        </div>
        <FilterRack compact={work}>
          <FilterGroup label="Scope" hideLabel={work}>
            <ListScopeFilter value={listScope} onChange={setListScope} counts={scopeCounts} />
          </FilterGroup>
          {listScope !== "new" && (
            <FilterGroup label="Employment" hideLabel={work}>
              <div
                className="tracker-filter-group"
                role="group"
                aria-label="Driver employment filter"
              >
                {(["active", "leave", "inactive", "all"] as StatusFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setStatusFilter(f)}
                    aria-pressed={statusFilter === f}
                    className={cn(
                      "tracker-filter-btn ui-press capitalize",
                      statusFilter === f && "tracker-filter-btn-on",
                    )}
                  >
                    {f === "all" ? "Show all" : f}
                  </button>
                ))}
              </div>
            </FilterGroup>
          )}
          <FilterGroup label="Reminders" hideLabel={work}>
            <div className="tracker-filter-group" role="group" aria-label="Temporary notes filter">
              <button
                type="button"
                onClick={() => setTempNotesOnly(false)}
                aria-pressed={!tempNotesOnly}
                className={cn("tracker-filter-btn", !tempNotesOnly && "tracker-filter-btn-on")}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setTempNotesOnly(true)}
                aria-pressed={tempNotesOnly}
                title="Show drivers with temporary notes — reminders only, never issues"
                className={cn("tracker-filter-btn", tempNotesOnly && "tracker-filter-btn-on")}
              >
                Temp notes
              </button>
            </div>
          </FilterGroup>
          {!work && (
            <FilterGroup label="Density">
              <DensityToggle />
            </FilterGroup>
          )}
        </FilterRack>
        <ExpirationFilter value={exp} onChange={setExp} />
        <button
          type="button"
          aria-pressed={issuesOnly}
          onClick={() => setIssuesOnly((current) => !current)}
          className={cn(
            "tracker-filter-btn inline-flex h-10 items-center gap-1.5 rounded-xl border-2 px-3 font-bold",
            issuesOnly ? "tracker-filter-btn-on" : "border-danger/40 bg-card text-danger",
          )}
        >
          <AlertTriangle className="size-4" /> Only Issues
        </button>
        <button
          type="button"
          onClick={jumpExpired}
          className="inline-flex h-10 items-center gap-2 rounded-xl border-2 border-danger/40 bg-danger-soft px-3 text-sm font-bold text-danger shadow-card hover:border-danger"
          title="Show company drivers with expired documents"
          data-jump-expired
        >
          <AlertTriangle className="size-4" /> Expired
        </button>
        <button
          type="button"
          onClick={resetFilters}
          disabled={filtersAtDefaults}
          className="inline-flex h-10 items-center gap-2 rounded-xl border-2 bg-card px-3 text-sm font-bold shadow-card hover:border-primary disabled:cursor-default disabled:opacity-50"
          title="Reset scope, employment, expiration, issues, temp notes, and search"
          data-reset-filters
        >
          <RotateCcw className="size-4" /> Reset filters
        </button>
      </div>
      <div className="ui-lift ui-row-hover tracker-table-wrap">
        <table
          className={cn(
            "w-full min-w-[640px] border-collapse",
            density === "compact" && "tracker-table-compact",
          )}
        >
          <thead className="sticky top-0 z-10 bg-brand text-primary-foreground">
            <tr>
              <th className={th}>Driver</th>
              <th className={th}>Status</th>
              <th className={th}>CDL</th>
              <th className={th}>Hire</th>
              <th className={th}>Profile</th>
              <th className={cn(th, "tracker-no-print")}>Action</th>
            </tr>
          </thead>
          <tbody>
            {drivers.map((d) => {
              const pct = d.completion.percent;
              const wageIssue = wageIds.has(d.driverId) ? wageCardIssue(wageCards?.get(d.driverId)) : undefined;
              const wageLoading = canViewWages && wageIds.has(d.driverId) && !wageCards?.has(d.driverId);
              const dup = duplicateWarningForDriver(duplicateWarnings, d.driverId);
              const mute = alertsMuteBanner(d.status);
              return (
                <tr
                  key={d.driverId}
                  id={"driver-" + d.driverId}
                  className={cn(
                    "border-b border-foreground/15 align-top",
                    rowIssueSurfaceClass(d.issueBorder),
                    (d.status === "leave" || d.status === "inactive") && "opacity-70",
                  )}
                >
                  <td
                    data-issue-border={d.issueBorder}
                    className={cn(
                      "px-4 py-3",
                      d.issueBorder !== "none" && "border-l-4 border-l-danger",
                      d.issueBorder === "expired" && "border-l-[6px]",
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand font-display font-extrabold text-primary-foreground">
                        {(d.name == null
                          ? ""
                          : typeof d.name === "string"
                            ? d.name
                            : String(d.name)
                        )
                          .trim()
                          .charAt(0)
                          .toUpperCase() || "?"}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <div data-driver-name className="font-extrabold">
                            {(d.name == null
                              ? ""
                              : typeof d.name === "string"
                                ? d.name
                                : String(d.name)
                            ).trim() || "—"}
                          </div>
                          <TempNotesBadge driverId={d.driverId} />
                          {d.scope === "owner_operator" && (
                            <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
                              Owner Op
                            </span>
                          )}
                          {d.scope === "new" && (
                            <span className="rounded-md bg-info/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-info uppercase">
                              New
                            </span>
                          )}
                        </div>
                        <div className="text-sm text-muted-foreground" data-driver-phone>
                          {d.phone || "—"}
                        </div>
                        {mute && <div className="mt-1 text-xs font-semibold text-warn">{mute}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {d.statusTarget && !view ? (
                      <ActiveToggle
                        value={formatDriverStatus(d.status)}
                        onSave={(v) =>
                          setCell(
                            d.statusTarget!.sectionId,
                            d.statusTarget!.rowId,
                            d.statusTarget!.col,
                            v,
                          )
                        }
                      />
                    ) : (
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-bold",
                          STATUS_BADGE[d.status],
                        )}
                      >
                        <span
                          className={cn(
                            "tracker-status-dot",
                            d.status === "active"
                              ? "bg-ok"
                              : d.status === "leave"
                                ? "bg-warn"
                                : "bg-muted-foreground",
                          )}
                          aria-hidden
                        />
                        {formatDriverStatus(d.status)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">
                      {(d.cdl == null ? "" : typeof d.cdl === "string" ? d.cdl : String(d.cdl)) || "—"}
                    </div>
                    <div className={cn("text-sm", d.state === "State needs review" ? "font-semibold text-warn" : "text-muted-foreground")}>
                      {(d.state == null ? "" : typeof d.state === "string" ? d.state : String(d.state)) ||
                        "—"}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {(() => {
                      const hire = dateOfHireOf(data, d.driverId);
                      const los = lengthOfService(hire);
                      const losLabel =
                        los == null
                          ? ""
                          : los.label == null
                            ? ""
                            : typeof los.label === "string"
                              ? los.label
                              : String(los.label);
                      return (
                        <>
                          <div className="font-semibold">
                            {hire ? formatHireDateDisplay(hire) : "—"}
                          </div>
                          {los && <div className="text-sm text-muted-foreground">{losLabel}</div>}
                        </>
                      );
                    })()}
                  </td>
                  <td className="w-64 px-4 py-3">
                    <div className="font-bold">{pct}% profile</div>
                    <div
                      className="tracker-doc-bar mt-1"
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Profile completion"
                    >
                      <div className="tracker-doc-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                    {d.completion.otherDocsStatusPercent != null && (
                      <div className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                        Other Docs status {d.completion.otherDocsStatusPercent}% (Valid÷12)
                      </div>
                    )}
                    {dup && (
                      <div className="mt-1 text-[11px] font-bold text-warn" title={dup.detail}>
                        {dup.label} — review IDs (no auto-merge)
                      </div>
                    )}
                    <div
                      className={cn("mt-1 text-sm font-bold", d.issues ? "text-danger" : wageLoading ? "text-muted-foreground" : "text-ok")}
                    >
                      {d.issues ? `${d.issues} action item${d.issues > 1 ? "s" : ""}` : wageLoading ? "Checking wage details…" : "All clear"}
                    </div>
                    {wageIssue && <p className="mt-1 text-xs font-bold text-danger">{wageIssue}</p>}
                  </td>
                  <td className="tracker-no-print px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setOpenId(d.driverId)}
                        className="flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 font-bold hover:border-primary"
                      >
                        <FolderOpen className="size-4" /> Open
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (printDriverDossier(data, d.driverId)) toast.success("Print dossier opened");
                          else toast.error("Allow pop-ups to print the dossier");
                        }}
                        className="flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 text-sm font-bold hover:border-primary"
                        title="Print Dossier"
                      >
                        <Printer className="size-4" />
                        <span className="hidden xl:inline">Print Dossier</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (downloadDriverIssuesPdf(data, d.driverId)) toast.success("Issues PDF downloaded");
                          else toast.error("Could not build Issues PDF");
                        }}
                        className="flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 text-sm font-bold hover:border-primary"
                        title="Download Issues PDF"
                      >
                        <FileDown className="size-4" />
                        <span className="hidden xl:inline">Issues PDF</span>
                      </button>
                      {!view && (
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              confirm(
                                `Delete ${(d.name == null ? "" : typeof d.name === "string" ? d.name : String(d.name)).trim()} from ALL sections? This cannot be undone.`,
                              )
                            )
                              deleteDriver(d.driverId);
                          }}
                          className="rounded-lg p-2 text-muted-foreground hover:bg-danger-soft hover:text-danger"
                          aria-label="Delete driver"
                        >
                          <Trash2 className="size-5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!drivers.length && <p className="p-4 text-muted-foreground">No drivers match the search and current filters.</p>}
      </div>

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto p-0 sm:max-w-3xl [&>button]:hidden"
          // Close only via the header X — no backdrop / edge / Escape dismiss.
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          {open && (
            <DriverFile
              driverId={open.driverId}
              name={open.name}
              cdl={open.cdl}
              completion={open.completion}
              wageCard={wageIds.has(open.driverId) ? <OnboardingWageCard key={open.driverId} card={wageCards?.get(open.driverId)} /> : undefined}
              duplicate={duplicateWarningForDriver(duplicateWarnings, open.driverId) ?? null}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function DriverFile({
  driverId,
  name,
  cdl,
  completion,
  duplicate,
  wageCard,
}: {
  driverId: string;
  name: string;
  cdl: string;
  completion: DriverProfileCompletion;
  duplicate: DuplicateDriverWarning | null;
  wageCard?: React.ReactNode;
}) {
  const safeName = name == null ? "" : typeof name === "string" ? name : String(name);
  const safeCdl = cdl == null ? "" : typeof cdl === "string" ? cdl : String(cdl);
  const data = useData();
  const view = useViewMode();
  const canViewFiles = useOptionalPortalAccount()?.account.role === "admin";
  const liveCompletion = useMemo(
    () => buildDriverProfileCompletion(data, driverId),
    [data, driverId],
  );
  const shown = liveCompletion.driverId === completion.driverId ? liveCompletion : completion;
  const statusInfo = useMemo(() => {
    for (const def of CARD_SECTIONS) {
      const row = primaryRowForDriver(data, def.id, driverId);
      if (!row) continue;
      const col = def.types.indexOf("active");
      if (col < 0) continue;
      return { def, row, col, status: rowDriverStatus(def, row, data) };
    }
    return null;
  }, [data, driverId]);
  const mute = statusInfo ? alertsMuteBanner(statusInfo.status) : null;

  return (
    <>
      <div className="relative bg-brand px-6 py-5 pr-16 text-primary-foreground">
        <SheetClose
          type="button"
          aria-label="Close driver file"
          className="tracker-no-print absolute top-4 right-4 inline-flex size-10 items-center justify-center rounded-xl bg-primary-foreground/15 text-primary-foreground shadow-card transition hover:bg-primary-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground/80"
        >
          <X className="size-5 stroke-[2.5]" aria-hidden />
          <span className="sr-only">Close</span>
        </SheetClose>
        <div className="text-xs font-extrabold tracking-widest uppercase opacity-90">
          Driver file
        </div>
        <SheetHeader>
          <SheetTitle className="font-display text-2xl text-primary-foreground">
            {safeName.trim()}
          </SheetTitle>
          <SheetDescription className="text-primary-foreground/90">
            All documents in one place. Changes here are the same as editing in each section.
          </SheetDescription>
        </SheetHeader>
        <div className="tracker-no-print mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (printDriverDossier(data, driverId)) toast.success("Print dossier opened");
              else toast.error("Allow pop-ups to print the dossier");
            }}
            className="inline-flex items-center gap-2 rounded-lg border-2 border-primary-foreground/40 bg-primary-foreground/15 px-3 py-2 text-sm font-bold text-primary-foreground hover:bg-primary-foreground/25"
          >
            <Printer className="size-4" /> Print Dossier
          </button>
          <button
            type="button"
            onClick={() => {
              if (downloadDriverDossierPdf(data, driverId)) toast.success("Dossier PDF downloaded");
              else toast.error("Could not build Dossier PDF");
            }}
            className="inline-flex items-center gap-2 rounded-lg border-2 border-primary-foreground/40 bg-primary-foreground/15 px-3 py-2 text-sm font-bold text-primary-foreground hover:bg-primary-foreground/25"
          >
            <FileDown className="size-4" /> Download Dossier PDF
          </button>
          <button
            type="button"
            onClick={() => {
              if (downloadDriverIssuesPdf(data, driverId)) toast.success("Issues PDF downloaded");
              else toast.error("Could not build Issues PDF");
            }}
            className="inline-flex items-center gap-2 rounded-lg border-2 border-primary-foreground/40 bg-primary-foreground/15 px-3 py-2 text-sm font-bold text-primary-foreground hover:bg-primary-foreground/25"
          >
            <FileDown className="size-4" /> Download Issues PDF
          </button>
        </div>
        <p className="mt-2 hidden text-sm text-primary-foreground/90 print:block">
          CDL {safeCdl || "—"}
        </p>
        {statusInfo && (
          <div className="tracker-manage-panel mt-4">
            <div className="tracker-manage-title mb-2">Employment status</div>
            {view ? (
              <span
                className={cn(
                  "inline-flex rounded-full px-2.5 py-0.5 text-sm font-bold",
                  STATUS_BADGE[statusInfo.status],
                )}
              >
                {formatDriverStatus(statusInfo.status)}
              </span>
            ) : (
              <ActiveToggle
                value={formatDriverStatus(statusInfo.status)}
                onSave={(v) => setCell(statusInfo.def.id, statusInfo.row.id, statusInfo.col, v)}
              />
            )}
          </div>
        )}
        <DriverManageControls driverId={driverId} name={safeName} />
      </div>
      {mute && (
        <div
          className="border-b border-warn/30 bg-warn-soft px-6 py-3 text-sm font-bold text-warn"
          role="status"
        >
          {mute}
        </div>
      )}
      <div className="driver-file-sections space-y-4 px-6 py-5">
        <section className="tracker-profile-section">
          <h3 className="tracker-profile-section-h">Completion Details</h3>
          <div className="p-4">
            <CompletionDetails completion={shown} duplicate={duplicate} />
          </div>
        </section>
        <HireDateField driverId={driverId} />
        {wageCard ?? <RateCardPanel driverId={driverId} />}
        <DrugTestRegister driverId={driverId} driverName={safeName} />
        {CARD_SECTIONS.map((def) => {
          const row = primaryRowForDriver(data, def.id, driverId);
          return (
            <section key={def.id} className="tracker-profile-section">
              <h3 className="tracker-profile-section-h">
                {def.title == null ? "" : typeof def.title === "string" ? def.title : String(def.title)}
              </h3>
              {row ? (
                <SectionFields sectionId={def.id} row={row} />
              ) : (
                <p className="px-4 py-3 text-sm text-muted-foreground italic">
                  Not in this section.
                </p>
              )}
            </section>
          );
        })}
        {canViewFiles && (
          <section className="tracker-profile-section">
            <h3 className="tracker-profile-section-h">Other Documents</h3>
            <DriverOtherDocuments driverId={driverId} />
          </section>
        )}
      </div>
    </>
  );
}

function SectionFields({ sectionId, row }: { sectionId: string; row: Row }) {
  const data = useData();
  const def = SECTIONS.find((s) => s.id === sectionId);
  const sec = data.sections[sectionId];
  const headers = headersOf(sec);
  if (!def || !sec) {
    return (
      <p className="px-4 py-3 text-sm text-muted-foreground italic">
        Section unavailable (missing or corrupt cloud data).
      </p>
    );
  }
  const cells = cellsOf(row);
  const safeRow = { ...row, cells };
  const { cellTone } = analyzeRow(def, headers, safeRow);
  return (
    <div className="grid gap-x-4 gap-y-3 p-4 sm:grid-cols-2">
      {def.types.map((t, i) => {
        if (t === "name") return null;
        const v = cells[i] ?? "";
        const tone = cellTone[i];
        const save = (nv: string) => {
          if (nv !== v || (t === "state" && row.licenseStateNeedsReview)) setCell(sectionId, row.id, i, nv);
        };
        const wide = t === "note" || t === "plan" || t === "tempnote";
        const planSuggestion = t === "plan" ? suggestPlanForCell(sectionId, i, safeRow) : null;
        const label = (headers[i] ?? "").trim().replace(/^\|\s*|\s*!+$/g, "").replace(/\s+/g, " ");
        return (
          <div key={i} className={cn("min-w-0", wide && "sm:col-span-2")}>
            {t === "plan" ? (
              <h4 className="mb-2 text-sm font-extrabold text-foreground">{label}</h4>
            ) : (
              <div className="mb-1.5 text-[13px] font-bold leading-snug text-foreground">
                {label}
              </div>
            )}
            {t === "text" && (
              <EditableText value={v} onSave={save} boxed tone={tone} />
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
            {t === "secret" && <EditableText value={v} onSave={save} mask boxed tone={tone} />}
            {t === "plan" && (
              <FuturePlanCell
                sectionId={sectionId}
                rowId={row.id}
                planCol={i}
                value={v}
                onSave={save}
                suggestion={planSuggestion}
                row={safeRow}
                compact
                driverCard
              />
            )}
            {(t === "note" || t === "tempnote") && (
              <EditableText
                value={v}
                onSave={save}
                boxed
                tone={tone}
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
                  def.types.findIndex(
                    (x, idx) => x === "status" && statusExpiryCol(sectionId, idx) === i,
                  ) >= 0
                    ? cells[
                        def.types.findIndex(
                          (x, idx) => x === "status" && statusExpiryCol(sectionId, idx) === i,
                        )
                      ]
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
                  const exp = statusExpiryCol(sectionId, i);
                  return exp != null ? cells[exp] : undefined;
                })()}
              />
            )}
            {t === "status" && isLinkedPreEmploymentStatus(row, i) && (
              <p className="mt-1 text-xs text-muted-foreground">Linked to Pre-Employment paperwork</p>
            )}
            {t === "active" && <ActiveToggle value={v} onSave={save} />}
            {t === "score" && (
              <div>
                <div className="font-display text-lg font-extrabold">{complianceScore(row)}%</div>
                <div className="mt-1 text-xs font-medium leading-normal text-muted-foreground">
                  Other Docs status (Valid÷12) — not profile completion
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
