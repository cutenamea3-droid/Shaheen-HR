import { cn } from "@/lib/utils";

/** Labeled filter groups — presentation only. */
export function FilterRack({
  className,
  compact,
  children,
}: {
  className?: string;
  /** Work Mode: hide labels, tighten gaps so the table moves up. */
  compact?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "tracker-filter-rack",
        compact && "tracker-filter-rack-compact",
        className,
      )}
      data-compact={compact ? "1" : undefined}
    >
      {children}
    </div>
  );
}

export function FilterGroup({
  label,
  children,
  className,
  hideLabel,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
  /** Keep aria-label; omit visible label (Work Mode). */
  hideLabel?: boolean;
}) {
  return (
    <div
      className={cn("tracker-filter-rack-group", hideLabel && "tracker-filter-rack-group-bare", className)}
      role="group"
      aria-label={label}
    >
      {!hideLabel && <span className="tracker-filter-rack-label">{label}</span>}
      {children}
    </div>
  );
}
