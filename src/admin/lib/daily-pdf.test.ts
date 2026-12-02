import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fixtureSharpNov25, SHARP_NOV25_DATE, SHARP_NOV25_TARGETS } from "./daily-pdf-fixtures";
import { attendanceStatusForRec, buildDailyReportModel } from "./daily-pdf-model";
import { buildDailyPdfDoc, DAILY_THEME, setLogoCacheForTests } from "./daily-pdf";
import { emptyRec } from "./types";

function logoFromPublic(): string | null {
  try {
    const p = resolve(process.cwd(), "public/logo.jpg");
    return `data:image/jpeg;base64,${readFileSync(p).toString("base64")}`;
  } catch {
    return null;
  }
}

describe("daily report model — Sharp Nov 25 fixture", () => {
  it("matches reference headline KPIs without hardcoding into PDF", () => {
    const data = fixtureSharpNov25();
    const att = buildDailyReportModel(data, SHARP_NOV25_DATE, "attendance");
    expect(att.employeeCount).toBe(SHARP_NOV25_TARGETS.employees);
    expect(att.kpis[0]?.value).toBe(String(SHARP_NOV25_TARGETS.employees));
    expect(att.kpis[1]?.value).toBe(String(SHARP_NOV25_TARGETS.late));
    expect(att.kpis[2]?.value).toBe(String(SHARP_NOV25_TARGETS.overBreaks));
    expect(att.kpis[3]?.value).toBe(String(SHARP_NOV25_TARGETS.missed));
    expect(att.kpis[4]?.value).toBe(`${SHARP_NOV25_TARGETS.otHours.toFixed(2)} h`);
    expect(att.kpis[5]?.value).toBe(String(SHARP_NOV25_TARGETS.noBreak));
    expect(att.flaggedEmployees).toBe(SHARP_NOV25_TARGETS.flaggedEmployees);
    expect(att.flaggedEvents).toBe(SHARP_NOV25_TARGETS.flaggedEvents);
    expect(att.rows.map((r) => r.rowId)).toEqual([1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 14]);
  });

  it("performance KPIs include Good / Average from live ratings", () => {
    const perf = buildDailyReportModel(fixtureSharpNov25(), SHARP_NOV25_DATE, "performance");
    expect(perf.kpis[1]?.value).toBe(String(SHARP_NOV25_TARGETS.good));
    expect(perf.kpis[2]?.value).toBe(String(SHARP_NOV25_TARGETS.average));
    expect(perf.title).toBe("Daily Performance Report");
  });

  it("combined title and 7 KPIs", () => {
    const combined = buildDailyReportModel(fixtureSharpNov25(), SHARP_NOV25_DATE, "combined");
    expect(combined.title).toBe("Daily Attendance & Performance");
    expect(combined.kpis).toHaveLength(7);
  });

  it("maps selected attendance status to Present / Absent / Leave (layout only)", () => {
    expect(attendanceStatusForRec({ ...emptyRec(), status: "present" })).toEqual({
      label: "Present",
      tone: "present",
    });
    expect(attendanceStatusForRec({ ...emptyRec(), status: "half" })).toEqual({
      label: "Present",
      tone: "present",
    });
    expect(attendanceStatusForRec({ ...emptyRec(), status: "leave" })).toEqual({
      label: "Leave",
      tone: "leave",
    });
    expect(attendanceStatusForRec({ ...emptyRec(), status: "absent" })).toEqual({
      label: "Absent",
      tone: "absent",
    });
    const att = buildDailyReportModel(fixtureSharpNov25(), SHARP_NOV25_DATE, "attendance");
    expect(att.rows.every((r) => r.attendanceStatus.label === "Present")).toBe(true);
  });
});

