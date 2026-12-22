// صيدليتي — الإصدار 1: صفحة التحميل الخاصة (download.saydaliti.site) — the rules shared by the Edge Function
// `download` (Deno), the page (copied to download_site/src/download-rules.ts) and the developer app (copied to
// admin_app/src/app/download-rules.ts) by scripts/sync_web_brand.cjs — edit THIS file only.
// Pure TypeScript: no Deno / DOM APIs.

export const DOWNLOAD_SITE = "https://download.saydaliti.site";
export const DOWNLOAD_ALLOWED_ORIGINS: readonly string[] = [DOWNLOAD_SITE];
export const DOWNLOAD_MAX_BODY_BYTES = 1024;
/** what a new link gets (Hady, Dec 22): a week, 6 downloads for both systems together */
export const DOWNLOAD_DAYS_DEFAULT = 7;
export const DOWNLOAD_MAX_DEFAULT = 6;
/** wrong codes a network may try in a day before it is stopped (mobile networks share addresses) */
export const DOWNLOAD_MAX_BAD_PER_DAY = 30;

export type Platform = "windows" | "android";
export const PLATFORMS: readonly Platform[] = ["windows", "android"];

// ---------------------------------------------------------------- the code
/** no look-alikes (no 0/O, 1/I/L): a customer can type it on the pharmacy's computer. 12 characters ≈ 59 bits */
export const DOWNLOAD_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** «XXXX-XXXX-XXXX» (rejection sampling: every character equally likely) */
export function makeDownloadCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const max = 256 - (256 % DOWNLOAD_ALPHABET.length);
  let out = "";
  while (out.length < 12) {
    for (const b of random(24)) {
      if (b < max && out.length < 12) out += DOWNLOAD_ALPHABET[b % DOWNLOAD_ALPHABET.length];
    }
  }
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

/** What was typed or pasted (the code, the link, or the whole WhatsApp message) → «XXXX-XXXX-XXXX», or null. */
export function normalizeDownloadCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 2000) return null;
  // invisible marks that come along when text is copied out of a right-to-left chat
  const text = input.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").toUpperCase();
  const raw = text.includes("#") ? text.slice(text.lastIndexOf("#") + 1) : text;
  const s = raw.replace(/[\s\-_.\u2010-\u2015]/g, "");
  if (/^[2-9A-HJKMNP-Z]{12}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
  // more than the code: the first thing in it written exactly like one, standing alone
  const m = text.match(/(?<![0-9A-Z-])[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}(?![0-9A-Z-])/);
  return m ? m[0] : null;
}

/** The code's SHA-256 (hex) as stored in saydaliti_download_links.code_hash. Web Crypto: Deno, browsers, Node 18+. */
export async function downloadCodeHash(code: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`saydaliti-download|${code}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** After «#»: the browser never sends that part to the server that serves the page (nor in a referrer). */
export function downloadLink(code: string): string {
  return `${DOWNLOAD_SITE}/#${code}`;
}

// ---------------------------------------------------------------- the link's state
export interface LinkRow {
  expires_at: string;
  revoked_at: string | null;
  max_downloads: number;
  windows_count: number;
  android_count: number;
}
export type LinkState = "active" | "expired" | "used_up" | "revoked";

export function linkLeft(row: Pick<LinkRow, "max_downloads" | "windows_count" | "android_count">): number {
  return Math.max(0, row.max_downloads - row.windows_count - row.android_count);
}
export function linkState(row: LinkRow, nowMs: number): LinkState {
  if (row.revoked_at) return "revoked";
  // a date that can't be read counts as ended (never as open for ever)
  if (!(Date.parse(row.expires_at) > nowMs)) return "expired";
  if (linkLeft(row) <= 0) return "used_up";
  return "active";
}

// ---------------------------------------------------------------- the request
export type DownloadRequest = { ok: true; action: "info"; code: string } | { ok: true; action: "get"; code: string; platform: Platform } | { ok: false; code: "BAD_REQUEST" | "BAD_CODE"; error: string };

/** { action: "info" | "get", code, platform? } */
export function validateDownloadRequest(body: unknown): DownloadRequest {
  const b = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!b || (b.action !== "info" && b.action !== "get")) return { ok: false, code: "BAD_REQUEST", error: DOWNLOAD_TEXT.badRequest };
  const code = normalizeDownloadCode(b.code);
  if (!code) return { ok: false, code: "BAD_CODE", error: DOWNLOAD_TEXT.invalid };
  if (b.action === "info") return { ok: true, action: "info", code };
  if (b.platform !== "windows" && b.platform !== "android") return { ok: false, code: "BAD_REQUEST", error: DOWNLOAD_TEXT.badRequest };
  return { ok: true, action: "get", code, platform: b.platform };
}

