// صيدليتي — برنامج المطوّر: the SAME byte formats as the apps and the server (keep in sync):
//   license        electron/license-codec.cjs        "SAYD2."    + b64url(kid | payload | sig)
//   support pass   electron/support-pass-codec.cjs   "SAYDSUP1." + b64url(kid | payload | sig)
//   device ticket  electron/device-key-core.cjs      "SAYDDEV1." + b64url(kid | payload | sig)
// sig = ECDSA P-256 / SHA-256, IEEE-P1363 (64 bytes r||s), over kid | payload (electron/signing-core.cjs).
// Signing uses a NON-EXTRACTABLE WebCrypto key (keyfile.ts); tests check these bytes against the Node modules.
import { concat, fromBase64, fromBase64Url, fromHex, randomBytes, readU16, readU32, sha256, toBase64Url, toHex, utf8, writeU16, writeU32 } from "./bytes";
import { IDX, LIC, SUP, UPD, type SigningKey } from "./signing-keys";

export const LICENSE_PREFIX = "SAYD2.";
export const SUPPORT_PASS_PREFIX = "SAYDSUP1.";
export const TICKET_PREFIX = "SAYDDEV1.";
export const LEGACY_KID = 1;
export const MIN_NEW_KID = 2;
export const MAX_KID = 63;
export const SIG_BYTES = 64;
export const LIFETIME_DAYS = 0xffff;
export const EPOCH_UTC_MS = Date.UTC(2020, 0, 1);
export const DAY_MS = 86_400_000;
export const MINUTE_MS = 60_000;
export const FALLBACK_HARDWARE_ID = "SAYD-A1B2-C3D4-E5F6";
export const HW_RE = /^SAYD-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/;
export const CODE_RE = /^[A-Z0-9_-]*$/;

export const FEATURES = Object.freeze({ base: 1, pro: 2, ai: 4, cloud: 8, einvoice: 16 } as const);
export type Feature = keyof typeof FEATURES;
export const FEATURE_NAMES = Object.keys(FEATURES) as Feature[];

export const SUPPORT_SCOPES = Object.freeze({ import: 1, diagnostics: 2, repair: 4, reset_admin_password: 8, full_view: 16 } as const);
export type SupportScope = keyof typeof SUPPORT_SCOPES;
export const SUPPORT_SCOPE_NAMES = Object.keys(SUPPORT_SCOPES) as SupportScope[];
export const SUPPORT_PASS_DURATION_MINUTES = 6 * 60;

export const TICKET_OPS = Object.freeze({ reset: 1, revoke: 2, unrevoke: 3 } as const);
export type TicketOp = keyof typeof TICKET_OPS;
export const TICKET_MAX_MINUTES = 24 * 60;

export type Purpose = "LIC" | "UPD" | "IDX" | "SUP";
export const KEY_SETS: Record<Purpose, SigningKey[]> = { LIC, UPD, IDX, SUP };

// ------------------------------------------------------------------------------------------------ helpers
export function normalizeHardwareId(text: unknown): string {
  return String(text ?? "").trim().toUpperCase();
}

