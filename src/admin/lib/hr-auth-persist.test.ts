import { describe, expect, it, vi } from "vitest";
import {
  clearHrAuthPersistArtifacts,
  ensureHrAuthPersisted,
  isHrSessionExpired,
  maintainHrAuthSession,
  readHrAuthSessionBackup,
  readHrCloudEmailHint,
  recoverHrAuthSession,
  resolveHrReconnectEmail,
  withHrTimeout,
  writeHrAuthSessionBackup,
  writeHrCloudEmailHint,
} from "./hr-auth-persist";

function memStore(init: Record<string, string> = {}) {
  const map = new Map(Object.entries(init));
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

const sample = {
  access_token: "at-1",
  refresh_token: "rt-1",
  expires_at: 9999999999,
  token_type: "bearer",
  user: { id: "uid-1", email: "hr.compliance@gmail.com" },
};

const refreshed = {
  ...sample,
  access_token: "at-2",
  refresh_token: "rt-2",
  expires_at: 9999999999,
};

describe("hr-auth-persist", () => {
  it("dual-writes session backup + cloud email hint", () => {
    const store = memStore();
    expect(writeHrAuthSessionBackup(sample, store)).toBe(true);
    expect(readHrAuthSessionBackup(store)?.access_token).toBe("at-1");
    expect(readHrCloudEmailHint(store)).toBe("hr.compliance@gmail.com");
  });

  it("ensureHrAuthPersisted calls setSession and re-backs up", async () => {
    const store = memStore();
    const setSession = vi.fn(async () => ({ error: null }));
    const result = await ensureHrAuthPersisted(sample, {
      setSession,
      store,
      persistStorage: async () => true,
    });
    expect(result).toEqual({ ok: true, backedUp: true });
    expect(setSession).toHaveBeenCalledWith({
      access_token: "at-1",
      refresh_token: "rt-1",
    });
    expect(readHrAuthSessionBackup(store)?.refresh_token).toBe("rt-1");
  });

  it("isHrSessionExpired respects expires_at skew (days-idle class)", () => {
    const now = 1_700_000_000;
    expect(isHrSessionExpired({ ...sample, expires_at: now - 10 }, { nowSec: now, skewSec: 120 })).toBe(
      true,
    );
    expect(isHrSessionExpired({ ...sample, expires_at: now + 30 }, { nowSec: now, skewSec: 120 })).toBe(
      true,
    );
    expect(isHrSessionExpired({ ...sample, expires_at: now + 600 }, { nowSec: now, skewSec: 120 })).toBe(
      false,
    );
    expect(isHrSessionExpired({ ...sample, expires_at: null }, { nowSec: now })).toBe(false);
  });

  it("recoverHrAuthSession prefers live getSession, then backup setSession", async () => {
    const store = memStore();
    writeHrAuthSessionBackup(sample, store);

    const fromBackup = await recoverHrAuthSession(
      {
        getSession: vi
          .fn()
          .mockResolvedValueOnce({ data: { session: null } })
          .mockResolvedValueOnce({ data: { session: null } }),
        setSession: vi.fn(async () => ({ data: { session: sample }, error: null })),
        refreshSession: vi.fn(async () => ({ data: { session: null }, error: null })),
        getUser: vi.fn(async () => ({ data: { user: null } })),
      },
      { store, delayMs: 0, sleep: async () => undefined },
    );
    expect(fromBackup?.access_token).toBe("at-1");
  });

  it("recoverHrAuthSession returns existing session without touching backup path", async () => {
    const store = memStore();
    const setSession = vi.fn();
    const refreshSession = vi.fn();
    const session = await recoverHrAuthSession(
      {
        getSession: vi.fn(async () => ({ data: { session: sample } })),
        setSession,
        refreshSession,
        getUser: vi.fn(),
      },
      { store, delayMs: 0, sleep: async () => undefined },
    );
    expect(session?.user?.id).toBe("uid-1");
    expect(setSession).not.toHaveBeenCalled();
    expect(refreshSession).not.toHaveBeenCalled();
    expect(readHrCloudEmailHint(store)).toBe("hr.compliance@gmail.com");
  });

  it("recover refreshes expired access JWT before claiming Cloud Saved (2–4 day idle)", async () => {
    const store = memStore();
    const now = 1_700_000_000;
    const stale = { ...sample, expires_at: now - 3 * 24 * 3600 };
    const refreshSession = vi.fn(async () => ({ data: { session: refreshed }, error: null }));
    const session = await recoverHrAuthSession(
      {
        getSession: vi.fn(async () => ({ data: { session: stale } })),
        setSession: vi.fn(),
        refreshSession,
        getUser: vi.fn(),
      },
      { store, delayMs: 0, sleep: async () => undefined, nowSec: now, skewSec: 120 },
    );
    expect(refreshSession).toHaveBeenCalled();
    expect(session?.access_token).toBe("at-2");
    expect(readHrAuthSessionBackup(store)?.refresh_token).toBe("rt-2");
  });

  it("recover uses backup setSession + refresh when primary Auth key is cleared", async () => {
    const store = memStore();
    const now = 1_700_000_000;
    writeHrAuthSessionBackup({ ...sample, expires_at: now - 100 }, store);
    const setSession = vi.fn(async () => ({
      data: { session: { ...sample, expires_at: now - 100 } },
      error: null,
    }));
    const refreshSession = vi.fn(async () => ({ data: { session: refreshed }, error: null }));
    const session = await recoverHrAuthSession(
      {
        getSession: vi.fn(async () => ({ data: { session: null } })),
        setSession,
        refreshSession,
        getUser: vi.fn(async () => ({ data: { user: null } })),
      },
      { store, delayMs: 0, sleep: async () => undefined, nowSec: now },
    );
    expect(setSession).toHaveBeenCalled();
    expect(refreshSession).toHaveBeenCalled();
    expect(session?.access_token).toBe("at-2");
  });

  it("maintainHrAuthSession refreshes near-expiry and rewrites backup", async () => {
    const store = memStore();
    const now = 1_700_000_000;
    const near = { ...sample, expires_at: now + 30 };
    const refreshSession = vi.fn(async () => ({ data: { session: refreshed }, error: null }));
    const session = await maintainHrAuthSession(
      {
        getSession: vi.fn(async () => ({ data: { session: near } })),
        setSession: vi.fn(),
        refreshSession,
        getUser: vi.fn(),
      },
      { store, nowSec: now, skewSec: 120 },
    );
    expect(session?.access_token).toBe("at-2");
    expect(readHrAuthSessionBackup(store)?.access_token).toBe("at-2");
  });

  it("resolveHrReconnectEmail prefers local session, then cloud hint, then fallback", () => {
    expect(
      resolveHrReconnectEmail({
        localSessionEmail: "local@x.com",
        cloudHintEmail: "hint@x.com",
        fallbackEmail: "hr.compliance@gmail.com",
      }),
    ).toBe("local@x.com");
    expect(
      resolveHrReconnectEmail({
        localSessionEmail: null,
        cloudHintEmail: "hint@x.com",
        fallbackEmail: "hr.compliance@gmail.com",
      }),
    ).toBe("hint@x.com");
    expect(
      resolveHrReconnectEmail({
        localSessionEmail: null,
        cloudHintEmail: null,
        fallbackEmail: "hr.compliance@gmail.com",
      }),
    ).toBe("hr.compliance@gmail.com");
  });

  it("clearHrAuthPersistArtifacts removes backup and hint", () => {
    const store = memStore();
    writeHrAuthSessionBackup(sample, store);
    writeHrCloudEmailHint("hr.compliance@gmail.com", store);
    clearHrAuthPersistArtifacts(store);
    expect(readHrAuthSessionBackup(store)).toBeNull();
    expect(readHrCloudEmailHint(store)).toBeNull();
  });

  it("withHrTimeout returns fallback when the promise hangs (boot white-screen guard)", async () => {
    const hung = new Promise<string>(() => undefined);
    const value = await withHrTimeout(hung, 5, "fallback", {
      delay: async () => undefined,
    });
    expect(value).toBe("fallback");
  });

  it("recoverHrAuthSession timeoutMs yields null instead of hanging forever", async () => {
    const store = memStore();
    const session = await recoverHrAuthSession(
      {
        getSession: () => new Promise(() => undefined),
        setSession: vi.fn(),
        refreshSession: vi.fn(),
        getUser: vi.fn(),
      },
      {
        store,
        delayMs: 0,
        timeoutMs: 5,
        sleep: async () => undefined,
      },
    );
    expect(session).toBeNull();
  });
});
