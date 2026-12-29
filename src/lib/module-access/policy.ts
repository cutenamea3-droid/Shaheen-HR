import {
  EMPTY_GRANTS,
  type ModuleGrants,
  type ModuleId,
  type Privilege,
  type ResolvedAccess,
} from "./types";

function asGrants(grants: ModuleGrants | null | undefined): ModuleGrants {
  return grants && typeof grants === "object" && !Array.isArray(grants)
    ? { ...EMPTY_GRANTS, ...grants }
    : { ...EMPTY_GRANTS };
}

function activeModules(grants: ModuleGrants): ModuleId[] {
  const g = asGrants(grants);
  const out: ModuleId[] = [];
  if (g.compliance) out.push("compliance");
  if (g["admin-hr"]) out.push("admin-hr");
  return out;
}

/** Drug + rate: Compliance admin only. Finance: Admin-HR admin only. */
export function privilegesFor(grants: ModuleGrants): Privilege[] {
  const g = asGrants(grants);
  const priv: Privilege[] = [];
  if (g.compliance === "admin") {
    priv.push("drug", "rate");
  }
  if (g["admin-hr"] === "admin") {
    priv.push("finance");
  }
  return priv;
}

export function hasPrivilege(grants: ModuleGrants, privilege: Privilege): boolean {
  return privilegesFor(grants).includes(privilege);
}

/**
 * Modules shown in the company AppSwitcher (Compliance + Admin only).
 */
export function selectableModulesFor(
  grants: ModuleGrants,
  _opts: { pathname: string },
): ModuleId[] {
  return activeModules(grants);
}

export function homePathFor(grants: ModuleGrants): string {
  const g = asGrants(grants);
  if (g.compliance) return "/";
  if (g["admin-hr"]) return "/admin";
  return "/access-denied";
}

export function moduleForPath(pathname: string): ModuleId | "public" | "access-denied" | null {
  if (pathname === "/cv" || pathname.startsWith("/cv/")) return "public";
  if (pathname === "/access-denied" || pathname.startsWith("/access-denied/")) return "access-denied";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "admin-hr";
  // Driver Compliance owns remaining app routes (/, /drivers, /s/*, …)
  if (
    pathname === "/" ||
    pathname === "/accountability" ||
    pathname.startsWith("/drivers") ||
    pathname.startsWith("/drug-tests") ||
    pathname.startsWith("/records") ||
    pathname.startsWith("/account") ||
    pathname.startsWith("/team") ||
    pathname.startsWith("/activity") ||
    pathname.startsWith("/alerts") ||
    pathname.startsWith("/s/")
  ) {
    return "compliance";
  }
  return null;
}

export function canAccessPath(grants: ModuleGrants, pathname: string): boolean {
  const mod = moduleForPath(pathname);
  if (mod === "public" || mod === "access-denied") return true;
  if (!mod) return false;
  return Boolean(asGrants(grants)[mod]);
}

/**
 * Compliance and Admin use separate Auth projects + LoginGates.
 * Missing a seat in one module must NEVER Access-Deny the other module's URLs —
 * that sticky-denied `/access-denied?module=compliance` when an Admin JWT was
 * already present but Driver Auth had not signed in yet (owner dual-login).
 * Enforce ACL inside each LoginGate / RLS instead.
 */
export function isIndependentLoginModule(mod: ModuleId | "public" | "access-denied" | null): boolean {
  return mod === "admin-hr" || mod === "compliance";
}

/**
 * Whether ModuleRedirector should send the user to /access-denied for this path.
 * Pure + testable. Independent login modules (Compliance + Admin) are never
 * hard-denied here — their LoginGates + portal ACL/RLS enforce access.
 */
export function shouldDenyModulePath(grants: ModuleGrants, pathname: string): boolean {
  const mod = moduleForPath(pathname);
  if (mod === "public" || mod === "access-denied" || !mod) return false;
  if (isIndependentLoginModule(mod)) return false;

  const g = asGrants(grants);
  const hasAnySeat = Boolean(g.compliance || g["admin-hr"]);
  if (!hasAnySeat) return false;

  return !canAccessPath(grants, pathname);
}

/**
 * Company AppSwitcher links after seats resolve.
 * Always keep Compliance + Admin as login surfaces so independent Admin
 * LoginGate remains reachable even when that module's seat is not probed yet.
 */
export function companySwitcherModules(_grants: ModuleGrants): ModuleId[] {
  return ["compliance", "admin-hr"];
}

export function resolveAccess(grants: ModuleGrants, pathname = "/"): ResolvedAccess {
  const normalized = asGrants(grants);
  return {
    grants: normalized,
    privileges: privilegesFor(normalized),
    selectableModules: selectableModulesFor(normalized, { pathname }),
    homePath: homePathFor(normalized),
  };
}

/** Where to send a user who hit a URL they are not entitled to. */
export function denialRedirect(grants: ModuleGrants): string {
  const home = homePathFor(asGrants(grants));
  if (home === "/access-denied") return "/access-denied";
  return `/access-denied?from=${encodeURIComponent(home)}`;
}

export function seatsToGrants(
  seats: Array<{ module: ModuleId; role: string; active: boolean }>,
): ModuleGrants {
  const grants: ModuleGrants = { ...EMPTY_GRANTS };
  const list = Array.isArray(seats) ? seats : [];
  for (const seat of list) {
    if (!seat?.active) continue;
    if (seat.module === "compliance" && (seat.role === "admin" || seat.role === "standard")) {
      grants.compliance = seat.role;
    } else if (seat.module === "admin-hr" && (seat.role === "admin" || seat.role === "standard")) {
      grants["admin-hr"] = seat.role;
    }
  }
  return grants;
}
