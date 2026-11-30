// صيدليتي — برنامج المطوّر: subscription rules (ported from developer_tools/tracker.cjs) + expiry status.
// Days are counted on the CAIRO calendar (the customers' day), not UTC.
import { CODE_RE, dateToDays, FALLBACK_HARDWARE_ID, HW_RE, normalizeHardwareId } from "./codec";

export const PLAN_DAYS = Object.freeze({ trial: 14, monthly: 30, quarterly: 90, semiannual: 180, annual: 365 } as const);
export const PLANS = ["trial", "monthly", "quarterly", "semiannual", "annual", "lifetime", "custom"] as const;
export type Plan = (typeof PLANS)[number];
export const ADDONS = ["ai", "cloud", "einvoice"] as const;
export const PLAN_LABELS: Record<Plan, string> = {
  trial: "تجربة (14 يوم)",
  monthly: "شهري",
  quarterly: "3 شهور",
  semiannual: "6 شهور",
  annual: "سنوي",
  lifetime: "مدى الحياة",
  custom: "مدة مخصّصة",
};
export const FEATURE_LABELS: Record<string, string> = {
  base: "أساسي",
  pro: "برو",
  ai: "ذكاء اصطناعي",
  cloud: "مزامنة سحابية",
  einvoice: "فاتورة إلكترونية",
};

const DAY_MS = 86_400_000;

/** "YYYYMMDD" of a moment on the Cairo calendar. */
export function cairoYmd(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}${get("month")}${get("day")}`;
}

function ymdToUtcMs(ymd: string): number {
  return Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)));
}

function utcMsToYmd(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Expiry ("YYYYMMDD" | "lifetime") for a plan. A renewal of a subscription that is still running starts from its
 * current expiry (`fromYmd`), never from today (the customer keeps the days he paid for).
 */
export function expiryForPlan(plan: string, customDays: unknown, fromYmd: string | null | undefined, nowMs: number): string {
  if (plan === "lifetime") return "lifetime";
  let days: number | undefined = (PLAN_DAYS as Record<string, number>)[plan];
  if (plan === "custom") {
    days = Number.parseInt(String(customDays ?? ""), 10);
    if (!Number.isFinite(days) || days < 1 || days > 3650) throw new Error("المدة المخصّصة من يوم لـ 3650 يوم.");
  }
  if (!days) throw new Error(`خطة غير معروفة: ${plan}`);
  const today = cairoYmd(nowMs);
  let start = today;
  if (fromYmd && /^\d{8}$/.test(fromYmd) && fromYmd > today && dateToDays(fromYmd) !== null) start = fromYmd;
  const out = utcMsToYmd(ymdToUtcMs(start) + days * DAY_MS);
  if (dateToDays(out) === null) throw new Error("تاريخ الانتهاء خارج المدى المسموح.");
  return out;
}

/** pro + add-ons, or base + add-ons (same rule as tracker.cjs normalizeFeatures). */
export function normalizeFeatures(input: unknown): string[] {
  const list = Array.isArray(input) ? input.map(String) : [];
  const addons = ADDONS.filter((a) => list.includes(a));
  if (list.includes("pro")) return ["pro", ...addons];
  return addons.length ? [...addons] : ["base"];
}

export interface LicenseForm {
  hardwareId: string;
  features: string[];
  tenantId: string;
  branchCode: string;
  aiMonthlyLimit: number;
}

/** Arabic messages for every field the signer would refuse (checked before asking for the passphrase). */
export function validateLicenseForm(f: LicenseForm): string[] {
  const errors: string[] = [];
  const hw = normalizeHardwareId(f.hardwareId);
  if (!HW_RE.test(hw)) errors.push("كود الجهاز لازم يكون بالشكل SAYD-XXXX-XXXX-XXXX.");
  else if (hw === FALLBACK_HARDWARE_ID) errors.push("ده الكود الاحتياطي المشترك (SAYD-A1B2-C3D4-E5F6) — مينفعش يتعمله ترخيص.");
  const tenant = String(f.tenantId || "").trim().toUpperCase();
  const branch = String(f.branchCode || "").trim().toUpperCase();
  if (tenant.length > 24 || !CODE_RE.test(tenant)) errors.push("معرف الصيدلية: لحد 24 حرف من A-Z و 0-9 و - و _.");
  if (branch.length > 12 || !CODE_RE.test(branch)) errors.push("كود الفرع: لحد 12 حرف من A-Z و 0-9 و - و _.");
  if (f.features.includes("cloud") && (!tenant || !branch)) errors.push("المزامنة السحابية محتاجة معرف الصيدلية وكود الفرع.");
  if (!Number.isInteger(f.aiMonthlyLimit) || f.aiMonthlyLimit < 0 || f.aiMonthlyLimit > 65535) errors.push("حد طلبات الذكاء الاصطناعي رقم صحيح من 0 لـ 65535.");
  return errors;
}

export type LicenseStatus = "active" | "expiring_soon" | "expired" | "lifetime" | "needs_reissue";

export const STATUS_LABELS: Record<LicenseStatus, string> = {
  active: "شغال",
  expiring_soon: "قرب ينتهي",
  expired: "منتهي",
  lifetime: "مدى الحياة",
  needs_reissue: "محتاج ترخيص جديد",
};

/** Days left on the Cairo calendar (0 = the last day) and the status shown in the lists. */
export function licenseStatus(expiry: string, nowMs: number, opts: { trusted?: boolean; soonDays?: number } = {}): { status: LicenseStatus; daysLeft: number | null } {
  if (opts.trusted === false) return { status: "needs_reissue", daysLeft: null };
  if (expiry === "lifetime") return { status: "lifetime", daysLeft: null };
  if (!/^\d{8}$/.test(expiry) || dateToDays(expiry) === null) return { status: "needs_reissue", daysLeft: null };
  const daysLeft = Math.round((ymdToUtcMs(expiry) - ymdToUtcMs(cairoYmd(nowMs))) / DAY_MS);
  if (daysLeft < 0) return { status: "expired", daysLeft };
  return { status: daysLeft <= (opts.soonDays ?? 15) ? "expiring_soon" : "active", daysLeft };
}

export function formatYmd(ymd: string): string {
  return ymd === "lifetime" ? "مدى الحياة" : /^\d{8}$/.test(ymd) ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : ymd;
}
