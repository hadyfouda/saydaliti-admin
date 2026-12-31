// صيدليتي — برنامج المطوّر: who needs a renewal reminder today (pure rules, no DOM / no cloud).
//  - one entry per PHARMACY (customer) with all its devices; a license without a customer stands alone
//  - 30 days before the end; 7 days for a trial or any short license (else it would show from its first day)
//  - ended more than 30 days ago → the «old» list, not counted; a stopped (revoked) device is left out
//  - «فكّرته» counts only for the expiry it was sent about: after a renewal the next end starts clean
import { cairoYmd, licenseStatus, type LicenseStatus } from "./plans";
import { dateToDays } from "./codec";
import { END_LABELS, packageStates, type EndKey } from "./purchase";

export const SOON_DAYS = 30;
export const SHORT_SOON_DAYS = 7;
/** A license this short (whole length, in days) gets the short notice. */
export const SHORT_LICENSE_DAYS = 45;
/** Ended more than this many days ago → «old». */
export const OLD_AFTER_DAYS = 30;
/** Devices written in one reminder line of the log (its detail is limited to 4 KB). */
export const MAX_LOGGED_DEVICES = 40;

export interface ReminderLicense {
  customer_id: string | null;
  hardware_id: string;
  device_type: string;
  plan: string;
  expiry: string;
  issued_at: string;
  kid: number;
  features?: string[];
  license_text?: string | null;
}

export interface ReminderCustomer {
  id: string;
  name: string;
  pharmacist_name: string | null;
  phone: string | null;
}

/** One line of the log (action = renewal_reminder). */
export interface ReminderLog {
  at: string;
  detail: unknown;
}

export interface ReminderLine {
  hardwareId: string;
  deviceType: string;
  plan: string;
  expiry: string;
  status: LicenseStatus;
  daysLeft: number | null;
  remindedAtMs: number | null;
  /** Bought once: the monthly package this line is about (the program itself has no end). */
  part?: EndKey;
}

export interface ReminderGroup {
  key: string;
  customer: ReminderCustomer | null;
  lines: ReminderLine[];
  /** The last reminder about any of these devices (null = never), and how many devices it did not cover. */
  remindedAtMs: number | null;
  notReminded: number;
}

export interface Reminders {
  due: ReminderGroup[];
  old: ReminderGroup[];
}

const list = <T>(v: T[] | null | undefined): T[] => (Array.isArray(v) ? v.filter(Boolean) : []);

/** How many days before the end the reminder starts for this license. */
export function soonDaysFor(l: { plan: string; expiry: string; issued_at: string }): number {
  if (l.plan === "trial" || l.plan === "monthly") return SHORT_SOON_DAYS;
  if (l.plan !== "custom") return SOON_DAYS;
  const issuedMs = Date.parse(l.issued_at);
  const end = dateToDays(l.expiry);
  if (!Number.isFinite(issuedMs) || end === null) return SOON_DAYS;
  const start = dateToDays(cairoYmd(issuedMs));
  return start !== null && end - start <= SHORT_LICENSE_DAYS ? SHORT_SOON_DAYS : SOON_DAYS;
}

/** When a logged reminder really happened: a line made offline is sent later, its own time is in the detail. */
function logTimeMs(log: ReminderLog, detail: Record<string, unknown>): number {
  const saved = Date.parse(String(log.at));
  const offline = Date.parse(String(detail.offline_at ?? ""));
  if (!Number.isFinite(offline)) return saved;
  return Number.isFinite(saved) ? Math.min(saved, offline) : offline;
}

const lineKey = (hardwareId: string, expiry: string): string => `${hardwareId}|${expiry}`;

/** «device|expiry» → the last time it was in a reminder. */
export function lastReminders(logs: ReminderLog[] | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const log of list(logs)) {
    if (!log.detail || typeof log.detail !== "object") continue;
    const detail = log.detail as Record<string, unknown>;
    const at = logTimeMs(log, detail);
    if (!Number.isFinite(at)) continue;
    for (const d of Array.isArray(detail.devices) ? detail.devices : []) {
      if (!Array.isArray(d) || typeof d[0] !== "string" || typeof d[1] !== "string") continue;
      const key = lineKey(d[0], d[1]);
      if (at > (out.get(key) ?? -Infinity)) out.set(key, at);
    }
  }
  return out;
}

/** The detail of the log line for one reminder. */
export function reminderDetail(g: ReminderGroup): { customer_id: string | null; devices: [string, string][] } {
  return { customer_id: g.customer?.id ?? null, devices: g.lines.slice(0, MAX_LOGGED_DEVICES).map((l) => [l.hardwareId, l.expiry]) };
}

