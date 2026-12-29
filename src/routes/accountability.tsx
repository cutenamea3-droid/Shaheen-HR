import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "@/components/tracker/AdminOnly";
import { AppShell } from "@/components/tracker/AppShell";

export const Route = createFileRoute("/accountability")({
  head: () => ({ meta: [{ title: "Daily Accountability — Shaheen Driver Compliance" }] }),
  component: () => (
    <AdminOnly>
      <AppShell title="Daily Accountability">{null}</AppShell>
    </AdminOnly>
  ),
});
