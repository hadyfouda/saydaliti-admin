// صيدليتي — برنامج المطوّر: which license counts for a device, and what the next one would be (pure rules, no DOM).
//  - a cancelled license stays in the history but never counts: the one before it (if any) is the current one again
//  - a new license either starts today or is added after the last day of the one still running; a trial, or a
//    correction, on a device with a running license is never decided silently
import { cairoYmd, expiryForPlan } from "./plans";

export interface LicenseStateRow {
  hardware_id: string;
  issued_at: string;
  cancelled_at?: string | null;
}

const newestFirst = <T extends LicenseStateRow>(a: T, b: T): number => Date.parse(b.issued_at) - Date.parse(a.issued_at);

/** The newest license per device that was not cancelled (history excluded). */
export function currentLicenses<T extends LicenseStateRow>(rows: T[]): T[] {
  const byHw = new Map<string, T>();
  for (const r of [...rows].sort(newestFirst)) if (!r.cancelled_at && !byHw.has(r.hardware_id)) byHw.set(r.hardware_id, r);
  return [...byHw.values()];
}

/** Every license of every device, newest first. */
export function licenseHistory<T extends LicenseStateRow>(rows: T[]): Map<string, T[]> {
  const byHw = new Map<string, T[]>();
  for (const r of [...rows].sort(newestFirst)) byHw.set(r.hardware_id, [...(byHw.get(r.hardware_id) ?? []), r]);
  return byHw;
}

export type StartMode = "today" | "extend";

export interface IssuePreview {
  /** The end of the license still running on the device (null = none). */
  running: string | null;
  /** The new end when it starts today. */
  today: string;
  /** The new end when it is added after the running one (null = no difference). */
  extend: string | null;
  /** What is picked before the developer chooses (null = he must choose). */
  start: StartMode | null;
}

/** `currentExpiry` = the end of the device's current license when it is trusted (without the one being corrected). */
export function previewIssue(input: { plan: string; customDays: unknown; currentExpiry: string | null; correcting: boolean; nowMs: number }): IssuePreview {
  const { plan, customDays, currentExpiry, correcting, nowMs } = input;
  const running = currentExpiry && (currentExpiry === "lifetime" || currentExpiry >= cairoYmd(nowMs)) ? currentExpiry : null;
  const today = expiryForPlan(plan, customDays, null, nowMs);
  const added = expiryForPlan(plan, customDays, running, nowMs);
  const extend = added === today ? null : added;
  return { running, today, extend, start: extend === null ? "today" : plan === "trial" || correcting ? null : "extend" };
}

/** The new license ends before the one running now. */
export function endsBefore(expiry: string, running: string | null): boolean {
  if (!running || expiry === "lifetime") return false;
  return running === "lifetime" || expiry < running;
}

/** «الصيدلية / الفرع» written inside a cloud license, or "" when it has none. */
export function placeText(l: { tenant_id?: string | null; branch_code?: string | null }): string {
  return l.tenant_id ? `الصيدلية: ${l.tenant_id}، الفرع: ${l.branch_code || "—"}` : "";
}

/** A pharmacy's cloud id: what its customer page says, otherwise the one in its newest license. */
export function customerTenant(c: { id: string; tenant_id?: string | null }, licenses: { customer_id: string | null; tenant_id: string | null; issued_at: string; cancelled_at?: string | null }[]): string {
  if (c.tenant_id) return c.tenant_id;
  const mine = licenses.filter((l) => l.customer_id === c.id && l.tenant_id && !l.cancelled_at).sort((a, b) => b.issued_at.localeCompare(a.issued_at));
  return mine[0]?.tenant_id || "";
}
