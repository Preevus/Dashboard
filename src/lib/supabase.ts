import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { VaultBlob } from "./vault";

export const supabaseEnabled = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Clerk session token goes in via accessToken (third-party auth). RLS keys on auth.jwt() ->> 'sub'. */
export function supabaseFor(getToken: () => Promise<string | null>): SupabaseClient | null {
  if (!supabaseEnabled) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { accessToken: getToken });
}

export async function pushVault(sb: SupabaseClient, userId: string, blob: VaultBlob) {
  const { error } = await sb.from("vault_backups").upsert({ user_id: userId, blob, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export async function pullVault(sb: SupabaseClient): Promise<VaultBlob | null> {
  const { data, error } = await sb.from("vault_backups").select("blob").maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.blob as VaultBlob) ?? null;
}