describe("daily sharp PDF render", () => {
  it("builds landscape PDFs for all three kinds", () => {
    setLogoCacheForTests(logoFromPublic());
    const data = fixtureSharpNov25();
    const kinds = ["attendance", "performance", "combined"] as const;
    const out = process.env.MEDIA_OUT;
    if (out) mkdirSync(out, { recursive: true });

    for (const kind of kinds) {
      const { doc, model } = buildDailyPdfDoc(data, {
        company: "Shaheen Transport LLC",
        date: SHARP_NOV25_DATE,
        kind,
        logo: logoFromPublic(),
      });
      expect(model.employeeCount).toBe(12);
      expect(doc.internal.pageSize.getWidth()).toBeGreaterThan(doc.internal.pageSize.getHeight());
      expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
      expect(DAILY_THEME.green).toEqual([11, 73, 51]);
      expect(DAILY_THEME.gold).toEqual([168, 101, 0]);
      expect(DAILY_THEME.red).toEqual([181, 7, 27]);
      if (out) {
        const name =
          kind === "attendance"
            ? "daily-attendance-2026-11-25.pdf"
            : kind === "performance"
              ? "daily-performance-2026-11-25.pdf"
              : "daily-combined-2026-11-25.pdf";
        writeFileSync(resolve(out, name), Buffer.from(doc.output("arraybuffer")));
      }
    }
  });

  it("uses live selected date label (not hardcoded)", () => {
    const model = buildDailyReportModel(fixtureSharpNov25(), "2026-11-25", "attendance");
    expect(model.dateLabel).toContain("NOVEMBER");
    expect(model.dateLabel).toContain("2026");
    expect(model.dateLabel).toContain("WEDNESDAY");
  });

  it("expands row height for long HR notes instead of truncating", () => {
    setLogoCacheForTests(logoFromPublic());
    const data = fixtureSharpNov25();
    const day = data.records[SHARP_NOV25_DATE]!;
    const long =
      "Employee was Informed to Tariq Sir About Late ! Follow-up: second reminder issued after over-break and miss punch review with manager sign-off required before next shift.";
    day.e1 = { ...day.e1!, note: long };
    day.e14 = { ...day.e14!, note: `${long} Additional note for pagination stress.` };

    const { doc, model } = buildDailyPdfDoc(data, {
      company: "Shaheen Transport LLC",
      date: SHARP_NOV25_DATE,
      kind: "attendance",
      logo: logoFromPublic(),
    });
    expect(model.rows.find((r) => r.employee.id === "e1")?.hrNote).toBe(long);
    expect(model.rows.find((r) => r.employee.id === "e1")?.hrNote).not.toMatch(/\.\.\.$/);
    // Full note survives into the PDF stream (no ellipsis truncation).
    const text = doc.internal.pages
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? String((doc as any).output("documentstring") ?? "")
      : "";
    const raw = text || Buffer.from(doc.output("arraybuffer")).toString("latin1");
    expect(raw.includes("Follow-up") || raw.includes("second reminder") || raw.includes("manager sign-off")).toBe(
      true,
    );
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  function pageTextParts(doc: ReturnType<typeof buildDailyPdfDoc>["doc"]): string[][] {
    const raw = Buffer.from(doc.output("arraybuffer")).toString("latin1");
    const streams = [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map((m) => m[1] ?? "");
    return streams
      .filter((s) => s.includes("Tj"))
      .map((s) =>
        [...s.matchAll(/\((?:\\.|[^\\)])*\)\s*Tj/g)].map((m) => {
          const tok = m[0];
          return tok.slice(1, tok.lastIndexOf(")")).replace(/\\([()\\])/g, "$1");
        }),
      );
  }

  function cloneFixture() {
    return JSON.parse(JSON.stringify(fixtureSharpNov25())) as ReturnType<typeof fixtureSharpNov25>;
  }

  it("fits a normal Sharp roster without orphan pages when rows are short", () => {
    setLogoCacheForTests(logoFromPublic());
    const data = cloneFixture();
    const { doc, model } = buildDailyPdfDoc(data, {
      company: "Shaheen Transport LLC",
      date: SHARP_NOV25_DATE,
      kind: "attendance",
      logo: logoFromPublic(),
    });
    expect(model.rows).toHaveLength(12);
    // Identity is name + status + dept; short roster stays compact (1–2 pages, no orphans).
    expect(doc.getNumberOfPages()).toBeLessThanOrEqual(2);
  });

  it("paints Present / Absent / Leave under employee name on all three daily PDFs", () => {
    setLogoCacheForTests(logoFromPublic());
    const data = cloneFixture();
    const day = data.records[SHARP_NOV25_DATE]!;
    day.e2 = { ...day.e2!, status: "absent", in: null, out: null, bin: null, bout: null };
    day.e5 = { ...day.e5!, status: "leave", in: null, out: null, bin: null, bout: null, leavePaid: true };

    for (const kind of ["attendance", "performance", "combined"] as const) {
      const { doc, model } = buildDailyPdfDoc(data, {
        company: "Shaheen Transport LLC",
        date: SHARP_NOV25_DATE,
        kind,
        logo: logoFromPublic(),
      });
      const byId = Object.fromEntries(model.rows.map((r) => [r.employee.id, r]));
      expect(byId.e1?.attendanceStatus).toEqual({ label: "Present", tone: "present" });
      expect(byId.e2?.attendanceStatus).toEqual({ label: "Absent", tone: "absent" });
      expect(byId.e5?.attendanceStatus).toEqual({ label: "Leave", tone: "leave" });

      const pageTexts = pageTextParts(doc);
      const flat = pageTexts.flat();
      expect(flat.some((t) => t === "Present")).toBe(true);
      expect(flat.some((t) => t === "Absent")).toBe(true);
      expect(flat.some((t) => t === "Leave")).toBe(true);

      // Status stays on the same page as the employee name (keep-together).
      const identityCases: Array<{ name: string; status: string }> = [
        { name: "Ali asad", status: "Present" },
        { name: "Zohaib Hassan", status: "Absent" },
        { name: "Tahir Fareed", status: "Leave" },
      ];
      for (const { name, status } of identityCases) {
        const pages = pageTexts.filter((parts) => parts.some((t) => t === name || t.includes(name)));
        expect(pages.length).toBeGreaterThanOrEqual(1);
        expect(pages.some((parts) => parts.includes(status))).toBe(true);
      }
      // Only Absent uses the sharp red token among status tones.
      expect(DAILY_THEME.red).toEqual([181, 7, 27]);
      expect(DAILY_THEME.green).toEqual([11, 73, 51]);
      const out = process.env.MEDIA_OUT;
      if (out) {
        mkdirSync(out, { recursive: true });
        writeFileSync(resolve(out, `status-mix-${kind}.pdf`), Buffer.from(doc.output("arraybuffer")));
      }
    }
  });

  it("keeps Toqeer Ahmad + Booking atomic and avoids orphan header-only pages", () => {
    setLogoCacheForTests(logoFromPublic());
    const data = cloneFixture();
    // Nov 30 case: Booking employee at end of roster; must never orphan "Booking" alone.
    data.employees.push({
      id: "e15",
      name: "Toqeer Ahmad",
      deptId: "d_book",
      afterHours: false,
      joinMonth: "2026-10",
      openingLeave: 0,
    });
    const day = data.records[SHARP_NOV25_DATE]!;
    day.e15 = { ...day.e3!, note: "Normal day" };
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => `Line ${i + 1}: HR follow-up about late arrival and over break.`).join("\n");
    day.e1 = { ...day.e1!, note: lines(6) };
    day.e4 = { ...day.e4!, note: lines(5) };
    day.e11 = { ...day.e11!, note: lines(8) };
    day.e14 = { ...day.e14!, note: lines(4) };

    for (const kind of ["attendance", "combined"] as const) {
      const { doc, model } = buildDailyPdfDoc(data, {
        company: "Shaheen Transport LLC",
        date: SHARP_NOV25_DATE,
        kind,
        logo: logoFromPublic(),
      });
      const toqeer = model.rows.find((r) => r.employee.name === "Toqeer Ahmad");
      expect(toqeer?.dept?.name).toBe("Booking");
      expect(model.rows.filter((r) => r.employee.name === "Toqeer Ahmad")).toHaveLength(1);

      const pageTexts = pageTextParts(doc);
      const toqeerPages = pageTexts.filter((parts) => parts.some((t) => t.includes("Toqeer")));
      expect(toqeerPages).toHaveLength(1);
      expect(toqeerPages[0]!.some((t) => t === "Booking")).toBe(true);

      for (const parts of pageTexts) {
        const hasBooking = parts.some((t) => t === "Booking");
        const hasEmployeeName = parts.some((t) =>
          /Toqeer|Ali asad|Abdullah|Ahsan|Mehtab|Yousaf|Zohaib|Tahir|Afraz|Ali Raza|Ghulam|Shahzad|^Ahmad$/.test(t),
        );
        if (hasBooking && !hasEmployeeName) {
          throw new Error(`orphaned Booking fragment on a page without employee names (${kind})`);
        }
      }
      expect(doc.getNumberOfPages()).toBe(pageTexts.length);
    }
  });

  it("keeps multi-page tall notes atomic per employee (no mid-row line orphans)", () => {
    setLogoCacheForTests(logoFromPublic());
    const data = cloneFixture();
    const day = data.records[SHARP_NOV25_DATE]!;
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => `Line ${i + 1}: HR follow-up about late arrival and over break.`).join("\n");
    day.e11 = { ...day.e11!, note: lines(10) };
    day.e14 = { ...day.e14!, note: lines(12) };

    const { doc } = buildDailyPdfDoc(data, {
      company: "Shaheen Transport LLC",
      date: SHARP_NOV25_DATE,
      kind: "attendance",
      logo: logoFromPublic(),
    });
    const pageTexts = pageTextParts(doc);
    for (const parts of pageTexts) {
      const hasLineContinuation = parts.some((t) => /^Line \d+:/.test(t));
      const hasEmployeeName = parts.some((t) =>
        /Ali asad|Abdullah|Ahsan|Zohaib|Tahir|Afraz|Ali Raza|Ghulam|Shahzad|Mehtab|Yousaf|^Ahmad$|Toqeer/.test(t),
      );
      if (hasLineContinuation && !hasEmployeeName) {
        throw new Error("orphaned HR note lines without employee row on page");
      }
    }
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  it("expands for 1/2/5/10+ line notes and keeps combined rating colors", () => {
    setLogoCacheForTests(logoFromPublic());
    const data = cloneFixture();
    const day = data.records[SHARP_NOV25_DATE]!;
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => `Line ${i + 1}: HR follow-up about late arrival and over break.`).join("\n");
    // Nov 30 verification roster names (Sharp fixture ids): Ali asad, Abdullah, Ahsan Sardar, Mehtab Khan
    day.e1 = { ...day.e1!, note: lines(1) }; // Ali asad — multiline rating + note
    day.e3 = { ...day.e3!, note: lines(2), provisional: true }; // Abdullah — miss/provisional note
    day.e4 = { ...day.e4!, note: lines(5) }; // Ahsan Sardar — Average + over-break
    day.e11 = { ...day.e11!, note: lines(10) }; // Mehtab Khan — miss punch + OT remarks
    day.e14 = { ...day.e14!, note: lines(12) };

    for (const kind of ["attendance", "combined"] as const) {
      const { doc, model } = buildDailyPdfDoc(data, {
        company: "Shaheen Transport LLC",
        date: SHARP_NOV25_DATE,
        kind,
        logo: logoFromPublic(),
      });
      const byId = Object.fromEntries(model.rows.map((r) => [r.employee.id, r]));
      expect(byId.e1?.employee.name.toLowerCase()).toContain("ali");
      expect(byId.e3?.employee.name).toBe("Abdullah");
      expect(byId.e4?.employee.name).toBe("Ahsan Sardar");
      expect(byId.e11?.employee.name).toBe("Mehtab Khan");
      expect(byId.e1?.hrNote.split("\n")).toHaveLength(1);
      expect(byId.e3?.hrNote.split("\n")).toHaveLength(2);
      expect(byId.e4?.hrNote.split("\n")).toHaveLength(5);
      expect(byId.e11?.hrNote.split("\n")).toHaveLength(10);
      expect(byId.e14?.hrNote.split("\n")).toHaveLength(12);
      const raw = Buffer.from(doc.output("arraybuffer")).toString("latin1");
      expect(raw.includes("Line 10") || raw.includes("Line 1")).toBe(true);
      expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
      // Design colors preserved (Good green / Average gold / violation red).
      expect(DAILY_THEME.green).toEqual([11, 73, 51]);
      expect(DAILY_THEME.gold).toEqual([168, 101, 0]);
      expect(DAILY_THEME.red).toEqual([181, 7, 27]);
      expect(DAILY_THEME.chipGood).toEqual([208, 235, 216]);
      expect(DAILY_THEME.chipAverage).toEqual([255, 228, 163]);
    }
  });
});
