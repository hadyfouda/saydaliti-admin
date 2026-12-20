// صيدليتي — برنامج المطوّر: «اشتراكات الروشتة» (دليل الدواء، Dec 20) — pure parts, no Supabase import (tested
// under Node). The code is made HERE, on the developer's device, from crypto.getRandomValues; only its SHA-256 (same
// salt as supabase/functions/_shared/rx.ts → subCodeHash) and its last 4 characters go to the database. The code
// itself is shown once, to send to the pharmacy.

/** same alphabet as rx-read: no look-alikes (0/O, 1/I/L) */
export const RX_SUB_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const RX_SUB_PLANS = [1, 3, 6, 12] as const;
export const RX_SUB_DAILY_DEFAULT = 50;
export const DAWA_URL = "https://dawa.saydaliti.site";

/** «DAWA-XXXX-XXXX-XXXX» from 12 random characters (rejection sampling: every character equally likely) */
export function makeSubCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const max = 256 - (256 % RX_SUB_ALPHABET.length);
  let out = "";
  while (out.length < 12) {
    for (const b of random(24)) {
      if (b < max && out.length < 12) out += RX_SUB_ALPHABET[b % RX_SUB_ALPHABET.length];
    }
  }
  return `DAWA-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

/** must equal subCodeHash in supabase/functions/_shared/rx.ts (tested) */
export async function subCodeHash(code: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`saydaliti-dawa-rx-sub|${code}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** the same day N months later (31 Jan + 1 month → 28/29 Feb, never into March) */
export function addMonths(fromMs: number, months: number): Date {
  const d = new Date(fromMs);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export interface RxSubRow {
  id: string;
  code_hint: string;
  holder: string;
  phone: string | null;
  lead_id: string | null;
  starts_at: string;
  expires_at: string;
  daily_limit: number;
  revoked_at: string | null;
  note: string | null;
  created_at: string;
}

export type RxSubState = "active" | "not_started" | "expired" | "revoked";
export function subState(r: Pick<RxSubRow, "starts_at" | "expires_at" | "revoked_at">, nowMs = Date.now()): RxSubState {
  if (r.revoked_at) return "revoked";
  if (Date.parse(r.starts_at) > nowMs) return "not_started";
  if (Date.parse(r.expires_at) <= nowMs) return "expired";
  return "active";
}
export const RX_SUB_STATE_LABELS: Record<RxSubState, string> = { active: "شغّال", not_started: "لسه مبدأش", expired: "خلص", revoked: "متوقف" };

/** the WhatsApp message with the code (the developer presses send in WhatsApp; nothing is sent from here) */
export function subMessage(code: string, holder: string, expiresIso: string): string {
  const end = new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "medium" }).format(new Date(expiresIso));
  return `أهلاً، ده كود اشتراك قراءة الروشتة في دليل الدواء لـ ${holder}:\n${code}\n\nافتح ${DAWA_URL}، دوس «اقرأ روشتة» وصوّر الروشتة، واكتب الكود مرة واحدة في خانة «كود الاشتراك».\nالاشتراك شغّال لحد ${end}.`;
}