/** Ended first, then the nearest end; a license that must be re-issued comes before both. */
const urgency = (l: ReminderLine): number => (l.daysLeft === null ? -Infinity : l.daysLeft);

function finishGroups(byKey: Map<string, ReminderGroup>): ReminderGroup[] {
  const groups = [...byKey.values()];
  for (const g of groups) {
    g.lines.sort((a, b) => (urgency(a) === urgency(b) ? a.hardwareId.localeCompare(b.hardwareId) : urgency(a) - urgency(b)));
    const times = g.lines.map((l) => l.remindedAtMs).filter((x): x is number => x !== null);
    g.remindedAtMs = times.length ? Math.max(...times) : null;
    g.notReminded = g.lines.length - times.length;
  }
  const first = (g: ReminderGroup) => urgency(g.lines[0]);
  return groups.sort((a, b) => (first(a) === first(b) ? a.key.localeCompare(b.key) : first(a) - first(b)));
}

/** `licenses` = the current license of every device (core/license-state.ts → currentLicenses). */
export function renewalReminders(input: {
  licenses: ReminderLicense[];
  customers: ReminderCustomer[];
  revokedHardwareIds?: Iterable<string>;
  logs?: ReminderLog[];
  isTrusted: (kid: number) => boolean;
  nowMs: number;
}): Reminders {
  const byId = new Map(list(input.customers).map((c) => [c.id, c]));
  const revoked = new Set(input.revokedHardwareIds ?? []);
  const reminded = lastReminders(input.logs);
  const due = new Map<string, ReminderGroup>();
  const old = new Map<string, ReminderGroup>();
  for (const l of list(input.licenses)) {
    if (revoked.has(l.hardware_id)) continue;
    const trusted = input.isTrusted(l.kid);
    // bought once: one line per package near its end instead of one line for the license
    const parts = trusted ? packageStates({ ...l, features: l.features ?? [] }, input.nowMs, SHORT_SOON_DAYS) : [];
    for (const { expiry, part, soon } of parts.length ? parts.map((p) => ({ expiry: p.end, part: p.key, soon: SHORT_SOON_DAYS })) : [{ expiry: l.expiry, part: undefined, soon: soonDaysFor(l) }]) {
      const st = licenseStatus(expiry, input.nowMs, { trusted, soonDays: soon });
      if (st.status !== "expired" && st.status !== "expiring_soon" && st.status !== "needs_reissue") continue;
      // a license signed by an old key is «old» too when its own date ended long ago
      const real = licenseStatus(expiry, input.nowMs);
      const target = real.daysLeft !== null && real.daysLeft < -OLD_AFTER_DAYS ? old : due;
      const customer = byId.get(l.customer_id || "") ?? null;
      const key = customer ? `c:${customer.id}` : `d:${l.hardware_id}`;
      let g = target.get(key);
      if (!g) target.set(key, (g = { key, customer, lines: [], remindedAtMs: null, notReminded: 0 }));
      g.lines.push({
        hardwareId: l.hardware_id,
        deviceType: l.device_type,
        plan: l.plan,
        expiry,
        status: st.status,
        daysLeft: st.daysLeft,
        remindedAtMs: reminded.get(lineKey(l.hardware_id, expiry)) ?? null,
        ...(part ? { part } : {}),
      });
    }
  }
  return { due: finishGroups(due), old: finishGroups(old) };
}

// ------------------------------------------------------------------------------------------------ texts
/** «يوم واحد»، «يومين»، «5 أيام»، «12 يوم». */
export function daysText(n: number): string {
  const d = Math.max(0, Math.round(n));
  if (d === 1) return "يوم واحد";
  if (d === 2) return "يومين";
  return d >= 3 && d <= 10 ? `${d} أيام` : `${d} يوم`;
}

/** «22/1/2027»: with slashes a date keeps its order inside Arabic text (2027-01-22 is shown reversed there). */
export function dayText(ymd: string): string {
  return /^\d{8}$/.test(ymd) ? `${Number(ymd.slice(6, 8))}/${Number(ymd.slice(4, 6))}/${ymd.slice(0, 4)}` : "مدى الحياة";
}

export function deviceName(type: string): string {
  return type === "tablet" ? "التابلت" : type === "phone" ? "الموبايل" : "الكمبيوتر";
}

function devicesText(n: number): string {
  return n === 2 ? "جهازين" : n >= 3 && n <= 10 ? `${n} أجهزة` : `${n} جهاز`;
}

/** A package is feminine: «انتهت / هتنتهي». */
function partState(d: number, day: string): string {
  if (d < 0) return `انتهت يوم ${day}`;
  if (d === 0) return `آخر يوم النهارده (${day})`;
  return `هتنتهي يوم ${day} (باقي ${daysText(d)})`;
}

