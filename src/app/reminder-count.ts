// صيدليتي — برنامج المطوّر: loads what the renewal reminders need, and keeps their number for the «الرئيسية» tab
// and the app icon (whatever screen is open).
import { renewalReminders, type ReminderLog, type Reminders } from "../core/reminders";
import { currentLicenses } from "../core/license-state";
import { cloudDevices } from "../core/usage-state";
import { isTrustedKid } from "../views/licenses";
import { adminDevices, listCustomers, listLicenses, listReminders, type CustomerRow, type DeviceInfo } from "./cloud";
import { listOutbox } from "./store";

const REFRESH_MS = 10 * 60 * 1000;

let count = 0;
let loadedAtMs = 0;
let busy = false;
let generation = 0;
let listener: () => void = () => undefined;

export const reminderCount = (): number => count;

export function onReminderCount(fn: () => void): void {
  listener = fn;
}

function setIconBadge(n: number): void {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    const done = n > 0 ? nav.setAppBadge?.(n) : nav.clearAppBadge?.();
    done?.catch(() => undefined); // not allowed on this phone
  } catch {
    // not supported on this browser
  }
}

/** Signed out: the number belongs to the account, so it goes from the tab and the icon. */
export function resetReminderCount(): void {
  generation++;
  count = 0;
  loadedAtMs = 0;
  setIconBadge(0);
  listener();
}

export interface ReminderData {
  customers: CustomerRow[];
  devices: DeviceInfo[];
  reminders: Reminders;
  nowMs: number;
}

/** Reminders written on this phone and not in the cloud yet: they count too. */
async function waitingReminders(): Promise<ReminderLog[]> {
  try {
    return (await listOutbox()).filter((i) => i.kind === "audit" && i.row.action === "renewal_reminder").map((i) => ({ at: i.at, detail: i.row.detail }));
  } catch {
    return [];
  }
}

export async function loadReminders(): Promise<ReminderData> {
  const mine = generation;
  const [customers, licenses, devices, logs, waiting] = await Promise.all([
    listCustomers(),
    listLicenses(),
    adminDevices(),
    listReminders().catch(() => []), // without the log the list still works, only «فكّرته» is missing
    waitingReminders(),
  ]);
  const nowMs = Date.now();
  const reminders = renewalReminders({
    licenses: currentLicenses(licenses),
    customers,
    revokedHardwareIds: devices.filter((d) => d.revoked_at).map((d) => d.hardware_id),
    logs: [...logs, ...waiting],
    isTrusted: isTrustedKid,
    nowMs,
  });
  if (mine === generation) {
    count = reminders.due.length;
    loadedAtMs = nowMs;
    setIconBadge(count);
    listener();
  }
  return { customers, devices: cloudDevices(devices, licenses), reminders, nowMs };
}

/** At most once every 10 minutes, and never an error on the screen. True = new data was loaded. */
export async function refreshReminderCount(): Promise<boolean> {
  if (busy || Math.abs(Date.now() - loadedAtMs) < REFRESH_MS) return false;
  busy = true;
  try {
    await loadReminders();
    return true;
  } catch {
    return false; // no connection: the last number stays
  } finally {
    busy = false;
  }
}
