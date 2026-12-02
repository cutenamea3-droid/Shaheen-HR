import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi, afterEach } from "vitest";
import {
  checkOwnerOfAllAnswer,
  OWNER_OF_ALL_QUESTION,
  promptOwnerOfAllGate,
} from "@/lib/owner-security-gate";

describe("owner-security-gate", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("accepts Allah with trim and any case", () => {
    expect(checkOwnerOfAllAnswer("Allah")).toBe(true);
    expect(checkOwnerOfAllAnswer(" allah ")).toBe(true);
    expect(checkOwnerOfAllAnswer("ALLAH")).toBe(true);
  });

  it("rejects wrong or empty answers", () => {
    expect(checkOwnerOfAllAnswer("")).toBe(false);
    expect(checkOwnerOfAllAnswer("god")).toBe(false);
    expect(checkOwnerOfAllAnswer("Allah SWT")).toBe(false);
    expect(checkOwnerOfAllAnswer(null)).toBe(false);
  });

  it("prompt fails closed on cancel and wrong answer", () => {
    vi.stubGlobal(
      "prompt",
      vi.fn(() => null),
    );
    expect(promptOwnerOfAllGate()).toEqual({ ok: false, reason: "cancel" });
    expect(window.prompt).toHaveBeenCalledWith(OWNER_OF_ALL_QUESTION);

    vi.stubGlobal(
      "prompt",
      vi.fn(() => "nope"),
    );
    expect(promptOwnerOfAllGate()).toEqual({ ok: false, reason: "reject" });

    vi.stubGlobal(
      "prompt",
      vi.fn(() => "  AlLaH  "),
    );
    expect(promptOwnerOfAllGate()).toEqual({ ok: true });
  });
});

describe("password change owner gate wiring", () => {
  it("Driver AccountSettings prompts before updatePortalPassword", () => {
    const src = readFileSync(resolve(process.cwd(), "src/components/tracker/AccountSettings.tsx"), "utf8");
    expect(src).toMatch(/promptOwnerOfAllGate/);
    expect(src).toMatch(/updatePortalPassword/);
    expect(src).toMatch(/OWNER_GATE_REJECT_MSG/);
    expect(src).not.toMatch(/Password saved locally/);
  });

  it("Admin MyAccount prompts before auth.updateUser", () => {
    const src = readFileSync(resolve(process.cwd(), "src/admin/components/hr/MyAccount.tsx"), "utf8");
    expect(src).toMatch(/promptOwnerOfAllGate/);
    expect(src).toMatch(/supabase\.auth\.updateUser\(\{ password: next \}\)/);
    expect(src).toMatch(/OWNER_GATE_REJECT_MSG/);
    expect(src).not.toMatch(/local fallback/);
  });
});
