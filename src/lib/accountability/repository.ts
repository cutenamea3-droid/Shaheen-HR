import type { SupabaseClient } from "@supabase/supabase-js";
import { newAccount, type AccountData, type Scope } from "./model";

type Row = { user_id: string; revision: number; state: AccountData };
type AccountabilitySchema = {
  public: {
    Tables: {
      responsibility_accounts: {
        Row: Row; Insert: { user_id: string; state: AccountData };
        Update: { revision: number; state: AccountData }; Relationships: [];
      };
    };
    Views: Record<never, never>; Functions: Record<never, never>;
  };
};
export type AccountRepository = ReturnType<typeof createAccountRepository>;

export function createAccountRepository(client: unknown, scope: Scope) {
  // Both portals install this identical table contract on their own existing authenticated client.
  const db = client as SupabaseClient<AccountabilitySchema>;
  const table = () => db.from("responsibility_accounts");

  async function read(user: string): Promise<Row | null> {
    const { data, error } = await table().select("user_id,revision,state").eq("user_id", user).maybeSingle();
    if (error) throw error;
    return data;
  }

  async function currentUser() {
    const { data, error } = await db.auth.getUser();
    if (error || !data.user) throw new Error("Connect your existing dashboard account to use Accountability.");
    return data.user.id;
  }

  async function load(user: string) {
    const existing = await read(user);
    if (existing) return existing;
    const { error } = await table().insert({ user_id: user, state: newAccount(scope, Date.now()) });
    if (error && error.code !== "23505") throw error;
    const row = await read(user);
    if (!row) throw new Error("Your dashboard account does not have access to Accountability.");
    return row;
  }

  async function update(user: string, apply: (state: AccountData) => AccountData) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await load(user);
      const next = apply(row.state);
      if (next === row.state) return row.state;
      const { data, error } = await table()
        .update({ state: next, revision: row.revision + 1 })
        .eq("user_id", user).eq("revision", row.revision).select("revision").maybeSingle();
      if (error) throw error;
      if (data) return next;
    }
    throw new Error("Accountability changed in another tab. Please try again.");
  }

  return { currentUser, load, update };
}
