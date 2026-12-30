import { supabase } from "@/admin/integrations/supabase/client";
import type { Json } from "@/admin/integrations/supabase/types";
import { newAccount, type AccountData } from "@/lib/accountability/model";
import { createAccountRepository, type AccountRepository } from "@/lib/accountability/repository";
import { cloudObject, HR_ACCOUNTABILITY_KEY, readHrCloudRow, writeHrCloudRow } from "./hr-cloud-row";

const dedicated = createAccountRepository(supabase, "hr");
const missingTable = (error: unknown) => typeof error === "object" && error !== null &&
  "code" in error && (error.code === "PGRST205" || error.code === "42P01") && "message" in error &&
  typeof error.message === "string" && error.message.includes("responsibility_accounts");

async function embeddedRow(user: string) {
  const { data, error } = await readHrCloudRow(user);
  if (error) throw error;
  const blob = cloudObject(data?.data);
  const saved = blob[HR_ACCOUNTABILITY_KEY];
  const state = saved === undefined ? newAccount("hr", Date.now()) : saved as unknown as AccountData;
  return { data, blob, state, embedded: saved !== undefined };
}

export const hrAccountabilityRepository: AccountRepository = {
  currentUser: dedicated.currentUser,
  async load(user) {
    const row = await embeddedRow(user);
    if (!row.embedded) {
      try { return await dedicated.load(user); }
      catch (error) { if (!missingTable(error)) throw error; }
    }
    return { user_id: user, revision: 0, state: row.state };
  },
  async update(user, apply) {
    let row = await embeddedRow(user);
    if (!row.embedded) {
      try { return await dedicated.update(user, apply); }
      catch (error) { if (!missingTable(error)) throw error; }
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) row = await embeddedRow(user);
      const next = apply(row.state);
      if (next === row.state) return next;
      const result = await writeHrCloudRow(user, row.data, {
        ...row.blob, [HR_ACCOUNTABILITY_KEY]: next as unknown as Json,
      });
      if (result.error) throw result.error;
      if (result.stamp) return next;
    }
    throw Error("HR Cloud changed in another tab. Please try again.");
  },
};
