"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { SaltProviderNext } from "@salt-ds/core";
import { clearBlob, decryptKeys, encryptKeys, loadBlob, saveBlob, type Keys } from "@/lib/vault";

interface VaultCtx {
  hasVault: boolean;
  unlocked: boolean;
  keys: Keys;
  create(pass: string, keys: Keys): Promise<void>;
  unlock(pass: string): Promise<void>;
  save(pass: string, keys: Keys): Promise<void>;
  lock(): void;
  wipe(): void;
}

const Ctx = createContext<VaultCtx | null>(null);
export const useVault = (): VaultCtx => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useVault outside Providers");
  return v;
};

export function Providers({ children }: { children: ReactNode }) {
  const [keys, setKeys] = useState<Keys>({});
  const [unlocked, setUnlocked] = useState(false);
  const [hasVault, setHasVault] = useState(false);
  // Read after mounting, so the first render matches the server page.
  useEffect(() => { setHasVault(!!loadBlob()); }, []);

  const save = useCallback(async (pass: string, k: Keys) => {
    // A mistyped passphrase here would lock the owner out of every saved key, so it must open the current vault first.
    const current = loadBlob();
    if (current) await decryptKeys(current, pass).catch(() => { throw new Error("That passphrase does not open this vault, so nothing was saved."); });
    saveBlob(await encryptKeys(k, pass));
    setKeys(k); setUnlocked(true); setHasVault(true);
  }, []);
  const value = useMemo<VaultCtx>(() => ({
    hasVault, unlocked, keys,
    save,
    async create(pass, k) {
      if (loadBlob()) throw new Error("This browser already has a vault. Reload the page to unlock it.");
      await save(pass, k);
    },
    async unlock(pass) {
      const b = loadBlob();
      if (!b) throw new Error("No vault on this device.");
      setKeys(await decryptKeys(b, pass)); setUnlocked(true);
    },
    lock() { setKeys({}); setUnlocked(false); },
    wipe() { clearBlob(); setKeys({}); setUnlocked(false); setHasVault(false); },
  }), [hasVault, unlocked, keys, save]);

  return (
    <SaltProviderNext mode="light" density="low" accent="teal" corner="rounded">
      <Ctx.Provider value={value}>{children}</Ctx.Provider>
    </SaltProviderNext>
  );
}
