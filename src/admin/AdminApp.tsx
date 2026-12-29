import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Banknote,
  BarChart3,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  ClipboardCheck,
  FileText,
  FolderKanban,
  History,
  ListChecks,
  LogOut,
  Moon,
  Sun,
  ScrollText,
  Settings,
  ShieldCheck,
  Star,
  Timer,
  UserCog,
  Users,
  Wallet,
  Scale,
  Sheet,
} from "lucide-react";
import { AdminIslandBoundary } from "@/admin/components/AdminIslandBoundary";
import { MyAccount } from "@/admin/components/hr/MyAccount";
import { TeamManagement } from "@/admin/components/hr/TeamManagement";
import { SystemLogs } from "@/admin/components/hr/SystemLogs";
import { Overtime } from "@/admin/components/hr/Overtime";
import { EmployeeDirectory } from "@/admin/components/hr/EmployeeDirectory";
import { LeaveManagement } from "@/admin/components/hr/LeaveManagement";
import { CompanyPaidOff } from "@/admin/components/hr/CompanyPaidOff";
import { MyHrToday } from "@/admin/components/hr/MyHrToday";
import { SalaryPayments } from "@/admin/components/hr/SalaryPayments";
import { ExpensesManagement } from "@/admin/components/hr/ExpensesManagement";
import { PayrollVerify } from "@/admin/components/hr/PayrollVerify";
import { MonthlySalaryReview } from "@/admin/components/hr/MonthlySalaryReview";
import { AuditHistory } from "@/admin/components/hr/AuditHistory";
import { useApp } from "@/admin/lib/store";
import { supabase } from "@/admin/integrations/supabase/client";
import {
  getConflictCloud,
  getLastSuccessfulSaveAt,
  getSyncStatus,
  hasOpenHrConflict,
  hrSyncStatusLabel,
  isHrCloudApplyQuiet,
  resolveHrConflict,
  saveNow,
  startLocalOnlyGuard,
  startSync,
  stopLocalOnlyGuard,
  stopSync,
  subscribeSync,
} from "@/admin/lib/cloud-sync";
import { hasHrPendingUnsynced } from "@/admin/lib/hr-local-pending";
import {
  hrAttendanceEntryCount,
  isHrPayloadEmpty,
  isHrMeaningful,
  shouldAutoPreferCloud,
} from "@/admin/lib/hr-sync-protect";
import { attemptHrLogin } from "@/admin/lib/hr-login";
import {
  clearHrAuthPersistArtifacts,
  ensureHrAuthPersisted,
  HR_AUTH_RECOVER_TIMEOUT_MS,
  maintainHrAuthSession,
  recoverHrAuthSession,
  resolveHrReconnectEmail,
  writeHrAuthSessionBackup,
  writeHrCloudEmailHint,
  type HrPersistedSession,
} from "@/admin/lib/hr-auth-persist";
import { isPreviewIsolated } from "@/lib/preview-isolated";
import { BackupButtons, downloadBackup } from "@/admin/components/hr/Settings";
import { startWorkforcePerformanceAuto } from "@/admin/lib/workforce-performance-auto";
import { applyTheme } from "@/lib/theme";

/** Soft ceiling so hung startSync cannot leave Admin on a blank ready=false screen. */
const ADMIN_BOOT_READY_FAILSAFE_MS = 10_000;
/** Independent per-browser Admin preference; never writes Driver Compliance's theme key. */
const ADMIN_DARK_MODE_KEY = "shaheen-admin-dark-mode-v1";

/** Visible boot shell — never return null while Auth/sync recover (white-screen class). */
function AdminBootShell() {
  return (
    <div
      className="flex min-h-[50vh] flex-col items-center justify-center gap-2 px-4 py-10 text-center"
      data-testid="admin-boot-shell"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <p className="text-sm font-semibold text-foreground">Connecting…</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        Restoring Admin &amp; Attendance session. This screen replaces the old blank white load.
      </p>
    </div>
  );
}

/**
 * Explicit conflict chooser — Prefer cloud when this browser looks empty (Entered 0).
 * Selectors must return stable primitives/refs (never a fresh object) or Zustand + React
 * hit #185 Maximum update depth and the Admin route ErrorBoundary ("didn't load").
 */
