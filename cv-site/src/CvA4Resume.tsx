/**
 * Separate A4 résumé surface — download-only React component.
 * Does not render the web portfolio layout; owns PDF generation UX.
 */
import { useState } from "react";
import { Download } from "lucide-react";
import { downloadResumePdf } from "./resume-pdf";

type Props = {
  className?: string;
  label?: string;
  variant?: "primary" | "ghost" | "plain";
};

export function CvA4Resume({
  className = "",
  label = "Download Resume",
  variant = "primary",
}: Props) {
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

  const base =
    variant === "primary"
      ? "cv-btn cv-btn-primary"
      : variant === "ghost"
        ? "cv-btn cv-btn-ghost"
        : "cv-btn";

  return (
    <>
      <button
        type="button"
        className={`${base} ${className}`.trim()}
        onClick={onDownload}
        disabled={pending}
        aria-busy={pending}
        aria-label="Download Resume"
      >
        <Download className="cv-ico" aria-hidden />
        <span className="cv-btn-label">{pending ? "Preparing PDF…" : label}</span>
      </button>
      {failed && <span role="alert">The PDF couldn’t be prepared. Please try again.</span>}
    </>
  );
}

export { buildResumePdf, downloadResumePdf } from "./resume-pdf";
