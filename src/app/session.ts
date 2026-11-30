// صيدليتي — برنامج المطوّر: the unlocked signing keys live ONLY in memory, as non-extractable CryptoKeys.
// They lock after IDLE_LOCK_MS without a touch, HIDDEN_LOCK_MS after the app goes to the background, and on demand.
import { HIDDEN_LOCK_MS, IDLE_LOCK_MS } from "../config";
import { unlockKeyFile, type KeyFileRecord, type PhonePurpose } from "../core/keyfile";

interface Unlocked {
  kid: number;
  key: CryptoKey;
}

const unlocked = new Map<PhonePurpose, Unlocked>();
const listeners = new Set<() => void>();
let idleTimer: number | undefined;
let hiddenTimer: number | undefined;

function changed(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // a view that went away
    }
  }
}

export function onLockChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function isUnlocked(purpose: PhonePurpose): boolean {
  return unlocked.has(purpose);
}

export function unlockedPurposes(): PhonePurpose[] {
  return [...unlocked.keys()];
}

/** The key for signing now (also counts as activity). */
export function signingKey(purpose: PhonePurpose): Unlocked {
  const k = unlocked.get(purpose);
  if (!k) throw new Error(purpose === "LIC" ? "مفتاح التراخيص مقفول — افتحه من «المفاتيح» الأول." : "مفتاح تصاريح الدعم مقفول — افتحه من «المفاتيح» الأول.");
  touch();
  return k;
}

export async function unlock(rec: KeyFileRecord, passphrase: string, onProgress?: (f: number) => void): Promise<void> {
  const out = await unlockKeyFile(rec, passphrase, { onProgress });
  unlocked.set(out.purpose, { kid: out.kid, key: out.key });
  touch();
  changed();
}

export function lockAll(): void {
  if (!unlocked.size) return;
  unlocked.clear();
  window.clearTimeout(idleTimer);
  changed();
}

export function touch(): void {
  if (!unlocked.size) return;
  window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(lockAll, IDLE_LOCK_MS);
}

export function installAutoLock(): void {
  for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, touch, { passive: true });
  document.addEventListener("visibilitychange", () => {
    window.clearTimeout(hiddenTimer);
    if (document.visibilityState === "hidden") hiddenTimer = window.setTimeout(lockAll, HIDDEN_LOCK_MS);
  });
  window.addEventListener("pagehide", lockAll);
}
