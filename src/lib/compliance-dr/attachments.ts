/** Scan AppData cells for http(s) and data: attachment URLs / embedded bytes. */

const URL_RE = /https?:\/\/[^\s"'<>]+/gi;
const DATA_URI_RE =
  /data:(image\/[a-zA-Z0-9.+-]+|application\/pdf|application\/octet-stream);base64,[A-Za-z0-9+/=]+/gi;

export function extractAttachmentUrls(appData: unknown): string[] {
  const found = new Set<string>();
  if (!appData || typeof appData !== "object") return [];
  const sections = (appData as { sections?: Record<string, { rows?: { cells?: unknown[] }[] }> })
    .sections;
  if (!sections || typeof sections !== "object") return [];
  for (const sec of Object.values(sections)) {
    const rows = Array.isArray(sec?.rows) ? sec.rows : [];
    for (const row of rows) {
      const cells = Array.isArray(row?.cells) ? row.cells : [];
      for (const cell of cells) {
        if (typeof cell !== "string") continue;
        if (cell.includes("http")) {
          const matches = cell.match(URL_RE);
          if (matches) {
            for (const m of matches) {
              const cleaned = m.replace(/[),.;]+$/g, "");
              found.add(cleaned);
            }
          }
        }
        if (cell.includes("data:")) {
          const dataMatches = cell.match(DATA_URI_RE);
          if (dataMatches) {
            for (const m of dataMatches) found.add(m);
          }
        }
      }
    }
  }
  return [...found].sort();
}

export function safeAttachmentFilename(url: string, index: number): string {
  if (url.startsWith("data:")) {
    const mime = url.slice(5, url.indexOf(";")) || "bin";
    const ext = mime.includes("pdf")
      ? "pdf"
      : mime.includes("png")
        ? "png"
        : mime.includes("jpeg") || mime.includes("jpg")
          ? "jpg"
          : "bin";
    return `${String(index).padStart(3, "0")}_embedded.${ext}`;
  }
  try {
    const u = new URL(url);
    const base = u.pathname.split("/").filter(Boolean).pop() || `file-${index}`;
    const safe = base.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
    return `${String(index).padStart(3, "0")}_${safe || "attachment"}`;
  } catch {
    return `${String(index).padStart(3, "0")}_attachment`;
  }
}

/** Decode data: URI into raw bytes (browser / Node). */
export function decodeDataUri(
  uri: string,
): { ok: true; bytes: Uint8Array; contentType: string } | { ok: false; reason: string } {
  try {
    const m = /^data:([^;,]+);base64,(.+)$/i.exec(uri);
    if (!m) return { ok: false, reason: "unsupported-data-uri" };
    const contentType = m[1] || "application/octet-stream";
    const b64 = m[2] || "";
    if (typeof atob === "function") {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      if (!out.length) return { ok: false, reason: "empty-body" };
      return { ok: true, bytes: out, contentType };
    }
    return { ok: false, reason: "no-atob" };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "data-uri-decode-failed" };
  }
}
