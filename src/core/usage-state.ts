// صيدليتي — برنامج المطوّر: «مين شغال؟» (Dec 30) — every licensed device and its last daily signal (pure rules, no DOM).
//  - no signal is never read as «not used»: the device may have no internet, or a version older than the signal
//  - the developer's own / trial devices are kept apart and never counted as a pharmacy
import { currentLicenses, licenseHistory, type LicenseStateRow } from "./license-state";
import { cairoYmd } from "./plans";

export interface UsageRow {
  hardware_id: string;
  signal_at: string | null;
  app_version: string | null;
  invoices_7d: number | null;
  own_device: boolean;
}

export interface UsageLicense extends LicenseStateRow {
  customer_id: string | null;
  device_type: string;
  plan: string;
  features: string[];
  branch_code: string | null;
  expiry: string;
}

export interface UsageDevice {
  hardware_id: string;
  branch_code: string | null;
  last_seen_at: string | null;
  revoked_at: string | null;
}

export type UsageState = "selling" | "idle" | "watching" | "silent" | "none" | "ended" | "stopped";
/** A signal older than this = «ساكت». Long enough for a weekend or a short holiday. */
export const SILENT_AFTER_MS = 3 * 86_400_000;

export interface UsageLine<L extends UsageLicense = UsageLicense> {
  hardwareId: string;
  state: UsageState;
  /** The current license, or the newest cancelled one, or null (never recorded here). */
  license: L | null;
  licenseCancelled: boolean;
  usage: UsageRow | null;
  /** Seen by the cloud (sync / AI) lately although it sent no fresh signal: it is running. */
  seenByCloudAt: string | null;
  /** The number is the whole branch's: its devices share their invoices through the cloud. */
  branchNumber: boolean;
  own: boolean;
}

const ORDER: UsageState[] = ["silent", "idle", "none", "selling", "watching", "ended", "stopped"];

export function usageLines<L extends UsageLicense>(input: { licenses: L[]; devices: UsageDevice[]; usage: UsageRow[]; nowMs: number }): UsageLine<L>[] {
  const { licenses, devices, usage, nowMs } = input;
  const current = new Map(currentLicenses(licenses).map((l) => [l.hardware_id, l]));
  const history = licenseHistory(licenses);
  const byUsage = new Map(usage.map((u) => [u.hardware_id, u]));
  const byDevice = new Map(devices.map((d) => [d.hardware_id, d]));
  const today = cairoYmd(nowMs);
  const fresh = (iso: string | null | undefined) => Boolean(iso) && nowMs - Date.parse(iso as string) < SILENT_AFTER_MS;

  const lines = [...new Set([...history.keys(), ...byUsage.keys(), ...byDevice.keys()])].map((id): UsageLine<L> => {
    const cur = current.get(id) ?? null;
    const license = cur ?? history.get(id)?.[0] ?? null;
    const u = byUsage.get(id) ?? null;
    const d = byDevice.get(id) ?? null;
    const signal = u?.signal_at ?? null;
    let state: UsageState;
    if (d?.revoked_at) state = "stopped";
    else if (cur && cur.expiry !== "lifetime" && cur.expiry < today) state = "ended";
    else if (!signal) state = "none";
    else if (!fresh(signal)) state = "silent";
    else if ((license?.branch_code ?? d?.branch_code) === "OWNER") state = "watching";
    else state = (u?.invoices_7d ?? 0) > 0 ? "selling" : "idle";
    return {
      hardwareId: id,
      state,
      license,
      licenseCancelled: !cur && license !== null,
      usage: u,
      seenByCloudAt: !fresh(signal) && fresh(d?.last_seen_at) ? (d?.last_seen_at ?? null) : null,
      branchNumber: Boolean(license?.features.includes("cloud")),
      own: Boolean(u?.own_device),
    };
  });
  // a cancelled license that never gave a sign of life is history, not a copy to follow
  return lines
    .filter((l) => !l.licenseCancelled || l.usage?.signal_at || l.seenByCloudAt || l.own)
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || Date.parse(b.usage?.signal_at ?? "1970-01-01") - Date.parse(a.usage?.signal_at ?? "1970-01-01") || a.hardwareId.localeCompare(b.hardwareId));
}

/** Pharmacies' devices only (own ones out). */
export function usageCounts(lines: UsageLine[]): { selling: number; idle: number; silent: number; none: number } {
  const n = (s: UsageState) => lines.filter((l) => !l.own && l.state === s).length;
  return { selling: n("selling"), idle: n("idle"), silent: n("silent"), none: n("none") };
}

/**
 * The devices that use the cloud (sync / AI / owner). A base copy registers its key too since the daily signal, and
 * must not fill the cloud list. A device with no license recorded here stays in it, as before.
 */
export function cloudDevices<D extends { hardware_id: string; tenant_id: string | null }>(devices: D[], licenses: UsageLicense[]): D[] {
  const history = licenseHistory(licenses);
  const current = new Map(currentLicenses(licenses).map((l) => [l.hardware_id, l]));
  return devices.filter((d) => {
    const l = current.get(d.hardware_id) ?? history.get(d.hardware_id)?.[0];
    return !l || Boolean(d.tenant_id) || l.features.includes("cloud") || l.features.includes("ai");
  });
}
