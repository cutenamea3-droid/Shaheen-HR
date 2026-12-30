import { supabase } from "@/admin/integrations/supabase/client";
import type { Json } from "@/admin/integrations/supabase/types";

export const HR_ACCOUNTABILITY_KEY = "hrAccountability";
export type HrCloudRow = { data: Json; updated_at: string };

export function readHrCloudRow(userId: string) {
  return supabase.from("app_state").select("data, updated_at").eq("user_id", userId).maybeSingle();
}

export function cloudObject(value: Json | undefined): Record<string, Json | undefined> {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export function preserveHrAccountability(attendance: Json, previous: Json | undefined): Json {
  const saved = cloudObject(previous)[HR_ACCOUNTABILITY_KEY];
  return saved === undefined ? attendance : { ...cloudObject(attendance), [HR_ACCOUNTABILITY_KEY]: saved };
}

/** A stale read never writes over changes made by the other writer. */
export async function writeHrCloudRow(userId: string, previous: HrCloudRow | null, data: Json) {
  const last = previous ? Date.parse(previous.updated_at) : 0;
  const stamp = new Date(Math.max(Date.now(), last + 1)).toISOString();
  if (!previous) {
    const { error } = await supabase.from("app_state").insert({ user_id: userId, data, updated_at: stamp });
    return { stamp: error ? null : stamp, error: error?.code === "23505" ? null : error };
  }
  const { data: updated, error } = await supabase.from("app_state")
    .update({ data, updated_at: stamp }).eq("user_id", userId).eq("updated_at", previous.updated_at)
    .select("updated_at").maybeSingle();
  return { stamp: updated?.updated_at ?? null, error };
}
