// Driver Compliance uses its own Supabase client and account records.
import { supabase } from "@/integrations/supabase/client";

export const PORTAL_EMAIL = "hr.compliance@gmail.com";
export const LEGACY_PASSWORD_PREFIX = "Shaheen-Driver-Portal::";
const T = "tracker_sections" as never;
// Portal account tables/functions are not in generated types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type PortalRole = "admin" | "standard";
export interface PortalAccount {
  user_id: string;
  email: string;
  display_name: string;
  role: PortalRole;
  active: boolean;
}

function asErrText(v: unknown): string {
  return v == null ? "" : typeof v === "string" ? v : String(v);
}

/** Coerce portal ACL scalars before UI display_name / email render. */
export function healPortalAccount(raw: PortalAccount): PortalAccount {
  return {
    user_id: asErrText(raw.user_id),
    email: asErrText(raw.email),
    display_name: asErrText(raw.display_name),
    role: raw.role === "admin" ? "admin" : "standard",
    active: Boolean(raw.active),
  };
}

function isMissingAccountsTable(error: { code?: string; message?: unknown }) {
  const msg = asErrText(error.message);
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    (msg.includes("driver_portal_accounts") &&
      /does not exist|not find the table|schema cache/i.test(msg))
  );
}

function legacyOwnerAccount(userId: string): PortalAccount {
  return {
    user_id: userId,
    email: PORTAL_EMAIL,
    display_name: "HR owner",
    role: "admin",
    active: true,
  };
}

export type PortalSignInResult = { account: PortalAccount; created: boolean };

function authPasswordCandidates(email: string, password: string): string[] {
  if (email === PORTAL_EMAIL) return [LEGACY_PASSWORD_PREFIX + password, password];
  return [password];
}

function signUpPasswordFor(email: string, password: string): string {
  // Owner keeps the legacy stored form so password-change paths stay consistent.
  return email === PORTAL_EMAIL ? LEGACY_PASSWORD_PREFIX + password : password;
}

function friendlyAuthError(
  err: { message?: unknown } | null | undefined,
  fallback: string,
): string {
  const raw = asErrText(err?.message);
  const m = raw.toLowerCase();
  if (/confirm|verification|not confirmed|email not confirmed/.test(m)) {
    return "Email confirmation is required. In Supabase: Authentication → Providers → Email → turn off Confirm email, then try again.";
  }
  if (/rate limit|too many/.test(m)) return "Too many attempts — wait a minute and try again.";
  if (/already registered|already been registered|user already/.test(m)) {
    return "That email is already registered but the password did not match. Check the password and try again.";
  }
  if (raw.trim()) return raw.trim();
  return fallback;
}

async function finishPortalLogin(userId: string): Promise<PortalAccount> {
  const account = await getPortalAccount(userId);
  if (!account || !account.active) {
    await supabase.auth.signOut();
    throw new Error(
      account
        ? "This account is not active in Driver Compliance."
        : "Signed in, but Driver ACL bootstrap failed. Paste the driver_portal_ensure_self SQL in Supabase, then try again.",
    );
  }
  return account;
}

/**
 * Sign in with the password the user typed. If Auth user is missing, auto sign-up
 * with the same email+password (no invented secrets), then continue the session.
 */
export async function signInPortalAccount(
  email: string,
  password: string,
): Promise<PortalSignInResult> {
  const normalizedEmail = (email == null ? "" : typeof email === "string" ? email : String(email))
    .trim()
    .toLowerCase();
  if (!normalizedEmail || !password) throw new Error("Email and password are required.");

  for (const authPassword of authPasswordCandidates(normalizedEmail, password)) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: authPassword,
    });
    if (!error && data.user) {
      return { account: await finishPortalLogin(data.user.id), created: false };
    }
  }

  // Auth user missing (or wrong password) → try create with the typed password.
  const signUpPassword = signUpPasswordFor(normalizedEmail, password);
  const { data: signedUp, error: signUpError } = await supabase.auth.signUp({
    email: normalizedEmail,
    password: signUpPassword,
    options: {
      data: { display_name: normalizedEmail === PORTAL_EMAIL ? "HR owner" : "" },
    },
  });

  if (signUpError) {
    throw new Error(
      friendlyAuthError(signUpError, "Could not create the Driver Compliance account."),
    );
  }

  if (signedUp.session?.user) {
    return { account: await finishPortalLogin(signedUp.session.user.id), created: true };
  }

  // Confirm-email projects return a user without a session — try immediate sign-in anyway.
  const { data: after, error: afterErr } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password: signUpPassword,
  });
  if (!afterErr && after.user) {
    return { account: await finishPortalLogin(after.user.id), created: true };
  }

  if (signedUp.user && !signedUp.session) {
    throw new Error(
      "Account was created but email confirmation is required. In Supabase: Authentication → Providers → Email → turn off Confirm email, then sign in again with the same password.",
    );
  }

  throw new Error(friendlyAuthError(afterErr, "Could not sign in after creating the account."));
}