// ---------------------------------------------------------------- the files (a GitHub release of a PRIVATE repo)
export interface DownloadFile {
  id: number;
  name: string;
  size: number;
  sha256: string | null;
}
export interface DownloadFiles {
  /** what people read: «1», «1.1», «1.0.2» */
  version: string;
  windows: DownloadFile | null;
  android: DownloadFile | null;
}

/** v1.0.0 → «1», v1.1.0 → «1.1», v1.0.2 → «1.0.2» (same rule as src/lib/app-version.ts → releaseLabel) */
export function versionLabel(tag: unknown): string {
  const v = String(tag ?? "").trim().replace(/^v/i, "");
  return /^\d+\.\d+\.\d+$/.test(v) ? v.replace(/(\.0){1,2}$/, "") : "";
}

/** The release as GitHub describes it → our two files. The small update file (AppUpdate) is never offered. */
export function pickFiles(release: unknown): DownloadFiles {
  const r = release && typeof release === "object" ? (release as Record<string, unknown>) : {};
  const assets = Array.isArray(r.assets) ? r.assets : [];
  const find = (re: RegExp): DownloadFile | null => {
    for (const a of assets) {
      const o = a && typeof a === "object" ? (a as Record<string, unknown>) : null;
      if (!o || typeof o.name !== "string" || !re.test(o.name)) continue;
      if (typeof o.id !== "number" || !Number.isSafeInteger(o.id) || o.id <= 0) continue;
      if (o.state !== undefined && o.state !== "uploaded") continue; // still uploading
      if (typeof o.size !== "number" || !(o.size > 0)) continue;
      const d = typeof o.digest === "string" ? o.digest.toLowerCase().match(/^sha256:([0-9a-f]{64})$/) : null;
      return { id: o.id, name: o.name, size: o.size, sha256: d ? d[1] : null };
    }
    return null;
  };
  return {
    version: versionLabel(r.tag_name),
    windows: find(/^Saydaliti_(?:[0-9.]+_)?Setup(?:_v?[0-9.]+)?\.exe$/i),
    android: find(/^Saydaliti_Android(?:_v?[0-9.]+)?\.apk$/i),
  };
}

/** The short-lived address GitHub answers with: https, one of GitHub's own file hosts, nothing else. */
export function safeFileUrl(location: unknown): string | null {
  if (typeof location !== "string" || location.length > 4096) return null;
  let u: URL;
  try {
    u = new URL(location);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  return u.hostname.endsWith(".githubusercontent.com") ? u.href : null;
}

/** 120486541 → «115 ميجا», 8730807 → «8.3 ميجا» */
export function sizeText(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)} ميجا`;
}

// ---------------------------------------------------------------- words
export const DOWNLOAD_TEXT = {
  badRequest: "الطلب مش مقروء. حدّث الصفحة وجرّب تاني.",
  invalid: "الكود ده مش صحيح. راجعه من رسالة الواتساب، أو كلّمنا نبعتلك لينك جديد.",
  expired: "اللينك ده مدته خلصت. كلّمنا نبعتلك لينك جديد.",
  used_up: "اللينك ده خلّص عدد التحميلات بتاعه. كلّمنا نبعتلك لينك جديد.",
  revoked: "اللينك ده اتوقف. كلّمنا نبعتلك لينك جديد.",
  tooManyBad: "اتكتب كود غلط كتير من نفس الشبكة النهارده. جرّب بكرة أو كلّمنا.",
  noFile: "الملف مش جاهز دلوقتي. كلّمنا وهنبعتهولك.",
  fail: "حصلت مشكلة عندنا. جرّب تاني بعد شوية، أو كلّمنا.",
} as const;

/** the WhatsApp message with the link (the developer presses send in WhatsApp; nothing is sent from the app) */
export function downloadMessage(code: string, holder: string, expiresIso: string): string {
  const end = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", dateStyle: "long" }).format(new Date(expiresIso));
  return [
    `أهلاً، ده لينك تحميل برنامج صيدليتي لـ ${holder}:`,
    downloadLink(code),
    "",
    "افتحه من الجهاز اللي هتسطّب عليه البرنامج (كمبيوتر ويندوز أو تابلت أندرويد)، وخطوات التثبيت مكتوبة في الصفحة.",
    `لو هتفتحه على كمبيوتر تاني: اكتب download.saydaliti.site في المتصفح، وبعدين الكود ${code}`,
    `اللينك خاص بيك وشغّال لحد ${end}.`,
  ].join("\n");
}
