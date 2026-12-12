import { useState } from "react";
import { Download } from "lucide-react";
import { downloadResumePdf } from "./resume-pdf";

export function CvA4Resume() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function onDownload() {
    setPending(true);
    setFailed(false);
    try {
      await downloadResumePdf();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <button type="button" className="cv-btn" onClick={onDownload} disabled={pending}>
        <Download aria-hidden />
        {pending ? "Preparing PDF…" : "Download Resume"}
      </button>
      {failed && <span className="cv-download-error" role="alert">The PDF couldn’t be prepared. Please try again.</span>}
    </div>
  );
}

export { buildResumePdf, downloadResumePdf } from "./resume-pdf";
