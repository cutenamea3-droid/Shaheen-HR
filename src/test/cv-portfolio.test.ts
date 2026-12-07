import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { COURSE_RECORD, EXPERIENCE, METRICS_PUBLIC, PROFILE, PROJECTS } from "@/cv/content";

describe("Final CV split: Framer portfolio + A4 PDF", () => {
  it("keeps separate portfolio and résumé components", () => {
    expect(existsSync(resolve(process.cwd(), "src/cv/CvPortfolio.tsx"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "src/cv/CvA4Resume.tsx"))).toBe(true);
    expect(existsSync(resolve(process.cwd(), "src/cv/resume-pdf.ts"))).toBe(true);
  });

  it("portfolio has editorial hero without empty initials panel", () => {
    const tsx = readFileSync(resolve(process.cwd(), "src/cv/CvPortfolio.tsx"), "utf8");
    const css = readFileSync(resolve(process.cwd(), "src/cv/cv-portfolio.css"), "utf8");
    const route = readFileSync(resolve(process.cwd(), "src/routes/cv.tsx"), "utf8");
    expect(tsx).not.toMatch(/cv-stage|cv-stage-mono/);
    expect(css).not.toMatch(/cv-stage-mono/);
    expect(tsx).toMatch(/cv-portrait/);
    expect(tsx).toMatch(/\/cv\/portrait\.(webp|jpg)/);
    expect(tsx).not.toMatch(/cv-now/);
    const resumeSrc = readFileSync(resolve(process.cwd(), "src/cv/resume-pdf.ts"), "utf8");
    expect(resumeSrc).not.toMatch(/\/cv\/portrait/); // signature artwork is allowed, profile photo is not
    // Prior desktop hero scale; mobile override keeps narrow widths safe
    expect(css).toMatch(/clamp\(3\.6em,\s*7\.2vw,\s*5\.5em\)/);
    expect(css).toMatch(/clamp\(2\.55em,\s*11vw,\s*3\.6em\)/);
    expect(css).toMatch(/min\(1360px|min\(1400px|min\(1440px/);
    expect(css).toMatch(/font-size:\s*23px/);
    expect(tsx).toMatch(/cv-exp-row/);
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

  it("keeps metrics off public surfaces", () => {
    expect(METRICS_PUBLIC).toBe(false);
  });

  it("A4 PDF uses ATS type scale and fills 1–2 pages", async () => {
    const pdfSrc = readFileSync(resolve(process.cwd(), "src/cv/resume-pdf.ts"), "utf8");
    expect(pdfSrc).toMatch(/margin\s*=\s*11/);
    expect(pdfSrc).toMatch(/setFontSize\(22\)/);
    expect(pdfSrc).toMatch(/11\.(5|2|8)|12/);
    expect(pdfSrc).not.toMatch(/roundedRect/); // no empty cream filler bands
    expect(pdfSrc).toMatch(/PROFILE\.fullName/);
    expect(pdfSrc).not.toMatch(/Curriculum Vitae/);
    expect(pdfSrc).toContain('signatureImage');
    expect(pdfSrc).toContain('doc.addImage(signatureImage, "PNG"');
    expect(pdfSrc).not.toMatch(/"A4 résumé"/);
    expect(pdfSrc).toContain('"Page " + p + " of " + pageCount');
    const { buildResumePdf } = await import("@/cv/resume-pdf");
    const pages = buildResumePdf().getNumberOfPages();
    expect(pages).toBe(2);
    const pdf = buildResumePdf() as ReturnType<typeof buildResumePdf> & {
      __sections: Array<{ page: number; column: string; title: string; top: number; bottom: number }>;
    };
    const sections = pdf.__sections;
    expect(sections.length).toBeGreaterThan(5);
    for (const item of sections) {
      expect(item.top, item.title).toBeGreaterThanOrEqual(0);
      expect(item.bottom, item.title).toBeLessThanOrEqual(274);
      expect(item.bottom, item.title).toBeGreaterThan(item.top);
    }
    // Sections in a given page and column must not collide or cross the A4 footer.
    for (const page of [1, 2]) {
      for (const column of ["left", "right"]) {
        const ordered = sections.filter((item) => item.page === page && item.column === column).sort((a, b) => a.top - b.top);
        for (let i = 1; i < ordered.length; i++) {
          expect(ordered[i]!.top, ordered[i]!.title).toBeGreaterThanOrEqual(ordered[i - 1]!.bottom);
        }
      }
    }
    expect(sections.filter((entry) => /certificate/i.test(entry.title))).toHaveLength(1);
    const signature = sections.find((entry) => entry.title === "Applicant digital signature");
    expect(signature).toBeDefined();
    expect(signature?.page).toBe(2);
    expect(signature?.top).toBeGreaterThanOrEqual(250);
    expect(pdf.output("arraybuffer").byteLength).toBeGreaterThan(20000);
  });

  it("preserves YOUSAF facts and sanitized projects", () => {
    expect(PROFILE.brand).toBe("YOUSAF");
    expect(PROFILE.email).toBe("yousafranaitx@gmail.com");
    expect(JSON.stringify(PROJECTS)).not.toMatch(/okzcwctsgurumnnzuxgg|service_role|eyJ/);
  });
});


describe("User-reported 2020 hardware work and training evidence", () => {
  it("displays 2020 Hall Road repair-shop experience in the shared CV data", () => {
    const role = EXPERIENCE.find((job) => job.time.includes("2020"));
    expect(role).toBeDefined();
    expect(role?.company).toMatch(/Hall Road, Lahore/);
    expect(role?.time).toMatch(/4 months/);
    expect(role?.role).toMatch(/Computer & Laptop Hardware Repair/);
  });

  it("records only the details shown on the uploaded original Office Management certificate", () => {
    expect(COURSE_RECORD.title).toBe("Certificate in Office Management");
    expect(COURSE_RECORD.provider).toContain("The Brains College");
    expect(COURSE_RECORD.duration).toBe("Three (3) months");
    expect(COURSE_RECORD.date).toBe("10/09/2023");
    expect(COURSE_RECORD.grade).toBe("A");
    expect(COURSE_RECORD.reference).toBe("23793");
    expect(COURSE_RECORD.rollNumber).toBe("E-0012");
    expect(COURSE_RECORD.modules).toEqual([
      "Windows", "Internet", "Excel", "Power Point", "MS Word",
      "Switch Max", "Microsoft Access", "Inpage", "Hardware Tips",
    ]);
    expect(JSON.stringify(COURSE_RECORD)).not.toMatch(/SEO|Facebook|Instagram|verification link|collegeContactUrl/i);
  });

  it("uses original unedited certificate image with working View and Download actions", () => {
    const portfolio = readFileSync(resolve(process.cwd(), "src/cv/CvPortfolio.tsx"), "utf8");
    const pdfSource = readFileSync(resolve(process.cwd(), "src/cv/resume-pdf.ts"), "utf8");
    expect(portfolio).toContain("View Certificate");
    expect(portfolio).toContain("Download Certificate");
    expect(portfolio).toContain('href={COURSE_RECORD.imageUrl}');
    expect(portfolio).toContain('download={COURSE_RECORD.imageFilename}');
    expect(portfolio).not.toMatch(/viewPersonalLearningRecordPdf|downloadPersonalLearningRecordPdf|Request an official certificate directly/);
    expect(pdfSource).toContain("COURSE_RECORD.date");
    expect(pdfSource).not.toContain("Self-reported training; NOT a verified or college-issued certificate.");
    for (const publicRoot of ["public", "cv-site/public"]) {
      const file = resolve(process.cwd(), publicRoot, "cv/brains-office-management-certificate.png");
      expect(existsSync(file)).toBe(true);
      const bytes = readFileSync(file);
      expect(bytes.length).toBeGreaterThan(1_000_000);
      expect(Array.from(bytes.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    }
  });

  it("both embedded and standalone CV surfaces have identical content, report and PDF generator", () => {
    for (const file of ["content.ts", "CvPortfolio.tsx", "cv-portfolio.css", "resume-pdf.ts"]) {
      const embedded = readFileSync(resolve(process.cwd(), "src/cv", file), "utf8");
      const standalone = readFileSync(resolve(process.cwd(), "cv-site/src", file), "utf8");
      expect(standalone, `CV copies differ: ${file}`).toBe(embedded);
    }
  });
});