/** "SAYD-1A2B-3C4D-5E6F" → "1A2B3C4D5E6F" (or null). */
export function hardwareIdToHex(hardwareId: unknown): string | null {
  const m = normalizeHardwareId(hardwareId).match(/^SAYD-([0-9A-F]{4})-([0-9A-F]{4})-([0-9A-F]{4})$/);
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

export function hexToHardwareId(hex: string): string {
  const h = hex.toUpperCase();
  return `SAYD-${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}`;
}

/** "YYYYMMDD" → days since 2020-01-01, or null for an impossible / out-of-range date. */
export function dateToDays(yyyymmdd: unknown): number | null {
  const m = String(yyyymmdd ?? "").match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(ms);
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return null;
  const days = Math.round((ms - EPOCH_UTC_MS) / DAY_MS);
  return days >= 0 && days < LIFETIME_DAYS ? days : null;
}

export function daysToDate(days: number): string {
  const d = new Date(EPOCH_UTC_MS + days * DAY_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** Removes the spaces / line breaks a messenger adds when a token is pasted. */
export function normalizeTokenText(text: unknown): string {
  return String(text ?? "").replace(/\s+/g, "");
}

/** First 16 hex of SHA-256 of the token text (the same "sha256:" part developer_tools/keygen.cjs logs). */
export async function tokenFingerprint(token: string): Promise<string> {
  return toHex(await sha256(utf8(normalizeTokenText(token)))).slice(0, 16);
}

// ------------------------------------------------------------------------------------------------ license
export interface LicenseFields {
  hardwareId: string;
  /** "YYYYMMDD" or "lifetime" */
  expiry: string;
  features: string[];
  tenantId?: string;
  branchCode?: string;
  aiMonthlyLimit?: number;
  /** Bought once (version 2): the last day of each monthly package, "YYYYMMDD" or null. expiry must be "lifetime". */
  ends?: LicenseEnds | null;
}

export interface LicenseEnds {
  updates: string | null;
  cloud: string | null;
  ai: string | null;
}
export const END_KEYS = ["updates", "cloud", "ai"] as const;

/** Mirror of license-codec.cjs encodePayload (nowMs = the issue day; the caller checks the clock first). */
export function encodeLicensePayload(fields: LicenseFields, nowMs: number): Uint8Array {
  const hwHex = hardwareIdToHex(fields.hardwareId);
  if (!hwHex) throw new Error("كود الجهاز غير صالح. يجب أن يكون بصيغة SAYD-XXXX-XXXX-XXXX.");
  if (normalizeHardwareId(fields.hardwareId) === FALLBACK_HARDWARE_ID) {
    throw new Error("كود الجهاز ده كود احتياطي مشترك بين أجهزة كتير، ومينفعش يتطلعله ترخيص.");
  }
  let expiryDays = LIFETIME_DAYS;
  if (fields.expiry && fields.expiry !== "lifetime" && fields.expiry !== "99991231") {
    const d = dateToDays(fields.expiry);
    if (d === null) throw new Error("تاريخ الانتهاء غير صالح. استخدم YYYYMMDD أو lifetime.");
    expiryDays = d;
  }
  const list = Array.isArray(fields.features) ? fields.features : ["base"];
  let mask: number = FEATURES.base;
  for (const f of list) {
    const bit = (FEATURES as Record<string, number>)[f];
    if (!bit) throw new Error(`باقة غير معروفة: ${f}`);
    mask |= bit;
  }
  const tenant = String(fields.tenantId || "").trim().toUpperCase();
  const branch = String(fields.branchCode || "").trim().toUpperCase();
  if (tenant.length > 24 || !CODE_RE.test(tenant)) throw new Error("معرف الصيدلية (Tenant) يقبل حتى 24 حرفاً من A-Z و 0-9 و - و _ فقط.");
  if (branch.length > 12 || !CODE_RE.test(branch)) throw new Error("كود الفرع يقبل حتى 12 حرفاً من A-Z و 0-9 و - و _ فقط.");
  if (mask & FEATURES.cloud && (!tenant || !branch)) throw new Error("باقة المزامنة السحابية تحتاج معرف الصيدلية وكود الفرع.");
  const ends = fields.ends ?? null;
  if (ends && expiryDays !== LIFETIME_DAYS) throw new Error("الترخيص اللي فيه باقات شهرية لازم أساسه يكون من غير تاريخ انتهاء.");
  const endDays = END_KEYS.map((k) => {
    if (!ends?.[k]) return 0;
    const d = dateToDays(ends[k]);
    if (!d) throw new Error("تاريخ انتهاء الباقة غير صالح. استخدم YYYYMMDD.");
    return d;
  });
  if (ends) {
    for (const k of ["cloud", "ai"] as const) {
      if (Boolean(mask & FEATURES[k]) !== Boolean(endDays[END_KEYS.indexOf(k)])) throw new Error("كل باقة شهرية لازم يكون لها تاريخ انتهاء.");
    }
  }
  if (!Number.isFinite(nowMs)) throw new Error("وقت الإصدار غير صالح.");
  const issuedDays = Math.max(0, Math.floor((nowMs - EPOCH_UTC_MS) / DAY_MS));
  const aiLimit = Math.max(0, Math.min(65535, Math.floor(Number(fields.aiMonthlyLimit) || 0)));

  const head = new Uint8Array(14);
  head[0] = ends ? 2 : 1;
  head.set(fromHex(hwHex), 1);
  writeU16(head, expiryDays, 7);
  head[9] = mask;
  writeU16(head, Math.min(issuedDays, 0xfffe), 10);
  writeU16(head, aiLimit, 12);
  const tail = new Uint8Array(ends ? 6 : 0);
  if (ends) endDays.forEach((d, i) => writeU16(tail, d, i * 2));
  return concat(head, Uint8Array.of(tenant.length), utf8(tenant), Uint8Array.of(branch.length), utf8(branch), tail);
}

export interface DecodedLicense {
  hardwareId: string;
  isLifetime: boolean;
  expiryDate: string | null;
  issuedDate: string;
  features: Feature[];
  aiMonthlyLimit: number;
  tenantId: string | null;
  branchCode: string | null;
  ends: LicenseEnds | null;
}

export function decodeLicensePayload(p: Uint8Array): DecodedLicense | null {
  if (!(p instanceof Uint8Array) || p.length < 16 || (p[0] !== 1 && p[0] !== 2)) return null;
  const tail = p[0] === 2 ? 6 : 0;
  const expiryDays = readU16(p, 7);
  const mask = p[9];
  let o = 14;
  const tLen = p[o++];
  if (tLen > 24 || o + tLen + 1 > p.length) return null;
  const tenant = new TextDecoder().decode(p.subarray(o, o + tLen));
  o += tLen;
  const bLen = p[o++];
  if (bLen > 12 || o + bLen + tail !== p.length) return null;
  const branch = new TextDecoder().decode(p.subarray(o, o + bLen));
  if (!CODE_RE.test(tenant) || !CODE_RE.test(branch)) return null;
  if (tail && expiryDays !== LIFETIME_DAYS) return null;
  o += bLen;
  const end = (i: number) => {
    const d = readU16(p, o + i);
    return d ? daysToDate(d).replace(/-/g, "") : null;
  };
  return {
    hardwareId: hexToHardwareId(toHex(p.subarray(1, 7))),
    isLifetime: expiryDays === LIFETIME_DAYS,
    expiryDate: expiryDays === LIFETIME_DAYS ? null : daysToDate(expiryDays),
    issuedDate: daysToDate(readU16(p, 10)),
    features: FEATURE_NAMES.filter((n) => (mask & FEATURES[n]) !== 0),
    aiMonthlyLimit: readU16(p, 12),
    tenantId: tenant || null,
    branchCode: branch || null,
    ends: tail ? { updates: end(0), cloud: end(2), ai: end(4) } : null,
  };
}

// ------------------------------------------------------------------------------------------------ support pass
export interface SupportPassFields {
  hardwareId: string;
  scopes: string[];
  note?: string;
  issuedAtMs: number;
  durationMinutes?: number;
  passIdHex?: string;
}

/** Mirror of support-pass-codec.cjs encodeSupportPassPayload. */
export function encodeSupportPassPayload(fields: SupportPassFields): Uint8Array {
  const hwHex = hardwareIdToHex(fields.hardwareId);
  if (!hwHex) throw new Error("كود الجهاز غير صالح. يجب أن يكون بصيغة SAYD-XXXX-XXXX-XXXX.");
  if (normalizeHardwareId(fields.hardwareId) === FALLBACK_HARDWARE_ID) throw new Error("كود الجهاز ده كود احتياطي مشترك، ومينفعش يتطلعله تصريح دعم.");
  let mask = 0;
  for (const s of Array.isArray(fields.scopes) ? fields.scopes : []) {
    const bit = (SUPPORT_SCOPES as Record<string, number>)[String(s)];
    if (!bit) throw new Error(`صلاحية غير معروفة: ${s}`);
    mask |= bit;
  }
  if (mask === 0) throw new Error("لازم تختار صلاحية واحدة على الأقل.");
  if (!Number.isFinite(fields.issuedAtMs)) throw new Error("وقت الإصدار غير صالح.");
  const issuedMin = Math.floor((fields.issuedAtMs - EPOCH_UTC_MS) / MINUTE_MS);
  const duration = Number.isFinite(fields.durationMinutes) ? Math.floor(fields.durationMinutes as number) : SUPPORT_PASS_DURATION_MINUTES;
  if (issuedMin < 0) throw new Error("وقت الإصدار غير صالح.");
  if (duration <= 0) throw new Error("مدة التصريح لازم تكون أكبر من صفر.");
  const expiresMin = issuedMin + duration;
  if (expiresMin > 0xffffffff) throw new Error("وقت الانتهاء غير صالح.");
  const note = String(fields.note || "").trim().toUpperCase();
  if (note.length > 24 || !CODE_RE.test(note)) throw new Error("الملاحظة تقبل حتى 24 حرفاً من A-Z و 0-9 و - و _ فقط.");
  let passId: Uint8Array;
  if (fields.passIdHex !== undefined) {
    if (!/^[0-9a-fA-F]{16}$/.test(String(fields.passIdHex))) throw new Error("رقم التصريح غير صالح.");
    passId = fromHex(String(fields.passIdHex));
  } else passId = randomBytes(8);
  const head = new Uint8Array(28);
  head.set(utf8("SUPP"), 0);
  head[4] = 1;
  head.set(fromHex(hwHex), 5);
  writeU32(head, issuedMin, 11);
  writeU32(head, expiresMin, 15);
  head[19] = mask;
  head.set(passId, 20);
  return concat(head, Uint8Array.of(note.length), utf8(note));
}

// ------------------------------------------------------------------------------------------------ device ticket
export interface TicketFields {
  op: TicketOp;
  hardwareId: string;
  issuedAtMs: number;
  minutes?: number;
  ticketIdHex?: string;
}

/** Mirror of device-key-core.cjs encodeTicketPayload (28 bytes). */
export function encodeTicketPayload(f: TicketFields): Uint8Array {
  const op = (TICKET_OPS as Record<string, number>)[f.op];
  if (!op) throw new Error("عملية غير معروفة على الجهاز.");
  const hw = hardwareIdToHex(f.hardwareId);
  if (!hw) throw new Error("كود الجهاز غير صالح.");
  if (normalizeHardwareId(f.hardwareId) === FALLBACK_HARDWARE_ID) throw new Error("ده الكود الاحتياطي المشترك، مش جهاز واحد.");
  const minutes = Math.floor(f.minutes ?? TICKET_MAX_MINUTES);
  if (!(minutes > 0 && minutes <= TICKET_MAX_MINUTES)) throw new Error("مدة التذكرة من دقيقة لـ 24 ساعة.");
  if (!Number.isFinite(f.issuedAtMs)) throw new Error("وقت الإصدار غير صالح.");
  const issuedMin = Math.floor((f.issuedAtMs - EPOCH_UTC_MS) / MINUTE_MS);
  let id: Uint8Array;
  if (f.ticketIdHex !== undefined) {
    if (!/^[0-9a-fA-F]{16}$/.test(f.ticketIdHex)) throw new Error("رقم التذكرة غير صالح.");
    id = fromHex(f.ticketIdHex);
  } else id = randomBytes(8);
  const p = new Uint8Array(28);
  p.set(utf8("DEVT"), 0);
  p[4] = 1;
  p[5] = op;
  p.set(fromHex(hw), 6);
  writeU32(p, issuedMin, 12);
  writeU32(p, issuedMin + minutes, 16);
  p.set(id, 20);
  return p;
}

// ------------------------------------------------------------------------------------------------ sign / open
/** kid | payload | sig with a non-extractable ECDSA P-256 key (never the legacy kid-1 shape). */
export async function sealKidToken(payload: Uint8Array, key: CryptoKey, kid: number): Promise<Uint8Array> {
  if (!Number.isInteger(kid) || kid < MIN_NEW_KID || kid > MAX_KID) throw new Error("kid must be 2..63");
  const signed = concat(Uint8Array.of(kid), payload);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, signed as BufferSource));
  if (sig.length !== SIG_BYTES) throw new Error("توقيع بطول غير متوقع.");
  return concat(signed, sig);
}

export async function signLicense(fields: LicenseFields, key: CryptoKey, kid: number, nowMs: number): Promise<string> {
  return LICENSE_PREFIX + toBase64Url(await sealKidToken(encodeLicensePayload(fields, nowMs), key, kid));
}

export async function signSupportPass(fields: SupportPassFields, key: CryptoKey, kid: number): Promise<string> {
  return SUPPORT_PASS_PREFIX + toBase64Url(await sealKidToken(encodeSupportPassPayload(fields), key, kid));
}

export async function signTicket(fields: TicketFields, key: CryptoKey, kid: number): Promise<string> {
  return TICKET_PREFIX + toBase64Url(await sealKidToken(encodeTicketPayload(fields), key, kid));
}

const verifyKeyCache = new Map<string, Promise<CryptoKey>>();
export function importVerifyKey(spkiB64: string): Promise<CryptoKey> {
  let p = verifyKeyCache.get(spkiB64);
  if (!p) {
    const der = fromBase64(spkiB64);
    if (!der) return Promise.reject(new Error("مفتاح عام غير صالح."));
    p = crypto.subtle.importKey("spki", der as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    verifyKeyCache.set(spkiB64, p);
  }
  return p;
}

export type Opened = { ok: true; kid: number; payload: Uint8Array; legacy: boolean } | { ok: false; code: "FORMAT" | "KEY" | "SIGNATURE" };

/** Mirror of signing-core.cjs openKidToken (legacy shape only while the purpose still lists kid 1). */
export async function openKidToken(list: SigningKey[], raw: Uint8Array | null, isLegacyStart: (b: number) => boolean, minPayload: number): Promise<Opened> {
  if (!raw || raw.length < minPayload + SIG_BYTES) return { ok: false, code: "FORMAT" };
  const first = raw[0];
  const sig = raw.subarray(raw.length - SIG_BYTES);
  let kid: number;
  let payload: Uint8Array;
  let signed: Uint8Array;
  if (isLegacyStart(first)) {
    kid = LEGACY_KID;
    payload = raw.subarray(0, raw.length - SIG_BYTES);
    signed = payload;
  } else {
    if (first < MIN_NEW_KID || first > MAX_KID) return { ok: false, code: "FORMAT" };
    kid = first;
    payload = raw.subarray(1, raw.length - SIG_BYTES);
    signed = raw.subarray(0, raw.length - SIG_BYTES);
  }
  if (payload.length < minPayload) return { ok: false, code: "FORMAT" };
  const entry = (Array.isArray(list) ? list : []).find((k) => k.kid === kid);
  if (!entry) return { ok: false, code: "KEY" };
  try {
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, await importVerifyKey(entry.spki), sig as BufferSource, signed as BufferSource);
    return ok ? { ok: true, kid, payload, legacy: kid === LEGACY_KID } : { ok: false, code: "SIGNATURE" };
  } catch {
    return { ok: false, code: "SIGNATURE" };
  }
}

export type InspectResult =
  | { kind: "license"; valid: boolean; problem: string | null; kid: number | null; license: DecodedLicense | null }
  | { kind: "unknown"; valid: false; problem: string };

/** «افحص ترخيص»: who it is for, what it unlocks, and whether the CURRENT apps accept its key. */
export async function inspectLicense(text: string, keys: SigningKey[] = LIC): Promise<InspectResult> {
  const clean = normalizeTokenText(text);
  if (!clean.startsWith(LICENSE_PREFIX)) return { kind: "unknown", valid: false, problem: "ده مش ترخيص صيدليتي (لازم يبدأ بـ SAYD2.)." };
  const raw = fromBase64Url(clean.slice(LICENSE_PREFIX.length));
  if (!raw) return { kind: "license", valid: false, problem: "الترخيص بصيغة غير صحيحة.", kid: null, license: null };
  const legacyShape = raw[0] === 1;
  const opened = await openKidToken(keys, raw, (b) => b === 1, 16);
  const payload = opened.ok ? opened.payload : legacyShape ? raw.subarray(0, raw.length - SIG_BYTES) : raw.subarray(1, raw.length - SIG_BYTES);
  const license = decodeLicensePayload(payload);
  if (opened.ok) return { kind: "license", valid: Boolean(license), problem: license ? null : "محتوى الترخيص غير مفهوم.", kid: opened.kid, license };
  const problem =
    opened.code === "KEY"
      ? legacyShape
        ? "الترخيص ده متعمل بالمفتاح القديم (قبل v1.20) — لازم يتعمل من جديد."
        : "الترخيص ده متوقّع بمفتاح البرنامج مش عارفه."
      : opened.code === "FORMAT"
        ? "الترخيص بصيغة غير صحيحة."
        : "التوقيع غير صحيح — الترخيص اتعدّل أو اتنسخ غلط.";
  return { kind: "license", valid: false, problem, kid: legacyShape ? LEGACY_KID : raw[0] ?? null, license };
}
