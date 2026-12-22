// BYOK vault: keys are encrypted in the browser with AES-GCM. The AES key comes from a passphrase via PBKDF2.
export const PBKDF2_ITERATIONS = 310_000;
const STORAGE = "frd.vault.v1";

export interface VaultBlob { v: 1; salt: string; iv: string; data: string; iterations: number }
export type Keys = Record<string, string>;

const b64 = (u: Uint8Array): string => btoa(String.fromCharCode(...u));
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pass: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptKeys(keys: Keys, pass: string): Promise<VaultBlob> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derive(pass, salt, PBKDF2_ITERATIONS);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(keys)));
  return { v: 1, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(ct)), iterations: PBKDF2_ITERATIONS };
}

export async function decryptKeys(blob: VaultBlob, pass: string): Promise<Keys> {
  try {
    const key = await derive(pass, unb64(blob.salt), blob.iterations);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(blob.iv) }, key, unb64(blob.data));
    return JSON.parse(new TextDecoder().decode(pt)) as Keys;
  } catch {
    throw new Error("Wrong passphrase or corrupted vault.");
  }
}

export const loadBlob = (): VaultBlob | null => {
  try { const s = localStorage.getItem(STORAGE); return s ? (JSON.parse(s) as VaultBlob) : null; } catch { return null; }
};
export const saveBlob = (b: VaultBlob) => {
  try { localStorage.setItem(STORAGE, JSON.stringify(b)); }
  catch { throw new Error("This browser is blocking storage or has run out of it, so nothing was saved. Allow site data for this page and try again."); }
};
export const clearBlob = () => { try { localStorage.removeItem(STORAGE); } catch { /* storage blocked, so nothing is stored */ } };
