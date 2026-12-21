import { useEffect, useRef, useState } from "react";
import { Download, FilePlus2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useViewMode } from "@/lib/viewmode";
import { useOptionalPortalAccount } from "./LockGate";

const BUCKET = "driver-other-documents";
const TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;
const PAGE_SIZE = 100;

function driverFolder(driverId: string) {
  return Array.from(new TextEncoder().encode(driverId), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function documentName(key: string) {
  return key.slice(37);
}

async function listFiles(folder: string) {
  const files: string[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase.storage.from(BUCKET).list(folder, {
      offset,
      limit: PAGE_SIZE,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    files.push(
      ...data
        .filter((item) => item.id && /^[0-9a-f-]{36}_/.test(item.name))
        .map((item) => item.name),
    );
    if (data.length < PAGE_SIZE)
      return files.sort((a, b) => documentName(a).localeCompare(documentName(b)));
  }
}

export function DriverOtherDocuments({ driverId }: { driverId: string }) {
  const { account } = useOptionalPortalAccount() ?? {};
  return account?.active && account.role === "admin" && driverId ? (
    <DriverDocumentFiles key={driverId} folder={driverFolder(driverId)} />
  ) : null;
}

function DriverDocumentFiles({ folder }: { folder: string }) {
  const [files, setFiles] = useState<string[] | null>(null);
  const [error, setError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [revision, setRevision] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const view = useViewMode();

  useEffect(() => {
    let alive = true;
    setError(false);
    listFiles(folder)
      .then((next) => {
        if (alive) setFiles(next);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [folder, revision]);

  async function upload(file: File) {
    if (!TYPES.includes(file.type) || file.size === 0 || file.size > MAX_BYTES) {
      toast.error("Choose a PDF, JPEG, PNG, or WebP file up to 10 MB.");
      return;
    }
    const name = file.name
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9._-]+/g, "_")
      .slice(-140);
    const key = `${crypto.randomUUID()}_${name || "document"}`;
    setUploading(true);
    try {
      const { error: failure } = await supabase.storage
        .from(BUCKET)
        .upload(`${folder}/${key}`, file, {
          contentType: file.type,
          upsert: false,
        });
      if (failure) throw failure;
      setFiles((current) =>
        current
          ? [...current, key].sort((a, b) => documentName(a).localeCompare(documentName(b)))
          : [key],
      );
      setRevision((value) => value + 1);
      toast.success("Document uploaded");
    } catch {
      toast.error("Document could not be uploaded. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  async function download(key: string) {
    try {
      const { data, error: failure } = await supabase.storage
        .from(BUCKET)
        .download(`${folder}/${key}`);
      if (failure || !data) throw failure ?? new Error("Missing document");
      const url = URL.createObjectURL(data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = documentName(key);
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
    } catch {
      toast.error("Document could not be downloaded. Please try again.");
    }
  }

  return (
    <div className="space-y-3 p-4">
      {!view && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={input}
            type="file"
            accept={TYPES.join(",")}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
          <Button type="button" disabled={uploading} onClick={() => input.current?.click()}>
            <FilePlus2 className="size-4" />
            {uploading ? "Uploading…" : "Add Other Document"}
          </Button>
          <span className="text-sm text-muted-foreground">PDF or image · up to 10 MB</span>
        </div>
      )}
      {error ? (
        <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
          Documents could not be loaded.
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRevision((value) => value + 1)}
          >
            Retry
          </Button>
        </div>
      ) : files == null ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading documents…
        </p>
      ) : files.length === 0 ? (
        <p className="text-sm text-muted-foreground">No uploaded documents for this driver.</p>
      ) : (
        <ul className="space-y-2">
          {files.map((key) => (
            <li key={key} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2">
              <span className="min-w-0 flex-1 break-words text-sm font-semibold">
                {documentName(key)}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void download(key)}
                aria-label={`Download ${documentName(key)}`}
              >
                <Download className="size-4" />
                Download
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
