import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { PBKDF2_ITERATIONS, type VaultBlob } from "./vault";

export const supabaseEnabled = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Clerk session token goes in via accessToken (third-party auth). RLS keys on auth.jwt() ->> 'sub'. */
export function supabaseFor(getToken: () => Promise<string | null>): SupabaseClient | null {
  if (!supabaseEnabled) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { accessToken: getToken });
}

// Live table public.vault_blobs(user_id text pk, v int, salt text, iv text, ct text, updated_at timestamptz). Checked 21 Dec 2026 AEST.
// Iterations are not stored, so a vault restored from the cloud always uses the current constant.
export async function pushVault(sb: SupabaseClient, userId: string, blob: VaultBlob) {
  const { error } = await sb.from("vault_blobs").upsert({ user_id: userId, v: blob.v, salt: blob.salt, iv: blob.iv, ct: blob.data, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

export async function pullVault(sb: SupabaseClient): Promise<VaultBlob | null> {
  const { data, error } = await sb.from("vault_blobs").select("v,salt,iv,ct").maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { v: 1, salt: data.salt, iv: data.iv, data: data.ct, iterations: PBKDF2_ITERATIONS } : null;
}
