// صيدليتي — برنامج المطوّر: the developer key files made on the laptop by developer_tools/rotate_keys.cjs
// (developer_tools/key-store.cjs), opened here with the same passphrase:
//   { v:1, purpose, kid, spki, kdf:{ name:"scrypt", N, r, p, salt }, cipher:"aes-256-gcm", iv, ct, tag }
//   ct = AES-256-GCM(PKCS#8 DER); key = scrypt(NFC(passphrase), salt, 32); AAD = "saydaliti-signing-key|P|kid|spki"
// Only LIC (licenses + device tickets) and SUP (support passes) may live on the phone: UPD / IDX files are refused.
// The decrypted key becomes a NON-EXTRACTABLE WebCrypto key; the DER bytes are wiped right after the import.
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { concat, fromBase64, utf8, wipe } from "./bytes";
import { importVerifyKey, KEY_SETS, type Purpose } from "./codec";

export const PHONE_PURPOSES = ["LIC", "SUP"] as const;
export type PhonePurpose = (typeof PHONE_PURPOSES)[number];
export const MIN_PASSPHRASE = 12;

export interface KeyFileRecord {
  v: 1;
  purpose: Purpose;
  kid: number;
  spki: string;
  kdf: { name: "scrypt"; N: number; r: number; p: number; salt: string };
  cipher: "aes-256-gcm";
  iv: string;
  ct: string;
  tag: string;
}

export class KeyFileError extends Error {
  constructor(
    public code: "FORMAT" | "PURPOSE" | "UNTRUSTED" | "PARAMS" | "WRONG_PASSPHRASE" | "MISMATCH",
    message: string
  ) {
    super(message);
  }
}

const PURPOSE_AR: Record<Purpose, string> = { LIC: "التراخيص", UPD: "تحديثات البرنامج", IDX: "تحديثات الأسعار", SUP: "تصاريح الدعم" };

/** Shape check of a pasted / picked key file (no secret is touched). */
export function parseKeyFile(text: string): KeyFileRecord {
  let rec: any;
  try {
    rec = JSON.parse(String(text));
  } catch {
    throw new KeyFileError("FORMAT", "الملف ده مش ملف مفتاح صيدليتي (.key.json).");
  }
  const ok =
    rec && rec.v === 1 && typeof rec.purpose === "string" && Number.isInteger(rec.kid) && typeof rec.spki === "string" &&
    rec.kdf && rec.kdf.name === "scrypt" && typeof rec.kdf.salt === "string" && rec.cipher === "aes-256-gcm" &&
    typeof rec.iv === "string" && typeof rec.ct === "string" && typeof rec.tag === "string";
  if (!ok) throw new KeyFileError("FORMAT", "الملف ده مش ملف مفتاح صيدليتي (.key.json).");
  if (!["LIC", "UPD", "IDX", "SUP"].includes(rec.purpose)) throw new KeyFileError("FORMAT", "نوع المفتاح في الملف غير معروف.");
  const iv = fromBase64(rec.iv);
  const tag = fromBase64(rec.tag);
  const salt = fromBase64(rec.kdf.salt);
  const ct = fromBase64(rec.ct);
  if (!iv || iv.length !== 12 || !tag || tag.length !== 16 || !salt || salt.length < 16 || !ct || ct.length < 32 || ct.length > 512) {
    throw new KeyFileError("FORMAT", "ملف المفتاح ناقص أو متلخبط.");
  }
  return rec as KeyFileRecord;
}

