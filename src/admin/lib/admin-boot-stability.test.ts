import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Structural regression: Admin boot must never paint a blank white screen
 * (`if (!ready) return null`). Keep a visible Connecting… shell + failsafe.
 */
describe("Admin boot stability (ready=false never blank)", () => {
  const adminAppSrc = readFileSync(resolve(process.cwd(), "src/admin/AdminApp.tsx"), "utf8");

  it("renders AdminBootShell while !ready (no null white screen)", () => {
    expect(adminAppSrc).toContain("function AdminBootShell");
    expect(adminAppSrc).toContain('data-testid="admin-boot-shell"');
    expect(adminAppSrc).toContain("if (!ready) return <AdminBootShell />");
    expect(adminAppSrc).not.toMatch(/if\s*\(\s*!ready\s*\)\s*return\s+null\s*;/);
  });

  it("paints ready before awaiting startSync and has a boot failsafe timer", () => {
    expect(adminAppSrc).toContain("ADMIN_BOOT_READY_FAILSAFE_MS");
    expect(adminAppSrc).toContain("HR_AUTH_RECOVER_TIMEOUT_MS");
    expect(adminAppSrc).toContain("markReady(gen)");
    expect(adminAppSrc).toMatch(/timeoutMs:\s*HR_AUTH_RECOVER_TIMEOUT_MS/);
  });

  it("route keeps Admin-scoped error boundary (no root blast radius)", () => {
    const routeSrc = readFileSync(resolve(process.cwd(), "src/routes/admin.tsx"), "utf8");
    expect(routeSrc).toContain("errorComponent: AdminError");
    expect(routeSrc).toContain('moduleLabel="Admin & Attendance"');
  });

  it("Admin Auth client stays on Lovable Cloud (never Driver VITE_SUPABASE_*)", () => {
    const clientSrc = readFileSync(
      resolve(process.cwd(), "src/admin/integrations/supabase/client.ts"),
      "utf8",
    );
    expect(clientSrc).toContain("lovable.cloud");
    expect(clientSrc).not.toContain("okzcwctsgurumnnzuxgg");
    expect(clientSrc).not.toContain("VITE_SUPABASE_URL");
  });
});
