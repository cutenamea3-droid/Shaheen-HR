# Compliance Continuous DR — Off-site & Scheduler Setup (approval-gated)

**Status:** NOT ACTIVE. Code + contracts ship in-repo; runtime stays off until owner approvals.

Prod Driver project (read-only until approved writes): `okzcwctsgurumnnzuxgg`

## What is live in the app today

| Capability                                         | Live?                                                                                  |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Manual Backup Now (JSON)                           | Yes                                                                                    |
| Complete Backup (ZIP / encrypted JSON)             | Yes — honest `INCOMPLETE` until encryption + secure RPCs + full activity + attachments |
| Restore Complete (dry-run → isolated → apply-safe) | Yes — browser/local only; no Prod overwrite                                            |
| Local change-capture outbox                        | Yes (browser durable)                                                                  |
| Local daily reminder                               | Yes (browser open only)                                                                |
| Off-site object storage upload                     | **No** (`offSiteConfigured: false`)                                                    |
| Server-side cron / Edge scheduler                  | **No** (`schedulerActive: false`)                                                      |
| Sensitive audit full export                        | **No** (deny-all RLS)                                                                  |

## Approvals required before activation

1. **Private off-site bucket** (R2 / S3 / GCS) — credentials, not public, not GitHub.
2. **Billing** if the bucket/plan is paid.
3. **Deploy Edge Function** `supabase/functions/compliance-dr-snapshot` + cron (`0 7 * * *` suggested UTC) with secrets.
4. **Encryption key custody** — passphrase / KMS separate from the bucket; documented rotation owner.
5. **Optional:** `service_role` (Dashboard only) export of `driver_sensitive_audit_log`.
6. **Optional:** Confirm Pages env `VITE_DRIVER_RATE_CARD_SECURE=1` and `VITE_DRIVER_DRUG_TESTS_SECURE=1`.
7. **Optional:** Supabase PITR / Dashboard backup policy review.
8. **Separate written approval** before any Prod restore / destructive SQL.

## Suggested activation order

1. Owner provisions private bucket + key custody.
2. Owner sets Edge Function secrets (bucket + encryption key ref) — never commit secrets.
3. Owner approves one dry-run Edge invocation writing to a **non-prod** prefix.
4. Owner approves cron enablement.
5. UI flips only when `offSiteConfigured` can be proven true from server health check (not localStorage).

## Do not

- Claim VERIFIED COMPLETE / continuous protection without evidence.
- Upload unencrypted driver archives to public destinations.
- Apply Prod migrations / RLS changes from this checklist without explicit per-change approval.
