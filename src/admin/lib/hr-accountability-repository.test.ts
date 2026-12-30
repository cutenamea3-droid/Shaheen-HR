import { beforeEach, expect, it, vi } from "vitest";
import type { Json } from "@/admin/integrations/supabase/types";
import { HR_ACCOUNTABILITY_KEY, preserveHrAccountability } from "./hr-cloud-row";
import { hrAccountabilityRepository } from "./hr-accountability-repository";

const mock = vi.hoisted(() => ({
  row: { data: {} as Record<string, Json>, updated_at: "" },
  missing: true,
  writeRace: false,
  dedicatedCalls: 0,
}));
vi.mock("@/admin/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "hr-user" } }, error: null }) },
    from(table: string) {
      if (table === "responsibility_accounts") {
        mock.dedicatedCalls++;
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({
          data: null, error: mock.missing ? { code: "PGRST205", message: "Missing responsibility_accounts" } :
            { code: "42501", message: "Access denied" },
        }) }) }) };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: structuredClone(mock.row), error: null }) }) }),
        update: (patch: typeof mock.row) => ({
          eq: (_column: string, owner: string) => ({
            eq: (_timestampColumn: string, stamp: string) => ({ select: () => ({ maybeSingle: async () => {
              expect(owner).toBe("hr-user");
              if (mock.writeRace) {
                mock.writeRace = false;
                mock.row.data.records = { today: "new attendance" };
                mock.row.updated_at = "2026-12-30T12:00:01.000Z";
              }
              if (stamp !== mock.row.updated_at) return { data: null, error: null };
              mock.row = patch;
              return { data: { updated_at: patch.updated_at }, error: null };
            } }) }),
          }),
        }),
      };
    },
  },
}));

beforeEach(() => {
  mock.row = { data: { records: { today: "attendance" }, hrFinance: { other: 1 } }, updated_at: "2026-12-30T12:00:00.000Z" };
  mock.missing = true;
  mock.writeRace = false;
  mock.dedicatedCalls = 0;
});

it("saves within existing HR Cloud storage and preserves attendance and finance through a concurrent write", async () => {
  const user = await hrAccountabilityRepository.currentUser();
  expect((await hrAccountabilityRepository.load(user)).state.templates).not.toEqual({});
  mock.writeRace = true;
  await hrAccountabilityRepository.update(user, (state) => ({ ...state, snoozeUntil: 42 }));
  expect(mock.row.data.records).toEqual({ today: "new attendance" });
  expect(mock.row.data.hrFinance).toEqual({ other: 1 });
  expect((await hrAccountabilityRepository.load(user)).state.snoozeUntil).toBe(42);
  expect(preserveHrAccountability({ records: { today: "next attendance edit" } }, mock.row.data))
    .toEqual({ records: { today: "next attendance edit" }, [HR_ACCOUNTABILITY_KEY]: mock.row.data[HR_ACCOUNTABILITY_KEY] });
});

it("does not use the fallback when dedicated storage rejects access", async () => {
  mock.missing = false;
  await expect(hrAccountabilityRepository.load("hr-user")).rejects.toMatchObject({ code: "42501" });
  expect(mock.row.data[HR_ACCOUNTABILITY_KEY]).toBeUndefined();
});
