import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { COURSE_RECORD, EXPERIENCE, METRICS_PUBLIC, PROFILE, PROJECTS } from "@/cv/content";

describe("Public CV and downloadable résumé", () => {
  it("portfolio has editorial hero without empty initials panel", () => {
    const tsx = readFileSync(resolve(process.cwd(), "src/cv/CvPortfolio.tsx"), "utf8");
    const css = readFileSync(resolve(process.cwd(), "src/cv/cv-portfolio.css"), "utf8");
    const route = readFileSync(resolve(process.cwd(), "src/routes/cv.tsx"), "utf8");
    expect(tsx).not.toMatch(/cv-stage|cv-stage-mono/);
    expect(css).not.toMatch(/cv-stage-mono/);
    expect(tsx).toMatch(/cv-portrait/);
    expect(tsx).toMatch(/\/cv\/portrait\.(webp|jpg)/);
    expect(tsx).not.toMatch(/cv-now/);
    // Prior desktop hero scale; mobile override keeps narrow widths safe
    expect(css).toMatch(/clamp\(3\.6em,\s*7\.2vw,\s*5\.5em\)/);
    expect(css).toMatch(/clamp\(2\.55em,\s*11vw,\s*3\.6em\)/);
    expect(css).toMatch(/min\(1360px|min\(1400px|min\(1440px/);
    expect(css).toMatch(/font-size:\s*23px/);
    expect(tsx).toMatch(/cv-exp-row/);
    expect(tsx).toMatch(/<details className="cv-exp-details">/);
    expect(tsx).toMatch(/cv-case/);
    expect(tsx).toMatch(/cv-skill-tiles/);
    expect(tsx).toMatch(/cv-nav-chrome/);
    expect(css).toMatch(/--cv-ivory:\s*#ffffff/);
    expect(css).toMatch(/backdrop-filter/);
    expect(css).toMatch(/cv-glass/);
    expect(css).toMatch(/cv-rise-up|cv-rise-down|cv-rise-left|cv-rise-right/);
    expect(tsx).toMatch(/cv-atmosphere/);
    expect(tsx).toMatch(/cv-back-dash/);
    expect(tsx).toMatch(/Back to Dashboard/);
    expect(route).toMatch(/dashboardHref=["']\/["']/);
    expect(tsx).toMatch(/Download Resume/);
    expect(tsx).not.toMatch(/label=\{?"A4 PDF"?\}|label=\{?"Download CV"?\}/);
    expect(tsx).toMatch(/cv-faq-trigger/);
    expect(tsx).toMatch(/layoutId="cv-nav-pill"/);
    // Exactly one Contact download + nav CTA; no footer download
    expect(tsx).not.toMatch(/cv-footer[\s\S]*CvA4Resume/);
  });

  it("uses the existing portrait for the PDF without exposing gated metrics", () => {
    expect(existsSync(resolve(process.cwd(), `public${PROFILE.portraitUrl}`))).toBe(true);
    expect(METRICS_PUBLIC).toBe(false);
  });

  it("lays out two A4 pages without section collisions and signs the second", async () => {
    const { buildResumePdf } = await import("@/cv/resume-pdf");
    const pdf = buildResumePdf();
    expect(pdf.getNumberOfPages()).toBe(2);
    expect(pdf.internal.pageSize.getWidth()).toBeCloseTo(210, 0);
    expect(pdf.internal.pageSize.getHeight()).toBeCloseTo(297, 0);
    const sections = pdf.__sections;
    expect(sections.length).toBeGreaterThanOrEqual(8);
    for (const item of sections) {
      expect(item.top, item.title).toBeGreaterThanOrEqual(0);
      expect(item.bottom, item.title).toBeLessThan(285);
      expect(item.bottom, item.title).toBeGreaterThan(item.top);
    }
    for (const page of [1, 2]) {
      for (const column of ["left", "right"]) {
        const ordered = sections
          .filter((item) => item.page === page && (item.column === column || item.column === "full"))
          .sort((a, b) => a.top - b.top);
        for (let i = 1; i < ordered.length; i++) {
          expect(ordered[i]!.top, ordered[i]!.title).toBeGreaterThanOrEqual(ordered[i - 1]!.bottom);
        }
      }
    }
    expect(sections.filter((entry) => /certificate/i.test(entry.title))).toHaveLength(1);
    const signature = sections.find((entry) => entry.title === "Applicant digital signature");
    expect(signature?.page).toBe(2);
    expect(signature?.top).toBeGreaterThanOrEqual(250);
    expect(pdf.output("arraybuffer").byteLength).toBeGreaterThan(20000);
  });

  it("publishes the same approved downloadable PDF from both public roots", async () => {
    const { RESUME_DOWNLOAD_PATH } = await import("@/cv/resume-pdf");
    const file = RESUME_DOWNLOAD_PATH.slice(1);
    const embedded = readFileSync(resolve(process.cwd(), "public", file));
    const standalone = readFileSync(resolve(process.cwd(), "cv-site/public", file));
    expect(embedded.subarray(0, 5).toString()).toBe("%PDF-");
    expect(standalone.equals(embedded)).toBe(true);
  });

  it("publishes the expanded work history and the consolidated sales role", () => {
    const current = EXPERIENCE.find((job) => job.current);
    expect(current?.details.map((group) => group.heading)).toEqual([
      "Human Resources", "Fleet Compliance", "Safety & Fleet Operations", "Dispatch Support",
    ]);
    expect(EXPERIENCE.filter((job) => job.company === "The Global Estimation")).toHaveLength(1);
    expect(EXPERIENCE.some((job) => job.company === "ULP Digital")).toBe(false);
  });

  it("preserves YOUSAF facts and sanitized projects", () => {
    expect(PROFILE.brand).toBe("YOUSAF");
    expect(PROFILE.email).toBe("yousafranaitx@gmail.com");
    expect(JSON.stringify(PROJECTS)).not.toMatch(/okzcwctsgurumnnzuxgg|service_role|eyJ/);
  });
});


describe("User-reported work timeline and training evidence", () => {
  it("shows the revised job timeline in reverse chronological order", () => {
    expect(EXPERIENCE.map((job) => [job.company, job.time])).toEqual([
      ["Shaheen Transport LLC", "May 2026 – Present"],
      ["Step More In Solution PVT (LTD)", "2026"],
      ["The Global Estimation", "Nov 2024 – Apr 2025"],
      ["Ak Internationals", "2024"],
      ["Computer & Laptop Repair Shop — Hall Road, Lahore", "2023 · 4 months"],
    ]);
    expect(EXPERIENCE.at(-1)?.role).toMatch(/Computer & Laptop Hardware Repair/);
  });

  it("records the verified course details and the owner’s study context", () => {
    expect(COURSE_RECORD.title).toBe("Certificate in Office Management");
    expect(COURSE_RECORD.provider).toContain("The Brains College");
    expect(COURSE_RECORD.duration).toBe("Three (3) months");
    expect(COURSE_RECORD.date).toBe("10/09/2023");
    expect(COURSE_RECORD.grade).toBe("A");
    expect(COURSE_RECORD).not.toHaveProperty("reference");
    expect(COURSE_RECORD.studentId).toBe("E-0012");
    expect(COURSE_RECORD.studyContext).toMatch(/first year of studies while working/);
    expect(COURSE_RECORD.modules).toEqual([
      "Windows", "Internet", "Excel", "Power Point", "MS Word",
      "Switch Max", "Microsoft Access", "Inpage", "Hardware Tips",
    ]);
    expect(JSON.stringify(COURSE_RECORD)).not.toMatch(/SEO|Facebook|Instagram|verification link|collegeContactUrl/i);
  });

  it("serves the same certificate JPEG from both CV entry points", () => {
    const portfolio = readFileSync(resolve(process.cwd(), "src/cv/CvPortfolio.tsx"), "utf8");
    const pdfSource = readFileSync(resolve(process.cwd(), "src/cv/resume-pdf.ts"), "utf8");
    expect(portfolio).toContain("View Certificate");
    expect(portfolio).toContain("Download Certificate");
    expect(portfolio).toContain('href={COURSE_RECORD.imageUrl}');
    expect(portfolio).toContain('download={COURSE_RECORD.imageFilename}');
    expect(portfolio).not.toMatch(/viewPersonalLearningRecordPdf|downloadPersonalLearningRecordPdf|Request an official certificate directly/);
    expect(pdfSource).toContain("COURSE_RECORD.date");
    expect(pdfSource).not.toContain("Self-reported training; NOT a verified or college-issued certificate.");
    const certificate = COURSE_RECORD.imageUrl.slice(1);
    expect(certificate).toMatch(/\.jpg$/);
    const primaryBytes = readFileSync(resolve(process.cwd(), "public", certificate));
    const standaloneBytes = readFileSync(resolve(process.cwd(), "cv-site/public", certificate));
    expect(primaryBytes.subarray(0, 3).toString("hex")).toBe("ffd8ff");
    expect(primaryBytes.equals(standaloneBytes)).toBe(true);
    for (const publicRoot of ["public", "cv-site/public"]) {
      expect(existsSync(resolve(process.cwd(), publicRoot, certificate.replace(/\.jpg$/, ".png")))).toBe(false);
    }
  });

  it("both embedded and standalone CV surfaces have identical content, report and PDF generator", () => {
    for (const file of ["content.ts", "CvPortfolio.tsx", "cv-portfolio.css", "CvA4Resume.tsx", "resume-pdf.ts"]) {
      const embedded = readFileSync(resolve(process.cwd(), "src/cv", file), "utf8");
      const standalone = readFileSync(resolve(process.cwd(), "cv-site/src", file), "utf8");
      expect(standalone, `CV copies differ: ${file}`).toBe(embedded);
    }
  });
});