export async function getPortalAccount(userId: string): Promise<PortalAccount | null> {
  const { data, error } = await db
    .from("driver_portal_accounts")
    .select("user_id, email, display_name, role, active")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    if (isMissingAccountsTable(error)) {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw new Error(userError.message);
      if (
        userData.user?.id === userId &&
        asErrText(userData.user.email).trim().toLowerCase() === PORTAL_EMAIL
      ) {
        return legacyOwnerAccount(userId);
      }
    }
    throw new Error(error.message);
  }
  if (data && (data.role === "admin" || data.role === "standard")) {
    return healPortalAccount({ ...data, role: data.role as PortalRole });
  }

  // Empty / missing ACL row: try bootstrap RPC (owner or first admin on a fresh project).
  const { data: ensured, error: ensureErr } = await db.rpc("driver_portal_ensure_self", {
    p_display_name: "HR owner",
  });
  if (!ensureErr && ensured) {
    const row = Array.isArray(ensured) ? ensured[0] : ensured;
    if (row && (row.role === "admin" || row.role === "standard")) {
      return healPortalAccount({
        user_id: row.user_id,
        email: row.email,
        display_name: row.display_name,
        role: row.role as PortalRole,
        active: Boolean(row.active),
      });
    }
  }
  return null;
}

export async function hasPortalSession(): Promise<boolean> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(error.message);
  return Boolean(data.session);
}

export function subscribePortalAuth(callback: (signedIn: boolean) => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => callback(Boolean(session)));
  return () => data.subscription.unsubscribe();
}

export async function updatePortalProfile(displayName: string): Promise<string> {
  const { data, error } = await db.rpc("driver_portal_update_profile", {
    p_display_name: displayName,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function updatePortalAccess(
  userId: string,
  role: PortalRole,
  active: boolean,
): Promise<void> {
  const { error } = await db.rpc("driver_portal_set_access", {
    p_user_id: userId,
    p_role: role,
    p_active: active,
  });
  if (error) throw new Error(error.message);
}

export async function listPortalAccounts(): Promise<PortalAccount[]> {
  const { data, error } = await db
    .from("driver_portal_accounts")
    .select("user_id, email, display_name, role, active")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  const rows = Array.isArray(data) ? data : [];
  return rows
    .filter(
      (account: PortalAccount): account is PortalAccount =>
        account.role === "admin" || account.role === "standard",
    )
    .map(healPortalAccount);
}

export async function createPortalAccount(input: {
  email: string;
  displayName: string;
  password: string;
}): Promise<void> {
  const { error } = await supabase.functions.invoke("create-driver-user", { body: input });
  if (error) throw new Error(error.message);
}

export type PortalActivityRow = {
  id: string | number;
  actor_name: string;
  action: string;
  section_id: string;
  occurred_at: string;
};

/** Coerce activity log scalars before UI `{entry.action}` render. */
export function healPortalActivity(raw: unknown): PortalActivityRow | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<PortalActivityRow>;
  const occurred_at = asErrText(r.occurred_at);
  if (!occurred_at) return null;
  return {
    id:
      r.id == null
        ? asErrText(Math.random())
        : typeof r.id === "string" || typeof r.id === "number"
          ? r.id
          : asErrText(r.id),
    actor_name: asErrText(r.actor_name),
    action: asErrText(r.action),
    section_id: asErrText(r.section_id) || "portal",
    occurred_at,
  };
}

export async function listPortalActivity(): Promise<PortalActivityRow[]> {
  const { data, error } = await db
    .from("driver_portal_activity")
    .select("id, actor_name, action, section_id, occurred_at")
    .order("occurred_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(error.message);
  return (Array.isArray(data) ? data : [])
    .map((row: unknown) => healPortalActivity(row))
    .filter((row: PortalActivityRow | null): row is PortalActivityRow => !!row);
}

/**
 * Full portal activity export for Compliance DR (paginated).
 * Uses authenticated admin RLS — no service_role. Caps at a hard safety ceiling
 * so a runaway client cannot pull unbounded history in one browser session.
 */
export async function listAllPortalActivityForBackup(opts?: {
  pageSize?: number;
  hardCap?: number;
}): Promise<{
  rows: PortalActivityRow[];
  truncated: boolean;
  totalKnown: number | null;
  strategy: "full-paginated" | "capped" | "empty" | "failed";
  error: string | null;
}> {
  const pageSize = Math.min(Math.max(opts?.pageSize ?? 500, 50), 1000);
  const hardCap = Math.min(Math.max(opts?.hardCap ?? 50_000, pageSize), 100_000);
  const rows: PortalActivityRow[] = [];
  let error: string | null = null;
  let truncated = false;
  let totalKnown: number | null = null;

  try {
    const { count, error: countErr } = await db
      .from("driver_portal_activity")
      .select("id", { count: "exact", head: true });
    if (!countErr && typeof count === "number") totalKnown = count;
  } catch {
    /* count is best-effort */
  }

  let from = 0;
  while (from < hardCap) {
    const to = Math.min(from + pageSize - 1, hardCap - 1);
    const { data, error: pageErr } = await db
      .from("driver_portal_activity")
      .select("id, actor_name, action, section_id, occurred_at")
      .order("occurred_at", { ascending: false })
      .range(from, to);
    if (pageErr) {
      error = pageErr.message;
      return {
        rows,
        truncated: true,
        totalKnown,
        strategy: rows.length ? "capped" : "failed",
        error,
      };
    }
    const page = (Array.isArray(data) ? data : [])
      .map((row: unknown) => healPortalActivity(row))
      .filter((row: PortalActivityRow | null): row is PortalActivityRow => !!row);
    rows.push(...page);
    if (page.length < pageSize) {
      truncated = false;
      break;
    }
    from += pageSize;
    if (from >= hardCap) {
      truncated = true;
      break;
    }
  }

  if (totalKnown != null && rows.length < totalKnown) truncated = true;

  const strategy =
    error && !rows.length
      ? "failed"
      : !rows.length
        ? "empty"
        : truncated
          ? "capped"
          : "full-paginated";

  return { rows, truncated, totalKnown, strategy, error };
}

/** Best-effort cloud activity write (trigger also logs tracker_sections upserts). */
export async function logPortalActivity(input: {
  actorName: string;
  action: string;
  sectionId?: string;
}) {
  const { data: userData } = await supabase.auth.getUser();
  const { error } = await db.from("driver_portal_activity").insert({
    actor_id: userData.user?.id ?? null,
    actor_name: asErrText(input.actorName),
    action: asErrText(input.action),
    section_id: asErrText(input.sectionId) || "portal",
  });
  if (error) throw new Error(error.message);
}

/** Re-auth check for Change password — tries legacy owner form then plain. Does not create accounts. */
export async function verifyPortalAuthPassword(email: string, password: string): Promise<boolean> {
  const normalizedEmail = asErrText(email).trim().toLowerCase();
  if (!normalizedEmail || !password) return false;
  for (const authPassword of authPasswordCandidates(normalizedEmail, password)) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: authPassword,
    });
    if (!error && data.user) return true;
  }
  return false;
}