/** The state of one device, for the developer's own list. */
export function lineText(l: Pick<ReminderLine, "status" | "daysLeft" | "expiry" | "part">): string {
  if (l.part) return `${END_LABELS[l.part]}: ${partState(l.daysLeft ?? 0, dayText(l.expiry))}`;
  const day = dayText(l.expiry);
  if (l.status === "needs_reissue" || l.daysLeft === null) return "محتاج ترخيص جديد (تحديث أمان)";
  if (l.daysLeft < 0) return `انتهى يوم ${day} (من ${daysText(-l.daysLeft)})`;
  if (l.daysLeft === 0) return `آخر يوم النهارده (${day})`;
  return `هينتهي يوم ${day} (باقي ${daysText(l.daysLeft)})`;
}

/** «فكّرته النهارده / امبارح / من 5 أيام» on the Cairo calendar. */
export function remindedText(atMs: number, nowMs: number): string {
  const a = dateToDays(cairoYmd(atMs));
  const b = dateToDays(cairoYmd(nowMs));
  const days = a === null || b === null ? 0 : b - a;
  if (days <= 0) return "فكّرته النهارده";
  return days === 1 ? "فكّرته امبارح" : `فكّرته من ${daysText(days)}`;
}

/** What happens to a subscription (feminine = «التجربة»), as the pharmacist reads it. */
function endText(l: ReminderLine, trial: boolean): string {
  const day = dayText(l.expiry);
  const d = l.daysLeft ?? 0;
  if (d < 0) return `${trial ? "انتهت" : "انتهى"} يوم ${day}`;
  const verb = trial ? "هتنتهي" : "هينتهي";
  if (d === 0) return `${verb} النهارده (${day})`;
  if (d === 1) return `${verb} بكرة (${day})`;
  return `${verb} يوم ${day} (باقي ${daysText(d)})`;
}

/** The ready WhatsApp text: ONE message for the pharmacy, whatever the number of its devices. */
export function reminderMessage(g: ReminderGroup): string {
  const who = g.customer?.pharmacist_name?.trim();
  const hello = who ? `أهلاً ${who}،` : "أهلاً،";
  const name = g.customer?.name?.trim();
  const place = name ? ` في «${name}»` : "";
  const lines = g.lines;
  if (!lines.length) return hello;
  const reissue = (l: ReminderLine) => l.status === "needs_reissue" || l.daysLeft === null;
  const first = lines[0];

  if (lines.every(reissue)) {
    const count = lines.length > 1 ? ` لـ ${devicesText(lines.length)}` : "";
    return `${hello} محتاجين نبعتلك ترخيص صيدليتي جديد${count}${place} (تحديث أمان).`;
  }
  if (lines.every((l) => l.part)) {
    // one sentence per package and day, whatever the number of devices
    const seen = new Map<string, string>();
    for (const l of lines) seen.set(`${l.part}|${l.expiry}`, `${END_LABELS[l.part!]} ${partState(l.daysLeft ?? 0, dayText(l.expiry))}`);
    const each = [...seen.values()];
    const what = each.length === 1 ? ` ${each[0]}.` : `:\n${each.map((x) => `- ${x}`).join("\n")}\n`;
    return `${hello} باقات صيدليتي${place}${what}${each.length === 1 ? " " : ""}البرنامج وبياناتك شغالين زي ما هم. تحب نجدد؟`;
  }
  const trial = lines.every((l) => l.plan === "trial");
  const same = lines.every((l) => !reissue(l) && !l.part && l.expiry === first.expiry) && (trial || lines.every((l) => l.plan !== "trial"));
  if (same) {
    const count = lines.length > 1 ? ` (${devicesText(lines.length)})` : "";
    return trial
      ? `${hello} تجربة صيدليتي${place}${count} ${endText(first, true)}. تحب نكمّل باشتراك؟`
      : `${hello} اشتراك صيدليتي${place}${count} ${endText(first, false)}. تحب نجدده؟`;
  }
  const rows = lines.map((l) => {
    const what = l.part ? lineText(l) : reissue(l) ? "محتاج ترخيص جديد (تحديث أمان)" : l.plan === "trial" ? `التجربة ${endText(l, true)}` : `الاشتراك ${endText(l, false)}`;
    return `- ${deviceName(l.deviceType)} ${l.hardwareId}: ${what}`;
  });
  return `${hello} دي مواعيد أجهزة صيدليتي${place}:\n${rows.join("\n")}\nتحب نجددهم؟`;
}
