import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  cancelDriverInactivation,
  canConfirmDriverInactivation,
  confirmDriverInactivation,
  useDriverInactivationRequest,
} from "@/lib/store";

export function DriverInactivationDialog() {
  const request = useDriverInactivationRequest();
  return request && <InactivationChecklist key={request.rowId} request={request} />;
}

function InactivationChecklist({
  request,
}: {
  request: NonNullable<ReturnType<typeof useDriverInactivationRequest>>;
}) {
  const [accident, setAccident] = useState<"" | "yes" | "no">("");
  const [query, setQuery] = useState<"" | "submitted" | "follow-up" | "not-required">("");
  const [loadStopRemoved, setLoadStopRemoved] = useState(false);
  const [dmvRemoved, setDmvRemoved] = useState(false);
  const [reason, setReason] = useState("");
  const checklist = { accident, query, loadStopRemoved, dmvRemoved, reason };
  const canConfirm = canConfirmDriverInactivation(checklist);
  const selectClass = "w-full rounded-lg border bg-card px-3 py-2 text-base";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancelDriverInactivation();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Mark {request.name} inactive?</DialogTitle>
          <DialogDescription>
            Confirm removal from LoadStop and DMV enrollment before changing the roster status.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <label className="block space-y-1.5 text-sm font-semibold">
            <span>Reason for inactivation (optional)</span>
            <input
              className={selectClass}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={250}
            />
          </label>
          <label className="block space-y-1.5 text-sm font-semibold">
            <span>Was this driver involved in an accident?</span>
            <select
              className={selectClass}
              value={accident}
              onChange={(event) => {
                setAccident(event.target.value === "yes" ? "yes" : event.target.value === "no" ? "no" : "");
                setQuery("");
              }}
            >
              <option value="">Choose an answer</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </label>
          {accident === "yes" && (
            <div className="space-y-2 rounded-lg border border-warn/40 bg-warn-soft p-3">
              <label className="block space-y-1.5 text-sm font-semibold">
                <span>Did you submit the Clearinghouse follow-up query, if required?</span>
                <select
                  className={selectClass}
                  value={query}
                  onChange={(event) => {
                    const answer = event.target.value;
                    setQuery(
                      answer === "submitted" || answer === "follow-up" || answer === "not-required"
                        ? answer
                        : "",
                    );
                  }}
                >
                  <option value="">Choose an answer</option>
                  <option value="submitted">Yes, submitted</option>
                  <option value="follow-up">No or still needs review</option>
                  <option value="not-required">Reviewed, no follow-up required</option>
                </select>
              </label>
              <p className="text-sm">
                Review the Pre-Employment query on file. If Clearinghouse sent a record-change
                notice, FMCSA recommends a full follow-on query within 24 hours of that notice.
              </p>
              <p className="text-sm">
                If Clearinghouse shows Driver Prohibited, remove the driver from safety-sensitive
                work immediately.
              </p>
              {query === "follow-up" && (
                <p role="status" className="text-sm font-semibold">
                  Review the Clearinghouse notice and submit the follow-on query if required.
                </p>
              )}
            </div>
          )}
          <fieldset className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-sm font-semibold">Removal confirmations</legend>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-primary"
                checked={loadStopRemoved}
                onChange={(event) => setLoadStopRemoved(event.target.checked)}
              />
              I removed this driver from LoadStop.
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-primary"
                checked={dmvRemoved}
                onChange={(event) => setDmvRemoved(event.target.checked)}
              />
              I removed this driver from our DMV enrollment.
            </label>
          </fieldset>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={cancelDriverInactivation}>Cancel</Button>
          <Button
            disabled={!canConfirm}
            onClick={() => {
              if (confirmDriverInactivation(request, checklist)) {
                toast.success(`${request.name} marked inactive`);
              }
            }}
          >
            Mark inactive
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
