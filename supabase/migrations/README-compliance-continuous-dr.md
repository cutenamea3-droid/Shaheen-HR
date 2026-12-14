# Compliance Continuous DR — DB change-capture (DRAFT — do not apply without approval)

**Prod project:** `okzcwctsgurumnnzuxgg`  
**Status:** Documentation only. **Do not** run against Prod until the owner approves this specific migration.

## Purpose

Durable server-side change capture between daily full snapshots:

- Append-only `driver_compliance_dr_changes` (section id, actor, at, payload hash)
- Optional trigger on `tracker_sections` UPDATE to record `updated_at` / row hash
- RLS deny-all for authenticated; service_role / Edge Function only

## Why gated

- Touches Prod schema + RLS
- Needs service_role for Edge snapshot job
- Billing / off-site destination still separate approvals

## Suggested SQL (review only)

```sql
-- DRAFT — NOT APPLIED
create table if not exists public.driver_compliance_dr_changes (
  id bigserial primary key,
  occurred_at timestamptz not null default now(),
  section_id text,
  change_kind text not null,
  payload_sha256 text,
  actor_id uuid,
  meta jsonb not null default '{}'::jsonb
);

alter table public.driver_compliance_dr_changes enable row level security;

create policy driver_compliance_dr_changes_deny_all
  on public.driver_compliance_dr_changes
  for all to authenticated
  using (false) with check (false);
```

## Activation checklist

1. Owner written approval for this migration on Prod (or a branch DB first).
2. Off-site bucket + encryption custody approved.
3. Edge Function `compliance-dr-snapshot` secrets + cron approved.
4. App UI only flips `schedulerActive` after proven health check.