function ConflictChooser() {
  const employees = useApp((s) => s.employees);
  const records = useApp((s) => s.records);
  const cloud = getConflictCloud();
  const preferCloud = shouldAutoPreferCloud({ employees, records }, cloud);

  // Soft-refresh recovery: empty local + filled cloud → Prefer cloud without a click.
  useEffect(() => {
    if (!preferCloud || !cloud) return;
    void resolveHrConflict("use_cloud");
  }, [preferCloud, cloud]);

  return (
    <div
      className="space-y-2 rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-sm"
      role="alertdialog"
    >
      <p className="font-semibold text-warn">
        Not Synced — this browser and the cloud both have attendance changes. Nothing is
        overwritten until you choose.
      </p>
      {preferCloud ? (
        <p className="text-warn">
          This browser looks empty (no attendance punches / Entered 0) while cloud has real
          records. Restoring from cloud automatically…
        </p>
      ) : (
        <ol className="list-decimal space-y-1 pl-5 text-warn">
          <li>
            Always click <strong>Download backup</strong> first.
          </li>
          <li>
            If Overview looks empty (0 entered / many missing) or this browser looks empty while
            cloud had your real records, choose <strong>Use cloud</strong>.
          </li>
          <li>
            Only choose <strong>Keep this browser</strong> if you are sure the browser copy is
            correct.
          </li>
        </ol>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="inline-flex items-center rounded-lg border-2 border-ink bg-card px-3 py-1.5 text-sm font-semibold text-foreground shadow-card hover:bg-secondary"
          data-testid="admin-conflict-download-backup"
          onClick={() => downloadBackup()}
        >
          Download backup
        </button>
        <button
          type="button"
          className="btn-danger"
          data-testid="admin-conflict-use-cloud"
          onClick={() => void resolveHrConflict("use_cloud")}
        >
          {preferCloud ? "Use cloud (recommended)" : "Use cloud (replace this browser)"}
        </button>
        <button
          type="button"
          className="inline-flex items-center rounded-lg border-2 border-ink bg-card px-3 py-1.5 text-sm font-semibold text-foreground shadow-card hover:bg-secondary"
          data-testid="admin-conflict-keep-browser"
          onClick={() => {
            const blob = { employees, records };
            if (
              isHrPayloadEmpty(blob) ||
              !isHrMeaningful(blob) ||
              hrAttendanceEntryCount(blob) === 0
            ) {
              const ok = window.confirm(
                "This browser looks empty or incomplete (no attendance punches). Uploading it can replace cloud attendance with empty data.\n\nOnly continue if you are sure. Prefer Use cloud instead.",
              );
              if (!ok) return;
            }
            void resolveHrConflict("keep_local");
          }}
        >
          Keep this browser (upload)
        </button>
      </div>
    </div>
  );
}

function SyncBadge() {
  const s = useSyncExternalStore(subscribeSync, getSyncStatus, () => "connecting" as const);
  const lastSaveAt = useSyncExternalStore(
    subscribeSync,
    getLastSuccessfulSaveAt,
    () => null as number | null,
  );
  const pendingLocal = hasHrPendingUnsynced() ? 1 : 0;
  const conflict = s === "conflict" || hasOpenHrConflict();
  const label = hrSyncStatusLabel(s);
  const tone =
    s === "error" || conflict
      ? "destructive"
      : s === "unsynced"
        ? "warn"
        : s === "connecting"
          ? "muted"
          : "primary";
  const lastSaveTitle =
    lastSaveAt != null
      ? `Last successful cloud save: ${new Date(lastSaveAt).toLocaleString()}`
      : "No successful cloud save yet this session";
  return (
    <div className="mb-3 space-y-2" data-testid="admin-sync-badge">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <BackupButtons />
        <div className="flex flex-wrap items-center gap-2">
          {pendingLocal > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-lg bg-warn-soft px-2.5 py-1 text-xs font-bold text-warn"
              title="Local attendance edits waiting for cloud sync"
              data-testid="admin-sync-pending-count"
            >
              Local pending {pendingLocal}
            </span>
          )}
          {s === "error" ? (
            <button
              type="button"
              onClick={() => void saveNow()}
              title={lastSaveTitle}
              className="inline-flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-1.5 text-sm font-bold text-destructive"
            >
              <span className="h-2 w-2 animate-pulse rounded-full bg-destructive" /> {label} — Try
              again
            </button>
          ) : (
            <span
              title={lastSaveTitle}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-bold ${
                tone === "destructive"
                  ? "bg-destructive/10 text-destructive"
                  : tone === "warn"
                    ? "bg-warn-soft text-warn"
                    : tone === "muted"
                      ? "bg-muted text-muted-foreground"
                      : "bg-primary/10 text-primary"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full bg-current ${s !== "synced" ? "animate-pulse" : ""}`}
              />
              {label}
            </span>
          )}
        </div>
      </div>
      {conflict && (
        <AdminIslandBoundary label="sync conflict">
          <ConflictChooser />
        </AdminIslandBoundary>
      )}
    </div>
  );
}

/** Upgrade a local-only session to Supabase Auth without wiping pending local attendance. */
function CloudReconnectBanner({
  email,
  onConnected,
}: {
  email: string;
  onConnected: (mail: string, uid: string) => void;
}) {
  const prefill = (email || HR_OWNER_EMAIL).trim().toLowerCase() || HR_OWNER_EMAIL;
  const [mail, setMail] = useState(prefill);
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const busyRef = useRef(false);
  const reconnectEmailRef = useRef<HTMLInputElement>(null);
  const reconnectPassRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMail(prefill);
  }, [prefill]);

  useEffect(() => {
    // One-click path: email is pre-filled — focus password so Enter / Sign In completes reconnect.
    reconnectPassRef.current?.focus();
  }, []);

  return (
    <div
      className="mb-3 space-y-2 rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-sm"
      role="status"
      data-testid="admin-cloud-reconnect"
    >
      <p className="font-semibold text-warn">
        Sign In Required — this browser is on a local session (cloud sync paused). Enter the Admin
        password once (email pre-filled) to enable Cloud Saved. Soft refresh keeps the cloud session
        after that — empty local attendance prefers cloud automatically (nothing overwritten
        silently when both sides have real edits).
      </p>
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busyRef.current) return;
          busyRef.current = true;
          setBusy(true);
          setErr("");
          setMsg("");
          try {
            const {
              hasHrLocalPassword,
              verifyHrLocalPassword,
              writeHrLocalSession,
              clearHrLocalSession,
            } = await import("@/admin/lib/hr-auth-local");

            const nextMail = (
              mail ||
              reconnectEmailRef.current?.value ||
              prefill ||
              HR_OWNER_EMAIL
            )
              .trim()
              .toLowerCase();
            const nextPass = (pass || reconnectPassRef.current?.value || "").trim();
            const signedRef: { current: HrPersistedSession | null } = { current: null };

            const result = await attemptHrLogin(nextMail, nextPass, {
              signInWithPassword: async (creds) => {
                const { data, error } = await supabase.auth.signInWithPassword(creds);
                if (!error && data.session?.access_token && data.session.refresh_token) {
                  signedRef.current = {
                    access_token: data.session.access_token,
                    refresh_token: data.session.refresh_token,
                    expires_at: data.session.expires_at ?? null,
                    expires_in: data.session.expires_in ?? null,
                    token_type: data.session.token_type ?? "bearer",
                    user: data.session.user
                      ? { id: data.session.user.id, email: data.session.user.email ?? null }
                      : null,
                  };
                }
                return {
                  error: error
                    ? {
                        message: error.message,
                        status: error.status,
                        name: error.name,
                        code: typeof error.code === "string" ? error.code : undefined,
                      }
                    : null,
                };
              },
              signOut: () => supabase.auth.signOut(),
              hasHrLocalPassword,
              verifyHrLocalPassword,
              writeHrLocalSession,
              clearHrLocalSession,
            });

            if (!result.ok) {
              setErr(
                result.kind === "stale" ? "" : result.message || "Could not connect to cloud.",
              );
              return;
            }
            if (result.mode !== "cloud") {
              setErr(
                "Cloud sign-in failed — check network and password. Local data is still on this browser.",
              );
              return;
            }

            const signedSession = signedRef.current;
            const signedUid = signedSession?.user?.id ?? null;
            const signedMail =
              typeof signedSession?.user?.email === "string" ? signedSession.user.email : null;

            // Opera/VPN: dual-write + setSession so soft refresh keeps Cloud Saved.
            if (signedSession) {
              await ensureHrAuthPersisted(signedSession, {
                setSession: async (s) => {
                  const { error } = await supabase.auth.setSession(s);
                  return { error };
                },
              });
            } else {
              writeHrCloudEmailHint(nextMail);
            }

            const { data } = await supabase.auth.getSession();
            let uid = data.session?.user?.id ?? signedUid;
            let sessMail = data.session?.user?.email ?? signedMail;
            if (!uid) {
              const recovered = await recoverHrAuthSession({
                getSession: async () => {
                  const r = await supabase.auth.getSession();
                  return { data: { session: r.data.session } };
                },
                setSession: async (s) => {
                  const r = await supabase.auth.setSession(s);
                  return { data: { session: r.data.session }, error: r.error };
                },
                refreshSession: async () => {
                  const r = await supabase.auth.refreshSession();
                  return { data: { session: r.data.session }, error: r.error };
                },
                getUser: async () => {
                  const r = await supabase.auth.getUser();
                  return { data: { user: r.data.user } };
                },
              });
              uid = recovered?.user?.id ?? null;
              sessMail =
                typeof recovered?.user?.email === "string" ? recovered.user.email : sessMail;
            }
            if (!uid) {
              // Keep local session so attendance is not stranded if Auth storage failed.
              writeHrLocalSession(nextMail);
              setErr("Couldn't persist cloud session on this browser. Try Sign In again.");
              return;
            }
            const connectedMail =
              sessMail == null
                ? ""
                : (typeof sessMail === "string" ? sessMail : String(sessMail)).trim().toLowerCase();
            writeHrCloudEmailHint(connectedMail || nextMail);
            setMsg("Signed in — syncing from cloud when this browser looks empty…");
            onConnected(connectedMail || nextMail, uid);
          } catch {
            setErr("Couldn't reach the server. Try again.");
          } finally {
            busyRef.current = false;
            setBusy(false);
          }
        }}
      >
        <label className="block min-w-[12rem] sm:max-w-[16rem]">
          <span className="lbl">Email</span>
          <input
            ref={reconnectEmailRef}
            data-testid="admin-cloud-reconnect-email"
            type="email"
            className="field"
            value={mail}
            onChange={(e) => {
              setMail(e.target.value);
              if (err) setErr("");
            }}
            autoComplete="username"
            readOnly
            aria-readonly="true"
          />
        </label>
        <label className="block min-w-0 flex-1">
          <span className="lbl">Password</span>
          <input
            ref={reconnectPassRef}
            data-testid="admin-cloud-reconnect-password"
            type="password"
            className="field"
            value={pass}
            onChange={(e) => {
              setPass(e.target.value);
              if (err) setErr("");
            }}
            onInput={(e) => {
              setPass((e.target as HTMLInputElement).value);
              if (err) setErr("");
            }}
            autoComplete="current-password"
            required
          />
        </label>
        <button
          type="submit"
          className="btn-primary shrink-0"
          disabled={busy}
          aria-busy={busy}
          data-testid="admin-cloud-reconnect-submit"
        >
          {busy ? "Signing in…" : "Sign In"}
        </button>
      </form>
      {err && (
        <p role="alert" className="text-destructive">
          {err}
        </p>
      )}
      {msg && <p className="text-muted-foreground">{msg}</p>}
    </div>
  );
}
import { Overview } from "@/admin/components/hr/Overview";
import { Attendance } from "@/admin/components/hr/Attendance";
import { Performance } from "@/admin/components/hr/Performance";
import { Reports } from "@/admin/components/hr/Reports";
import { Team } from "@/admin/components/hr/Team";
import { SettingsPanel } from "@/admin/components/hr/Settings";
import { TaskGate, Tasks } from "@/admin/components/hr/Tasks";
import { AdminLockGate } from "@/admin/components/AdminLockGate";
import { AttendanceCheckIn } from "@/admin/components/hr/AttendanceCheckIn";
import { useAdminNav } from "@/admin/lib/admin-nav";
import { useDensity } from "@/lib/density";

import { HR_OWNER_EMAIL, isAdminHrAdmin } from "@/admin/lib/hr-access";

const HR_EMAIL = HR_OWNER_EMAIL;

const TABS = [
  ["hr-today", "My HR Today", MyHrToday, ClipboardList],
  ["accountability", "Daily Accountability", null, ClipboardCheck],
  ["overview", "Overview", Overview, BarChart3],
  ["attendance", "Attendance", Attendance, CalendarClock],
  ["leave", "Leave", LeaveManagement, CalendarDays],
  ["company-off", "Company Off", CompanyPaidOff, CalendarOff],
  ["performance", "Performance", Performance, Star],
  ["overtime", "Overtime", Overtime, Timer],
  ["reports", "CEO Reports", Reports, FileText],
  ["audit-history", "Audit History", AuditHistory, History],
  ["tasks", "Tasks", Tasks, ListChecks],
  ["team", "Team", Team, Users],
  ["directory", "Directory", EmployeeDirectory, FolderKanban],
  ["salary-pay", "Salary pay", SalaryPayments, Banknote],
  ["payroll-verify", "Payroll verify", PayrollVerify, Scale],
  ["monthly-salary", "Monthly Salary", MonthlySalaryReview, Sheet],
  ["expenses", "Expenses", ExpensesManagement, Wallet],
  ["settings", "Settings", SettingsPanel, Settings],
] as const;

const OPS_IDS = new Set(["hr-today", "accountability", "overview", "attendance", "leave", "company-off", "performance", "overtime"]);
const REPORT_IDS = new Set(["reports", "audit-history", "tasks"]);
const PEOPLE_IDS = new Set(["team", "directory"]);
const FINANCE_IDS = new Set(["salary-pay", "payroll-verify", "monthly-salary", "expenses"]);
const CONFIG_IDS = new Set(["settings"]);

const TAB_TITLE: Record<string, string> = {
  "hr-today": "My HR Today",
  accountability: "Daily Accountability",
  overview: "Overview",
  attendance: "Attendance",
  leave: "Leave Management",
  "company-off": "Company Paid Off & Comp Days",
  performance: "Performance & Follow-Ups",
  overtime: "Overtime & Approval",
  reports: "CEO Reports",
  "audit-history": "HR Audit History",
  tasks: "Tasks",
  team: "Team",
  directory: "Employee Directory",
  "salary-pay": "Salary payments",
  "payroll-verify": "Payroll verification",
  "monthly-salary": "Monthly Salary Review",
  expenses: "Expenses Management",
  settings: "Settings",
  account: "My Account",
  "team-mgmt": "User Accounts",
  logs: "Activity Logs",
};

function adminCrumbs(tab: string): { label: string; current?: boolean }[] {
  const title = TAB_TITLE[tab] ?? "Overview";
  let group = "Operations";
  if (REPORT_IDS.has(tab)) group = "Reports & work";
  else if (PEOPLE_IDS.has(tab)) group = "People";
  else if (FINANCE_IDS.has(tab)) group = "Finance";
  else if (CONFIG_IDS.has(tab)) group = "Configuration";
  else if (tab === "account") group = "My Account";
  else if (tab === "team-mgmt") group = "Team Management";
  else if (tab === "logs") group = "System";
  else if (!OPS_IDS.has(tab)) group = "Admin & Attendance";
  return [{ label: "Admin & Attendance" }, { label: group }, { label: title, current: true }];
}

export function AdminApp() {
  const [accountabilityPage, setAccountabilityPage] = useState<HTMLDivElement | null>(null);
  const [adminDark, setAdminDark] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(ADMIN_DARK_MODE_KEY) === "1";
    } catch {
      return false;
    }
  });
  // HTML dark class powers existing dark: variants. Route owns it while Admin mounts;
  // Driver Compliance re-applies its own independently saved preference on its route.
  useEffect(() => {
    applyTheme(adminDark);
    try {
      window.localStorage.setItem(ADMIN_DARK_MODE_KEY, adminDark ? "1" : "0");
    } catch {
      // Theme must remain usable when browser storage is disabled.
    }
  }, [adminDark]);
  useEffect(() => () => {
    // Do not leave HR dark styling on unrelated public routes.
    document.documentElement.classList.remove("dark");
  }, []);
  const [ready, setReady] = useState(false);
  const [authed, setAuthedState] = useState(false);
  const [email, setEmail] = useState("");
  const [localOnly, setLocalOnly] = useState(false);
  const setAuthed = (v: boolean) => {
    if (!v) {
      if (isPreviewIsolated()) {
        // Stay signed into mock preview account — never call Auth.
        setLocalOnly(true);
        setEmail(HR_EMAIL);
        setAuthedState(true);
        return;
      }
      stopSync();
      stopLocalOnlyGuard();
      clearHrAuthPersistArtifacts();
      void import("@/admin/lib/hr-auth-local")
        .then((m) => m.clearHrLocalSession())
        .catch(() => undefined);
      setLocalOnly(false);
      setAuthedState(false);
      setEmail("");
      void supabase.auth.signOut();
    }
  };
  const [tab, setTab] = useState<TabId>("hr-today");
  const [small, setSmall] = useState(false);
  // Rehydrate density dataset; honor Overview → Attendance chip requests (UI only).
  useDensity();
  const tabRequest = useAdminNav((s) => s.tabRequest);
  const clearTabRequest = useAdminNav((s) => s.clearTabRequest);
  useEffect(() => {
    if (!tabRequest) return;
    setTab(tabRequest as TabId);
    clearTabRequest();
  }, [tabRequest, clearTabRequest]);
  useEffect(() => {
    if (isPreviewIsolated()) {
      stopSync();
      stopLocalOnlyGuard();
      setLocalOnly(true);
      setEmail(HR_EMAIL);
      setAuthedState(true);
      setReady(true);
      return;
    }
    let cancelled = false;
    /** Avoid re-running startSync on every TOKEN_REFRESHED / duplicate INITIAL_SESSION. */
    let cloudUid: string | null = null;
    /** Monotonic apply generation — late local-only resolves must not clobber a newer cloud apply. */
    let applyGen = 0;
    let keepAliveTimer: ReturnType<typeof setInterval> | null = null;

    const authClient = {
      getSession: async () => {
        const r = await supabase.auth.getSession();
        return { data: { session: r.data.session } };
      },
      setSession: async (s: { access_token: string; refresh_token: string }) => {
        const r = await supabase.auth.setSession(s);
        return { data: { session: r.data.session }, error: r.error };
      },
      refreshSession: async () => {
        const r = await supabase.auth.refreshSession();
        return { data: { session: r.data.session }, error: r.error };
      },
      getUser: async () => {
        const r = await supabase.auth.getUser();
        return { data: { user: r.data.user } };
      },
    };

    const markReady = (gen: number) => {
      if (!cancelled && gen === applyGen) setReady(true);
    };

    const apply = async (uid: string | null, mail: string, opts?: { forceSignOut?: boolean }) => {
      if (cancelled) return;
      const gen = ++applyGen;
      try {
        if (uid) {
          // Paint shell immediately (Connecting… badge) — never wait on startSync for ready.
          if (gen !== applyGen) return;
          setLocalOnly(false);
          setEmail(mail);
          setAuthedState(true);
          markReady(gen);
          if (cloudUid !== uid) {
            cloudUid = uid;
            try {
              await startSync(uid);
            } catch (err) {
              console.error("[Admin boot] startSync failed:", err);
            }
            if (cancelled || gen !== applyGen) return;
          }
        } else {
          // Late null INITIAL_SESSION / TOKEN_REFRESHED must not wipe a restored cloud session
          // (Opera soft-refresh race). Only explicit SIGNED_OUT or finished recover may clear.
          if (cloudUid && !opts?.forceSignOut) return;
          // Primary Auth key wiped / refresh failed: try backup restore once before local-only.
          if (opts?.forceSignOut) {
            const rescued = await recoverHrAuthSession(authClient, {
              delayMs: 0,
              timeoutMs: HR_AUTH_RECOVER_TIMEOUT_MS,
            });
            if (cancelled || gen !== applyGen) return;
            if (rescued?.user?.id) {
              cloudUid = rescued.user.id;
              setLocalOnly(false);
              setEmail(rescued.user.email ?? mail);
              setAuthedState(true);
              markReady(gen);
              try {
                await startSync(rescued.user.id);
              } catch (err) {
                console.error("[Admin boot] rescued startSync failed:", err);
              }
              return;
            }
          }
          cloudUid = null;
          stopSync();
          try {
            const { readHrLocalSessionEmail } = await import("@/admin/lib/hr-auth-local");
            const { readHrCloudEmailHint } = await import("@/admin/lib/hr-auth-persist");
            if (cancelled || gen !== applyGen || cloudUid) return;
            // Prefer cloud Auth path; if Auth is gone (Opera storage quirk) keep reconnect UX
            // via local session or prior cloud email hint — never strand empty-looking local.
            const reconnectMail = resolveHrReconnectEmail({
              localSessionEmail: readHrLocalSessionEmail(),
              cloudHintEmail: readHrCloudEmailHint(),
              fallbackEmail: "",
            });
            if (cancelled || gen !== applyGen || cloudUid) return;
            if (reconnectMail) {
              setLocalOnly(true);
              setEmail(reconnectMail);
              setAuthedState(true);
              void startLocalOnlyGuard();
            } else {
              stopLocalOnlyGuard();
              setLocalOnly(false);
              setEmail("");
              setAuthedState(false);
            }
          } catch {
            if (cancelled || gen !== applyGen || cloudUid) return;
            stopLocalOnlyGuard();
            setLocalOnly(false);
            setEmail("");
            setAuthedState(false);
          }
        }
      } catch (err) {
        console.error("[Admin boot] apply failed:", err);
      } finally {
        markReady(gen);
      }
    };

    const wakeAuth = () => {
      if (cancelled || document.visibilityState === "hidden") return;
      void maintainHrAuthSession(authClient).then((session) => {
        if (cancelled || !session?.user?.id) return;
        void apply(session.user.id, session.user.email ?? "");
      });
    };

    // Failsafe: hung Auth/network must never leave ready=false (permanent white screen).
    const bootFailsafe = setTimeout(() => {
      if (!cancelled) setReady(true);
    }, ADMIN_BOOT_READY_FAILSAFE_MS);

    // Soft refresh: recover Auth (incl. Opera backup + expired refresh) before local-only.
    // Also listen for INITIAL_SESSION / TOKEN_REFRESHED — ignoring those left a local-only badge.
    void (async () => {
      try {
        const session = await recoverHrAuthSession(authClient, {
          timeoutMs: HR_AUTH_RECOVER_TIMEOUT_MS,
        });
        if (cancelled) return;
        // forceSignOut when recover found nothing — allow local-only / lock screen.
        await apply(session?.user?.id ?? null, session?.user?.email ?? "", {
          forceSignOut: !session?.user?.id,
        });
      } catch (err) {
        console.error("[Admin boot] recover failed:", err);
        if (!cancelled) setReady(true);
      }
    })();
    const { data: sub } = supabase.auth.onAuthStateChange((ev, session) => {
      if (ev === "INITIAL_SESSION") {
        // Non-null: apply cloud early. Null: recoverHrAuthSession owns boot fallback
        // (avoids racing local-only over a backup restore still in flight).
        if (session?.user?.id) {
          if (session.access_token && session.refresh_token) {
            writeHrAuthSessionBackup({
              access_token: session.access_token,
              refresh_token: session.refresh_token,
              expires_at: session.expires_at ?? null,
              expires_in: session.expires_in ?? null,
              token_type: session.token_type ?? "bearer",
              user: session.user
                ? { id: session.user.id, email: session.user.email ?? null }
                : null,
            });
          }
          void apply(session.user.id, session.user.email ?? "");
        }
        return;
      }
      if (ev === "SIGNED_OUT") {
        void apply(null, "", { forceSignOut: true });
        return;
      }
      if (ev === "SIGNED_IN" || ev === "TOKEN_REFRESHED" || ev === "USER_UPDATED") {
        if (session?.access_token && session.refresh_token) {
          writeHrAuthSessionBackup({
            access_token: session.access_token,
            refresh_token: session.refresh_token,
            expires_at: session.expires_at ?? null,
            expires_in: session.expires_in ?? null,
            token_type: session.token_type ?? "bearer",
            user: session.user
              ? { id: session.user.id, email: session.user.email ?? null }
              : null,
          });
        }
        void apply(session?.user.id ?? null, session?.user.email ?? "");
      }
    });

    // Multi-day idle permanence: refresh near-expiry + rewrite backup on wake.
    const onVis = () => {
      if (document.visibilityState === "visible") wakeAuth();
    };
    window.addEventListener("focus", wakeAuth);
    document.addEventListener("visibilitychange", onVis);
    keepAliveTimer = setInterval(wakeAuth, 10 * 60 * 1000);

    return () => {
      cancelled = true;
      clearTimeout(bootFailsafe);
      sub.subscription.unsubscribe();
      stopLocalOnlyGuard();
      window.removeEventListener("focus", wakeAuth);
      document.removeEventListener("visibilitychange", onVis);
      if (keepAliveTimer) clearInterval(keepAliveTimer);
    };
  }, []);
  // Admin-HR role: owner email or active TeamMember.role (directory is soft until hr_portal_accounts SQL).
  const team = useApp((s) => s.team);
  const isAdmin = isAdminHrAdmin(email, team);
  useActivityLog(authed ? email : "");
  useWorkforcePerformanceAutoStart(ready && authed);
  if (!ready) return <AdminBootShell />;
  if (!authed) {
    return (
      <AdminLockGate
        onLocalAuth={(mail) => {
          setLocalOnly(true);
          setEmail(mail);
          setAuthedState(true);
          void startLocalOnlyGuard();
        }}
        onCloudAuth={(mail, uid) => {
          void startSync(uid).then(() => {
            setLocalOnly(false);
            setEmail(mail);
            setAuthedState(true);
            // Soft refresh keeps Cloud Saved via persisted Supabase session.
          });
        }}
      />
    );
  }
  const opsTabs = isAdmin ? TABS : TABS.filter((t) => t[0] === "hr-today" || t[0] === "overview");
  const current: TabId =
    !isAdmin &&
    (tab === "team-mgmt" ||
      tab === "logs" ||
      (tab !== "account" && tab !== "overview" && tab !== "hr-today"))
      ? "hr-today"
      : tab;
  const Active = TABS.find((t) => t[0] === current)?.[2];
  const crumbs = adminCrumbs(current);
  const navBtn = (id: TabId, label: string, Icon: typeof Users) => (
    <button
      key={id}
      type="button"
      title={label}
      aria-current={current === id ? "page" : undefined}
      onClick={() => setTab(id)}
      className={`admin-nav btn h-10 justify-start gap-3 px-3 ${current === id ? "admin-nav-active text-primary-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent"}`}
    >
      <Icon className="h-4 w-4 shrink-0" />
      {!small && <span className="hidden truncate md:inline">{label}</span>}
    </button>
  );
  const groupLbl = (t: string) => !small && <p className="shell-nav-group hidden md:block">{t}</p>;
  const renderTabGroup = (ids: Set<string>) =>
    opsTabs.filter(([id]) => ids.has(id)).map(([id, label, , Icon]) => navBtn(id, label, Icon));
  return (
    <div className="admin-shell flex min-h-screen">
      <a href="#admin-main-content" className="shell-skip tracker-no-print">
        Skip to main content
      </a>
      {!isPreviewIsolated() && <TaskGate />}
      {isPreviewIsolated() && (
        <div
          role="status"
          className="tracker-no-print fixed top-[44px] right-0 left-0 z-[60] border-b border-warn/40 bg-warn-soft px-3 py-1.5 text-center text-xs font-bold text-warn md:left-0"
        >
          Isolated preview — Admin mock session + local seed only. Cloud sync disabled; Supabase URL
          is non-routable.
        </div>
      )}
      <aside
        className={`admin-aside sticky top-0 flex h-screen shrink-0 flex-col overflow-y-auto overflow-x-visible border-r border-sidebar-border bg-sidebar p-2 text-sidebar-foreground transition-all ${small ? "w-16" : "w-16 md:w-60"}`}
        aria-label="Admin & Attendance sidebar"
      >
        <div className="mb-3 flex items-center gap-2 px-1 py-2">
          <img
            src="/logo.jpg"
            alt="Shaheen Transport LLC"
            className="h-10 w-10 shrink-0 rounded-lg object-contain"
          />
          {!small && (
            <span className="hidden font-display text-sm font-bold leading-tight md:block">
              <span className="text-primary">SHAHEEN</span>
              <br />
              HR Dashboard
            </span>
          )}
        </div>
        <nav className="flex flex-1 flex-col gap-0.5" aria-label="Admin & Attendance">
          {groupLbl("Operations")}
          {renderTabGroup(OPS_IDS)}
          {isAdmin && groupLbl("Reports & work")}
          {isAdmin && renderTabGroup(REPORT_IDS)}
          {isAdmin && groupLbl("People")}
          {isAdmin && renderTabGroup(PEOPLE_IDS)}
          {isAdmin && groupLbl("Finance")}
          {isAdmin && renderTabGroup(FINANCE_IDS)}
          {isAdmin && groupLbl("Configuration")}
          {isAdmin && renderTabGroup(CONFIG_IDS)}
          {groupLbl("My Account")}
          {navBtn("account", "My Account", UserCog)}
          {isAdmin && groupLbl("Team Management")}
          {isAdmin && navBtn("team-mgmt", "User Accounts", ShieldCheck)}
          {isAdmin && groupLbl("System")}
          {isAdmin && navBtn("logs", "Activity Logs", ScrollText)}
        </nav>
        <button
          type="button"
          className="btn mt-3 h-10 justify-start px-3 text-sidebar-foreground hover:bg-sidebar-accent"
          title="Sign out"
          onClick={() => setAuthed(false)}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!small && <span className="hidden md:inline">Sign out</span>}
        </button>
        <button
          type="button"
          className="btn mt-1 hidden h-10 justify-start px-3 text-sidebar-foreground hover:bg-sidebar-accent md:inline-flex"
          title={small ? "Expand" : "Collapse"}
          onClick={() => setSmall(!small)}
        >
          {small ? (
            <ChevronsRight className="h-4 w-4" />
          ) : (
            <>
              <ChevronsLeft className="h-4 w-4" /> Collapse
            </>
          )}
        </button>
      </aside>
      <main
        id="admin-main-content"
        tabIndex={-1}
        className={`ui-enter admin-main shell-main-pad min-w-0 flex-1 overflow-x-visible outline-none md:px-6 md:pt-5 ${isPreviewIsolated() ? "pt-10" : ""}`}
      >
        <header
          className="shell-page-header tracker-no-print flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5"
          role="banner"
        >
          <nav aria-label="Breadcrumb" className="shell-crumb">
            {crumbs.map((c, i) => (
              <span key={`${c.label}-${i}`} className="inline-flex items-center gap-1.5">
                {i > 0 && (
                  <span className="shell-crumb-sep" aria-hidden>
                    /
                  </span>
                )}
                <span
                  className={c.current ? "shell-crumb-current" : undefined}
                  aria-current={c.current ? "page" : undefined}
                >
                  {c.label}
                </span>
              </span>
            ))}
          </nav>
          <button
            type="button"
            data-testid="admin-dark-mode-toggle"
            aria-label={adminDark ? "Switch HR dashboard to light mode" : "Switch HR dashboard to dark mode"}
            aria-pressed={adminDark}
            title="HR & Attendance appearance (saved separately from Driver Compliance)"
            onClick={() => setAdminDark((value) => !value)}
            className="btn-ghost inline-flex shrink-0 items-center gap-2 border border-input px-3 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {adminDark ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
            {adminDark ? "Light Mode" : "Dark Mode"}
          </button>
        </header>
        {isPreviewIsolated() ? (
          <div
            className="mb-3 rounded-lg bg-muted px-3 py-1.5 text-sm font-semibold text-muted-foreground"
            role="status"
          >
            Isolated preview — local seed/Zustand only; Save stays on this browser.
          </div>
        ) : localOnly ? (
          <CloudReconnectBanner
            email={email}
            onConnected={(mail, uid) => {
              void startSync(uid).then(() => {
                setLocalOnly(false);
                setEmail(mail);
                setAuthedState(true);
              });
            }}
          />
        ) : (
          <SyncBadge />
        )}
        <div className="admin-page">
          {current === "account" ? (
            <MyAccount email={email} isAdmin={isAdmin} />
          ) : current === "team-mgmt" ? (
            <TeamManagement adminEmail={HR_EMAIL} />
          ) : current === "logs" ? (
            <SystemLogs />
          ) : current === "hr-today" ? (
            <MyHrToday localOnly={localOnly} />
          ) : current === "accountability" ? (
            <div ref={setAccountabilityPage} />
          ) : Active ? (
            <Active />
          ) : null}
        </div>
      </main>
      {isAdmin && <AttendanceCheckIn key={email} accountEmail={email} localOnly={localOnly} pageTarget={accountabilityPage} />}
    </div>
  );
}

type TabId = (typeof TABS)[number][0] | "account" | "team-mgmt" | "logs";

const LOG_LABEL: Record<string, string> = {
  depts: "Updated departments",
  employees: "Updated team members",
  records: "Updated attendance",
  perf: "Updated performance",
  tasks: "Updated tasks",
  settings: "Updated settings",
  team: "Updated user accounts / roles",
};

/** Adds an activity-log entry whenever existing dashboard data changes. Read-only towards that data. */
function useActivityLog(who: string) {
  useEffect(() => {
    if (!who) return;
    useApp.getState().addLog(who, "Signed in");
    let prev = useApp.getState();
    return useApp.subscribe((s) => {
      const p = prev;
      prev = s;
      // Cloud Prefer / Use cloud / pull apply must not append "Updated …" logs —
      // those store writes re-dirty live sync and reopen sticky Not Synced.
      if (isHrCloudApplyQuiet()) return;
      for (const k of Object.keys(LOG_LABEL) as (keyof typeof s)[]) {
        if (s[k] !== p[k]) s.addLog(who, LOG_LABEL[k as string]!);
      }
    });
  }, [who]);
}

/** Local auto Monthly Workforce Performance (Edge cron blocked — Lovable Cloud). */
function useWorkforcePerformanceAutoStart(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    startWorkforcePerformanceAuto();
  }, [ready]);
}
