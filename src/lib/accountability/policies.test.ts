import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const adminA = "00000000-0000-4000-8000-000000000001";
const adminB = "00000000-0000-4000-8000-000000000002";
const standard = "00000000-0000-4000-8000-000000000003";

it.each([["supabase", "driver"], ["admin-supabase", "hr"]])("isolates personal rows in %s", async (folder, prefix) => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      grant usage on schema auth to anon, authenticated;
      create table auth.users (id uuid primary key);
      insert into auth.users values ('${adminA}'), ('${adminB}'), ('${standard}');
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.${prefix}_portal_is_admin() returns boolean language sql stable as
        $$ select auth.uid() in ('${adminA}'::uuid, '${adminB}'::uuid) $$;
    `);
    await db.exec(readFileSync(`${folder}/migrations/20261229130000_responsibility_accounts.sql`, "utf8"));
    await db.exec(`set role authenticated; set test.uid = '${adminA}';`);
    await db.exec(`insert into public.responsibility_accounts (user_id, state) values ('${adminA}', '{}')`);
    expect((await db.query("select user_id from public.responsibility_accounts")).rows).toEqual([{ user_id: adminA }]);
    await db.exec(`set test.uid = '${adminB}';`);
    expect((await db.query("select user_id from public.responsibility_accounts")).rows).toEqual([]);
    expect((await db.query("update public.responsibility_accounts set revision = 1 returning user_id")).rows).toEqual([]);
    await db.exec(`set test.uid = '${standard}';`);
    await expect(db.exec(`insert into public.responsibility_accounts (user_id, state) values ('${standard}', '{}')`)).rejects.toThrow(/row-level security/);
    await db.exec("reset role; set role anon;");
    await expect(db.query("select * from public.responsibility_accounts")).rejects.toThrow(/permission denied/);
  } finally {
    await db.close();
  }
}, 30_000);
