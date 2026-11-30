/**
 * Compliance DR — daily / incremental snapshot Edge Function (STUB).
 *
 * NOT deployed / NOT scheduled. Activation requires owner approval for:
 * - private off-site bucket credentials
 * - encryption key custody
 * - cron schedule
 * - optional service_role for sensitive audit export
 *
 * This file exists so the continuous DR code path is reviewable and ready to wire.
 * Do not claim schedulerActive / offSiteConfigured until a health check proves uploads.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

type SnapshotRequest = {
  mode?: "full" | "incremental" | "health";
  dryRun?: boolean;
};

Deno.serve(async (req) => {
  if (req.method !== "POST" && req.method !== "GET") {
    return new Response("Method not allowed", { status: 405 });
  }

  const body = (req.method === "POST" ? await req.json().catch(() => ({})) : {}) as SnapshotRequest;
  const mode = body.mode ?? "health";

  const offSiteConfigured = Boolean(
    Deno.env.get("DR_OFFSITE_BUCKET") && Deno.env.get("DR_OFFSITE_ACCESS_KEY"),
  );
  const encryptionConfigured = Boolean(Deno.env.get("DR_ARCHIVE_PASSPHRASE") || Deno.env.get("DR_KMS_KEY_ID"));

  if (mode === "health" || !offSiteConfigured || !encryptionConfigured) {
    return Response.json({
      ok: false,
      schedulerActive: false,
      offSiteConfigured,
      encryptionConfigured,
      message:
        "compliance-dr-snapshot inactive — set DR_OFFSITE_* + encryption secrets and enable cron only after owner approval",
      approvalsNeeded: [
        "Private off-site bucket credentials",
        "Encryption key custody",
        "Cron enablement",
      ],
    });
  }

  // Guard: never write to Prod without explicit dryRun=false + APPROVE_PROD_SNAPSHOT=1
  if (body.dryRun !== false || Deno.env.get("APPROVE_PROD_SNAPSHOT") !== "1") {
    return Response.json({
      ok: false,
      dryRunBlocked: true,
      message: "Refusing snapshot write — set dryRun:false and APPROVE_PROD_SNAPSHOT=1 only with written approval",
    });
  }

  // Placeholder: real implementation would collect via service role RPCs, encrypt, PUT object.
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) {
    return Response.json({ ok: false, message: "Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY" }, { status: 500 });
  }

  // Touch client construction only — no table writes in stub path.
  createClient(url, key, { auth: { persistSession: false } });

  return Response.json({
    ok: false,
    message: "Snapshot writer not implemented until activation PR + owner approval",
  });
});
