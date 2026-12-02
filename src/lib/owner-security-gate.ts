/** Shared owner security gate for sensitive actions (password change).
 * Pure string check — no auth clients or portal data shared across modules.
 */

export const OWNER_OF_ALL_QUESTION = "who is Owner of All of this?";

export const OWNER_OF_ALL_ANSWER = "allah";

export const OWNER_GATE_REJECT_MSG = "Owner verification failed.";

export const OWNER_GATE_CANCEL_MSG = "Password update cancelled.";

/** Exact word match after trim; case-insensitive. */
export function checkOwnerOfAllAnswer(answer: string | null | undefined): boolean {
  return (answer ?? "").trim().toLowerCase() === OWNER_OF_ALL_ANSWER;
}

/**
 * Prompt for the owner gate. Returns true only when the answer is Allah.
 * Cancel (null) and wrong answers both fail closed.
 */
export function promptOwnerOfAllGate(): { ok: true } | { ok: false; reason: "cancel" | "reject" } {
  const answer = window.prompt(OWNER_OF_ALL_QUESTION);
  if (answer == null) return { ok: false, reason: "cancel" };
  if (!checkOwnerOfAllAnswer(answer)) return { ok: false, reason: "reject" };
  return { ok: true };
}
