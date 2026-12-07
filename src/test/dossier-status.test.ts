import { describe, expect, test } from "vitest";
import { dossierWordStatus, isActionableWordStatus, wordStatusUrgency } from "@/lib/dossier-status";

function iso(days: number) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

describe("dossierWordStatus", () => {
  test("maps Applied axes without inventing Valid", () => {
    expect(dossierWordStatus({ statusRaw: "Applied", expiryRaw: iso(10) })).toBe("APPLIED");
    expect(dossierWordStatus({ statusRaw: "Applied", expiryRaw: iso(-3) })).toBe("APPLIED+EXPIRED");
    expect(dossierWordStatus({ statusRaw: "Valid", expiryRaw: iso(40) })).toBe("VALID");
    expect(dossierWordStatus({ statusRaw: "Valid", expiryRaw: iso(-1) })).toBe("EXPIRED");
    expect(dossierWordStatus({ statusRaw: "Valid", expiryRaw: iso(5) })).toBe("EXPIRING SOON");
    expect(dossierWordStatus({ statusRaw: "Missing" })).toBe("MISSING");
    expect(dossierWordStatus({ statusRaw: "Invalid" })).toBe("INVALID");
    expect(dossierWordStatus({ statusRaw: "Valid", expiryRaw: "" })).toBe("UNABLE TO VERIFY");
    expect(dossierWordStatus({ statusRaw: "Valid", noExpiryRequired: true })).toBe("VALID");
    expect(dossierWordStatus({ statusRaw: "Expired" })).toBe("EXPIRED");
  });

  test("urgency ranks critical first", () => {
    expect(wordStatusUrgency("EXPIRED")).toBeLessThan(wordStatusUrgency("MISSING"));
    expect(wordStatusUrgency("MISSING")).toBeLessThan(wordStatusUrgency("EXPIRING SOON"));
    expect(wordStatusUrgency("APPLIED")).toBeLessThan(wordStatusUrgency("VALID"));
    expect(isActionableWordStatus("VALID")).toBe(false);
    expect(isActionableWordStatus("APPLIED")).toBe(true);
  });
});
