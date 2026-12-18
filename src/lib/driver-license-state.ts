export const US_LICENSE_STATES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
  TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  AS: "American Samoa", GU: "Guam", MP: "Northern Mariana Islands",
  PR: "Puerto Rico", VI: "U.S. Virgin Islands",
} as const;

const stateCodes = new Map(Object.entries(US_LICENSE_STATES).flatMap(([code, name]) => [
  [code, code] as const,
  [name.toUpperCase(), code] as const,
]));

export function normalizeLicenseState(value: string): string {
  return stateCodes.get(value.trim().replace(/\s+/g, " ").toUpperCase()) ?? "";
}

export function normalizeDriverLicenseNumber(value: string): string {
  return value.trim().toUpperCase().replace(/[\s-]/g, "");
}

export function hasCaliforniaLicenseFormat(value: string): boolean {
  return /^[A-Z][0-9]{7}$/.test(normalizeDriverLicenseNumber(value));
}

export function licenseStateError(state: string, licenseNumbers: readonly string[]): string | null {
  if (!state) return "Choose the issuing state printed on the driver’s license.";
  if (state !== "CA") return null;
  if (!licenseNumbers.length) return "Enter the California driver license number before saving CA.";
  if (licenseNumbers.some((number) => !hasCaliforniaLicenseFormat(number))) {
    return "California license numbers use one letter followed by seven digits. Check the license number and issuing state on the card.";
  }
  return null;
}
