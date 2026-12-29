// صيدليتي — برنامج المطوّر: what stays on THIS phone (IndexedDB):
//   keys    the imported key files, still encrypted exactly as they came from the laptop (no passphrase here)
//   outbox  licenses / cancellations / audit lines made while offline, sent to Supabase at the next sign-in
import type { KeyFileRecord } from "../core/keyfile";

const DB_NAME = "saydaliti-admin";
const DB_VERSION = 1;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("keys")) db.createObjectStore("keys", { keyPath: "id" });
      if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("التخزين على الموبايل مش متاح (وضع التصفح الخفي؟)."));
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export interface StoredKey {
  id: string;
  importedAt: string;
  record: KeyFileRecord;
}

export function keyId(rec: KeyFileRecord): string {
  return `${rec.purpose}-k${rec.kid}`;
}

export async function saveKey(rec: KeyFileRecord): Promise<void> {
  await tx("keys", "readwrite", (s) => s.put({ id: keyId(rec), importedAt: new Date().toISOString(), record: rec } satisfies StoredKey));
}

export async function listKeys(): Promise<StoredKey[]> {
  const all = await tx<StoredKey[]>("keys", "readonly", (s) => s.getAll() as IDBRequest<StoredKey[]>);
  return (Array.isArray(all) ? all : []).sort((a, b) => a.id.localeCompare(b.id));
}

export async function deleteKey(id: string): Promise<void> {
  await tx("keys", "readwrite", (s) => s.delete(id));
}

export type OutboxItem =
  | { seq?: number; kind: "license"; row: Record<string, unknown>; at: string }
  | { seq?: number; kind: "cancel"; row: Record<string, unknown>; at: string }
  | { seq?: number; kind: "audit"; row: Record<string, unknown>; at: string };

export async function addOutbox(item: OutboxItem): Promise<void> {
  await tx("outbox", "readwrite", (s) => s.add(item));
}

export async function listOutbox(): Promise<OutboxItem[]> {
  const all = await tx<OutboxItem[]>("outbox", "readonly", (s) => s.getAll() as IDBRequest<OutboxItem[]>);
  return Array.isArray(all) ? all : [];
}

export async function removeOutbox(seq: number): Promise<void> {
  await tx("outbox", "readwrite", (s) => s.delete(seq));
}
