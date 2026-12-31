// صيدليتي — برنامج المطوّر: a program bought once + monthly packages (license version 2). Pure rules, no DOM.
//  - the program has no end; «المتابعة» (prices, new versions, support), «السحابة» and AI each have their own last day
//  - the row in the cloud keeps plan = lifetime; the ends are read from the license text itself, so nothing is stored
//    twice and the table does not change
import { fromBase64Url } from "./bytes";
import { decodeLicensePayload, LICENSE_PREFIX, SIG_BYTES, type LicenseEnds } from "./codec";
import { cairoYmd, expiryForPlan, licenseStatus, PLAN_LABELS, type LicenseStatus, type Plan } from "./plans";

export const PURCHASE = "purchase";
export const PURCHASE_LABEL = "شراء البرنامج (من غير انتهاء)";
/** The first version of the program that understands this license. Older ones refuse it and keep their own. */
export const PURCHASE_MIN_VERSION = "1.0.2";
/** «أول سنة متابعة مع الشراء». */
export const FIRST_FOLLOW_UP = "annual";

export type EndKey = keyof LicenseEnds;
export const END_KEYS: EndKey[] = ["updates", "cloud", "ai"];
export const END_LABELS: Record<EndKey, string> = { updates: "المتابعة", cloud: "السحابة", ai: "الذكاء الاصطناعي" };
/** What can be added to a package in the form ("" = nothing). */
export const ADD_PLANS = ["", "monthly", "quarterly", "semiannual", "annual"] as const;
export const ADD_LABELS: Record<string, string> = { "": "من غير زيادة", monthly: "+ شهر", quarterly: "+ 3 شهور", semiannual: "+ 6 شهور", annual: "+ سنة" };

export interface LicenseLike {
  plan: string;
  expiry: string;
  features: string[];
  license_text?: string | null;
}

/** The ends inside a license text ("YYYYMMDD" or null each); null = not a bought-once license. */
export function licenseEnds(text: string | null | undefined): LicenseEnds | null {
  const t = String(text || "");
  const raw = t.startsWith(LICENSE_PREFIX) ? fromBase64Url(t.slice(LICENSE_PREFIX.length)) : null;
  if (!raw || raw.length < 17 + SIG_BYTES || raw[0] === 1) return null;
  return decodeLicensePayload(raw.subarray(1, raw.length - SIG_BYTES))?.ends ?? null;
}

export function planName(l: LicenseLike): string {
  return licenseEnds(l.license_text) ? "البرنامج مشترى" : PLAN_LABELS[l.plan as Plan] || l.plan;
}

/** Every package that was ever bought, with its last day and state. */
export function packageStates(l: LicenseLike, nowMs: number, soonDays = 7): { key: EndKey; end: string; status: LicenseStatus; daysLeft: number }[] {
  const ends = licenseEnds(l.license_text);
  if (!ends) return [];
  return END_KEYS.filter((k) => ends[k]).map((key) => {
    const st = licenseStatus(ends[key]!, nowMs, { soonDays });
    return { key, end: ends[key]!, status: st.status, daysLeft: st.daysLeft ?? 0 };
  });
}

/**
 * The new ends: what is added starts after the package's own last day while it is still running, otherwise today.
 * `current` = the device's license now. A running paid subscription with cloud / AI keeps the days it paid for;
 * a trial gives nothing, and follow-up never existed outside a purchase.
 */
export function purchaseEnds(input: { add: Record<EndKey, string>; current: LicenseLike | null; features: string[]; nowMs: number }): LicenseEnds {
  const { add, current, features, nowMs } = input;
  const before = current ? licenseEnds(current.license_text) : null;
  const today = cairoYmd(nowMs);
  const out: LicenseEnds = { updates: null, cloud: null, ai: null };
  for (const k of END_KEYS) {
    if (k !== "updates" && !features.includes(k)) continue;
    const paid = !before && k !== "updates" && current && current.plan !== "trial" && current.features.includes(k) && /^\d{8}$/.test(current.expiry) && current.expiry >= today ? current.expiry : null;
    const from = before ? before[k] : paid;
    out[k] = add[k] ? expiryForPlan(add[k], null, from, nowMs) : from;
  }
  return out;
}

/** Why this purchase can't be issued (Arabic), or []. */
export function purchaseProblems(ends: LicenseEnds, features: string[], branchCode: string): string[] {
  const errors: string[] = [];
  if (features.includes("cloud") && !ends.cloud) errors.push("اختار مدة السحابة.");
  if (features.includes("ai") && !ends.ai) errors.push("اختار مدة الذكاء الاصطناعي.");
  // when its cloud ends, an owner's device would turn into an empty cashier program instead of stopping
  if (branchCode.trim().toUpperCase() === "OWNER") errors.push("جهاز صاحب الصيدلية (OWNER) للمتابعة بس: اعمله ترخيص بمدة، مش شراء.");
  return errors;
}