/** The file must be a phone purpose AND exactly a key the apps trust today (same kid + same public key). */
export function checkTrusted(rec: KeyFileRecord): PhonePurpose {
  if (!(PHONE_PURPOSES as readonly string[]).includes(rec.purpose)) {
    throw new KeyFileError(
      "PURPOSE",
      `ده مفتاح ${PURPOSE_AR[rec.purpose]} — بيفضل على اللابتوب بس. الموبايل بيشيل مفتاح التراخيص (LIC) ومفتاح تصاريح الدعم (SUP).`
    );
  }
  const entry = KEY_SETS[rec.purpose].find((k) => k.kid === rec.kid);
  if (!entry || entry.spki !== rec.spki) {
    throw new KeyFileError("UNTRUSTED", `مفتاح ${PURPOSE_AR[rec.purpose]} رقم ${rec.kid} مش هو اللي البرامج بتثق فيه دلوقتي (اتغيّر أو ملف قديم).`);
  }
  if (entry.standby) {
    throw new KeyFileError("UNTRUSTED", `ده المفتاح الاحتياطي (${rec.purpose}-k${rec.kid}) — مكانه النسخة اللي برّه الجهاز، مش الموبايل.`);
  }
  return rec.purpose as PhonePurpose;
}

export function scryptParamsOk(kdf: KeyFileRecord["kdf"]): boolean {
  const N = Number(kdf.N);
  const r = Number(kdf.r);
  const p = Number(kdf.p);
  return N >= 1024 && N <= 1 << 20 && (N & (N - 1)) === 0 && r >= 1 && r <= 32 && p >= 1 && p <= 4;
}

export type ScryptFn = (password: Uint8Array, salt: Uint8Array, params: { N: number; r: number; p: number }, onProgress?: (f: number) => void) => Promise<Uint8Array>;

export const nobleScrypt: ScryptFn = (password, salt, { N, r, p }, onProgress) =>
  scryptAsync(password, salt, { N, r, p, dkLen: 32, maxmem: 256 * 1024 * 1024, onProgress, asyncTick: 25 });

function aad(rec: KeyFileRecord): Uint8Array {
  return utf8(`saydaliti-signing-key|${rec.purpose}|${rec.kid}|${rec.spki}`);
}

/**
 * Opens a key file → { kid, key } with key = non-extractable ECDSA P-256 signing key.
 * Throws KeyFileError("WRONG_PASSPHRASE") for a wrong passphrase OR any change to the file (GCM + AAD).
 */
export async function unlockKeyFile(
  rec: KeyFileRecord,
  passphrase: string,
  opts: { scrypt?: ScryptFn; onProgress?: (f: number) => void } = {}
): Promise<{ purpose: PhonePurpose; kid: number; key: CryptoKey }> {
  const purpose = checkTrusted(rec);
  if (!scryptParamsOk(rec.kdf)) throw new KeyFileError("PARAMS", "إعدادات تشفير الملف غير مدعومة.");
  const salt = fromBase64(rec.kdf.salt) as Uint8Array;
  const pw = utf8(String(passphrase ?? "").normalize("NFC"));
  let dk: Uint8Array | null = null;
  let der: Uint8Array | null = null;
  try {
    dk = await (opts.scrypt || nobleScrypt)(pw, salt, { N: Number(rec.kdf.N), r: Number(rec.kdf.r), p: Number(rec.kdf.p) }, opts.onProgress);
    const aesKey = await crypto.subtle.importKey("raw", dk as BufferSource, { name: "AES-GCM" }, false, ["decrypt"]);
    try {
      der = new Uint8Array(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: fromBase64(rec.iv) as BufferSource, additionalData: aad(rec) as BufferSource, tagLength: 128 },
          aesKey,
          concat(fromBase64(rec.ct) as Uint8Array, fromBase64(rec.tag) as Uint8Array) as BufferSource
        )
      );
    } catch {
      throw new KeyFileError("WRONG_PASSPHRASE", "الباسورد غلط (أو الملف اتعدّل).");
    }
    const key = await crypto.subtle.importKey("pkcs8", der as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    // the private key must belong to the public key the apps trust (a signature made now must verify)
    const probe = utf8(`saydaliti-key-check|${rec.purpose}|${rec.kid}`);
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, probe as BufferSource);
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, await importVerifyKey(rec.spki), sig, probe as BufferSource);
    if (!ok) throw new KeyFileError("MISMATCH", "المفتاح اللي جوه الملف مش بتاع المفتاح العام المكتوب فيه.");
    return { purpose, kid: rec.kid, key };
  } finally {
    wipe(pw);
    wipe(dk);
    wipe(der);
  }
}
