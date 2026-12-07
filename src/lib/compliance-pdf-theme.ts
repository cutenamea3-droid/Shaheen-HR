/**
 * Driver Compliance premium PDF design system — colors & layout constants.
 * Admin PDFs stay under src/admin; do not import this from Admin.
 */

export type Rgb = [number, number, number];

/** Brand + status palette (RGB 0–255). Tuned for print contrast on white. */
export const COMPLIANCE_PDF = {
  forest: [18, 63, 50] as Rgb, // #123F32
  emerald: [8, 123, 90] as Rgb, // #087B5A
  charcoal: [32, 43, 41] as Rgb, // #202B29
  orange: [232, 121, 42] as Rgb, // #E8792A
  gold: [197, 154, 69] as Rgb, // #C59A45
  white: [255, 255, 255] as Rgb,
  offWhite: [247, 249, 248] as Rgb,
  zebra: [240, 245, 243] as Rgb,
  muted: [90, 108, 102] as Rgb,
  line: [180, 196, 188] as Rgb,
  critical: [198, 40, 40] as Rgb, // #C62828
  criticalSoft: [253, 232, 232] as Rgb, // #FDE8E8
  amber: [180, 83, 9] as Rgb, // #B45309
  amberSoft: [255, 240, 214] as Rgb, // #FFF0D6
  pending: [29, 78, 216] as Rgb, // #1D4ED8
  pendingSoft: [219, 234, 254] as Rgb,
  ok: [8, 123, 90] as Rgb,
  okSoft: [220, 242, 234] as Rgb,
  company: "Shaheen Transport LLC",
  confidentiality:
    "CONFIDENTIAL — For Shaheen Transport LLC internal compliance use only. Do not distribute outside authorized personnel.",
} as const;

/** US Letter margins (pt). Generous so wrapped cells never clip. */
export const COMPLIANCE_PDF_MARGIN = {
  left: 40,
  right: 40,
  top: 78,
  bottom: 52,
} as const;

/** Readable minimums — never drop below these in Compliance PDFs. */
export const COMPLIANCE_PDF_FONT = {
  title: 15,
  subtitle: 10.5,
  section: 11.5,
  body: 10,
  small: 9,
  badge: 8.5,
  footer: 8,
} as const;

export const COMPLIANCE_PDF_HEADER_H = 58;
export const COMPLIANCE_PDF_GOLD_RULE_H = 3;