/** Real signed-in auth password update (Supabase updateUser). No local-only mock. */
export async function updatePortalPassword(password: string, isOwner: boolean): Promise<void> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    throw new Error("Not signed in — sign in again, then change your password.");
  }
  const { error } = await supabase.auth.updateUser({
    password: isOwner ? LEGACY_PASSWORD_PREFIX + password : password,
  });
  if (error) throw new Error(error.message);
}

export async function cloudStamp() {
  const { data: rows, error } = await db
    .from(T)
    .select("updated_at")
    .order("updated_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const r = (rows as unknown as { updated_at: string }[] | null)?.[0];
  return { stamp: r?.updated_at ?? "" };
}

export async function cloudLoad() {
  const { data: rows, error } = await db.from(T).select("id, data, updated_at");
  if (error) throw new Error(error.message);
  const list = Array.isArray(rows)
    ? (rows as { id: string; data: unknown; updated_at: string }[])
    : [];
  const stamp = list.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), "");
  return {
    sections: Object.fromEntries(list.map((r) => [r.id, JSON.stringify(r.data)])) as Record<
      string,
      string
    >,
    stamp,
  };
}

export async function cloudSave({ data }: { data: { sections: Record<string, string> } }) {
  const now = new Date().toISOString();
  const sections =
    data?.sections && typeof data.sections === "object" && !Array.isArray(data.sections)
      ? data.sections
      : {};
  const rows = Object.entries(sections).flatMap(([id, json]) => {
    try {
      return [{ id, data: JSON.parse(json), updated_at: now }];
    } catch {
      return [];
    }
  });
  if (!rows.length) return { stamp: "" };
  const { data: out, error } = await db
    .from(T)
    .upsert(rows as never)
    .select("updated_at");
  if (error) throw new Error(error.message);
  const list = Array.isArray(out) ? (out as { updated_at: string }[]) : [];
  return { stamp: list.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), "") };
}
