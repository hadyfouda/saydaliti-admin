// صيدليتي — برنامج المطوّر: everything that talks to Supabase. The publishable key only reaches what RLS allows:
// the tables / functions of supabase/migrations/20261129000000_admin_app.sql, for the listed admin account with MFA.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { FUNCTIONS_URL, SITE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "../config";
import { compareClock, type ClockCheck } from "../core/clock";
import type { ImportPlan } from "../core/importer";
import type { UsageRow } from "../core/usage-state";
import { addOutbox, listOutbox, removeOutbox } from "./store";
import { LEAD_STATUSES, type LeadStatus, type LeadRow } from "./leads-csv";
import type { RxSubRow } from "./rx-subs";
import type { LinkRow } from "./download-rules";
import { readContent, readOriginal, type SiteContent } from "./site-content";

let client: SupabaseClient | null = null;
export function sb(): SupabaseClient {
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: "saydaliti-admin-auth", detectSessionInUrl: false },
    });
  }
  return client;
}

/** Postgres / auth errors → one Arabic sentence (details never shown raw to avoid leaking internals). */
export function cloudError(e: unknown, fallback = "السحابة مردّتش. اتأكد من النت وحاول تاني."): Error {
  const msg = e && typeof e === "object" && "message" in e ? String((e as any).message) : "";
  const code = e && typeof e === "object" && "code" in e ? String((e as any).code) : "";
  if (code === "42501" || /not allowed|permission denied|row-level security/i.test(msg)) return new Error("مش مسموح — لازم تدخل بحساب المطوّر وتأكد الكود (MFA).");
  if (/Invalid login credentials/i.test(msg)) return new Error("الإيميل أو الباسورد غلط.");
  if (/Invalid TOTP|invalid.*code|mfa_verification_failed/i.test(msg)) return new Error("الكود غلط أو انتهى — جرّب الكود اللي ظاهر دلوقتي.");
  if (code === "23505") return new Error("السجل ده موجود قبل كده.");
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return new Error("مفيش اتصال بالسحابة.");
  return new Error(fallback);
}

/** Throws the Arabic error for a failed call; data may legitimately be null (delete / update without select). */
function must<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw cloudError(res.error);
  return res.data;
}

// ------------------------------------------------------------------------------------------------ leads (v1.31)
// Trial requests from the marketing site (saydaliti.site → Edge Function `lead`). Read + update only: no delete.
export { LEAD_STATUSES, LEAD_STATUS_LABELS, type LeadStatus, type LeadRow } from "./leads-csv";

export async function listLeads(): Promise<LeadRow[]> {
  return arr<LeadRow>(
    must(await sb().from("saydaliti_leads").select("id, created_at, pharmacy_name, contact_name, phone, governorate, branches, note, source, status, admin_note, contacted_at").order("created_at", { ascending: false }).limit(2000))
  );
}

export async function updateLead(id: string, patch: { status?: LeadStatus; admin_note?: string | null }): Promise<void> {
  const row: Record<string, unknown> = {};
  if (patch.status) {
    if (!(LEAD_STATUSES as readonly string[]).includes(patch.status)) throw new Error("حالة غير معروفة.");
    row.status = patch.status;
    if (patch.status !== "new") row.contacted_at = new Date().toISOString();
  }
  if (patch.admin_note !== undefined) row.admin_note = patch.admin_note?.trim().slice(0, 1000) || null;
  must(await sb().from("saydaliti_leads").update(row).eq("id", id));
}

// ------------------------------------------------------------------------------------------------ prescription-reading subscriptions (Dec 20)
// «دليل الدواء»: the code is made on this device (app/rx-subs.ts); only its hash + last 4 go up. No delete: «إيقاف».
export { type RxSubRow } from "./rx-subs";

export async function listRxSubs(): Promise<RxSubRow[]> {
  return arr<RxSubRow>(
    must(await sb().from("dawa_rx_subscriptions").select("id, code_hint, holder, phone, lead_id, starts_at, expires_at, daily_limit, revoked_at, note, created_at").order("created_at", { ascending: false }).limit(2000))
  );
}

export async function issueRxSub(row: { code_hash: string; code_hint: string; holder: string; phone: string | null; lead_id: string | null; expires_at: string; daily_limit: number; note: string | null }): Promise<void> {
  must(await sb().from("dawa_rx_subscriptions").insert(row));
}

export async function updateRxSub(id: string, patch: { expires_at?: string; daily_limit?: number; revoked_at?: string | null; note?: string | null }): Promise<void> {
  must(await sb().from("dawa_rx_subscriptions").update(patch).eq("id", id));
}

/** readings per subscription today (counts only, from rx-read's counter) */
export async function rxSubUsageToday(): Promise<Map<string, number>> {
  const rows = arr<{ sub_id: string; day: string; n: number }>(must(await sb().rpc("dawa_rx_sub_usage", { p_days: 0 })));
  const today = new Date().toISOString().slice(0, 10);
  return new Map(rows.filter((r) => r.day === today).map((r) => [r.sub_id, r.n]));
}

// ------------------------------------------------------------------------------------------------ private download links (Dec 22)
// download.saydaliti.site: the code is made on this device (app/download-rules.ts); only its hash + last 4 go up.
// The counters are written by the `download` function only. No delete: «إيقاف».
export interface DownloadLinkRow extends LinkRow {
  id: string;
  code_hint: string;
  holder: string;
  phone: string | null;
  lead_id: string | null;
  first_opened_at: string | null;
  last_download_at: string | null;
  note: string | null;
  created_at: string;
}

export async function listDownloadLinks(): Promise<DownloadLinkRow[]> {
  return arr<DownloadLinkRow>(
    must(
      await sb()
        .from("saydaliti_download_links")
        .select("id, code_hint, holder, phone, lead_id, expires_at, max_downloads, windows_count, android_count, first_opened_at, last_download_at, revoked_at, note, created_at")
        .order("created_at", { ascending: false })
        .limit(2000)
    )
  );
}

export async function issueDownloadLink(row: { code_hash: string; code_hint: string; holder: string; phone: string | null; lead_id: string | null; expires_at: string; max_downloads: number; note: string | null }): Promise<void> {
  must(await sb().from("saydaliti_download_links").insert(row));
}

export async function updateDownloadLink(id: string, patch: { expires_at?: string; max_downloads?: number; revoked_at?: string | null }): Promise<void> {
  must(await sb().from("saydaliti_download_links").update(patch).eq("id", id));
}

// ------------------------------------------------------------------------------------------------ الموقع (Dec 24)
// saydaliti.site: what is published = the newest row of saydaliti_site_versions (append-only). Videos: bucket «site».
export interface SiteVersion {
  id: number;
  published_at: string;
  note: string | null;
  content: SiteContent;
}
export const SITE_VERSIONS_KEPT = 10;

export async function listSiteVersions(): Promise<SiteVersion[]> {
  const rows = arr<SiteVersion>(must(await sb().from("saydaliti_site_versions").select("id, published_at, note, content").order("id", { ascending: false }).limit(SITE_VERSIONS_KEPT)));
  return rows.map((r) => ({ ...r, content: readContent(r.content) }));
}

export async function publishSite(content: SiteContent, note: string): Promise<void> {
  must(await sb().from("saydaliti_site_versions").insert({ content, note: note.slice(0, 200) }));
}

/** the original texts, from the page as it is live now */
export async function siteOriginal(): Promise<Record<string, string>> {
  try {
    const res = await fetch(`${SITE_URL}/`, { credentials: "omit", cache: "no-cache" });
    if (!res.ok) throw new Error(String(res.status));
    return readOriginal(new DOMParser().parseFromString(await res.text(), "text/html"));
  } catch {
    throw new Error("مقدرتش أقرا الموقع دلوقتي. اتأكد من النت وافتح القسم تاني.");
  }
}

/** One file → the bucket «site», with progress (fetch cannot report it). Never replaces a file. */
export async function uploadSiteFile(name: string, body: Blob, type: "video/mp4" | "image/jpeg", onProgress: (part: number) => void, signal?: AbortSignal): Promise<void> {
  const { data } = await sb().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("الدخول انتهى — ادخل تاني وارفع الفيديو.");
  await new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", `${SUPABASE_URL}/storage/v1/object/site/${name}`);
    x.setRequestHeader("apikey", SUPABASE_PUBLISHABLE_KEY);
    x.setRequestHeader("authorization", `Bearer ${token}`);
    x.setRequestHeader("content-type", type);
    x.setRequestHeader("cache-control", "max-age=31536000"); // a new upload has a new name
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) return resolve();
      const text = x.responseText || "";
      if (x.status === 413 || /exceeded the maximum|too large/i.test(text)) return reject(new Error("الفيديو أكبر من المسموح (30 ميجا)."));
      if (x.status === 401 || x.status === 403 || /row-level security|jwt/i.test(text)) return reject(new Error("مش مسموح — اخرج وادخل تاني بحساب المطوّر والكود."));
      reject(new Error("السحابة رفضت الملف. حاول تاني."));
    };
    x.onerror = () => reject(new Error("النت قطع أثناء الرفع. الفيديو ما اترفعش، حاول تاني."));
    x.onabort = () => reject(new Error("الرفع اتلغى."));
    signal?.addEventListener("abort", () => x.abort());
    x.send(body);
  });
}

export async function siteFilesExist(names: string[]): Promise<boolean> {
  if (!names.length) return true;
  const have = new Set(arr<{ name: string }>(must(await sb().storage.from("site").list("", { limit: 200 }))).map((x) => x.name));
  return names.every((n) => have.has(n));
}

/** removes uploaded files that no kept version and no draft uses. Best effort: a leftover file does no harm. */
export async function cleanSiteFiles(inUse: Set<string>): Promise<void> {
  const files = await sb().storage.from("site").list("", { limit: 200 });
  const hourAgo = Date.now() - 3_600_000; // never a file that is being put in place right now
  const old = arr<{ name: string; created_at: string }>(files.data).filter((x) => /^(tour|dawa)-/.test(x.name) && !inUse.has(x.name) && Date.parse(x.created_at) < hourAgo).map((x) => x.name);
  if (old.length) await sb().storage.from("site").remove(old);
}

// ------------------------------------------------------------------------------------------------ auth + MFA
// ------------------------------------------------------------------------------------------------ دليل الدواء: الأجهزة (Dec 21)
// Counts only (dawa_device_stats(), admin + MFA): devices that opened / installed the guide (dawa.saydaliti.site).
export interface DawaStats {
  today: string;
  since: string | null;
  total: number;
  installed: number;
  active_today: number;
  active_7: number;
  active_30: number;
  new_today: number;
  new_7: number;
  returning: number;
  platforms: { platform: "android" | "ios" | "desktop" | "other"; total: number; installed: number }[];
  daily: { day: string; new: number; installs: number }[];
}

export async function dawaDeviceStats(days = 14): Promise<DawaStats | null> {
  const v = must(await sb().rpc("dawa_device_stats", { p_days: days })) as DawaStats | null;
  return v && typeof v === "object" ? { ...v, platforms: arr(v.platforms), daily: arr(v.daily) } : null;
}

export type AuthState =
  | { stage: "signed_out" }
  | { stage: "mfa_enroll" }
  | { stage: "mfa_verify"; factorId: string }
  | { stage: "not_admin" }
  | { stage: "ready"; email: string };

export async function authState(): Promise<AuthState> {
  const { data } = await sb().auth.getSession();
  if (!data.session) return { stage: "signed_out" };
  const aal = must(await sb().auth.mfa.getAuthenticatorAssuranceLevel());
  if (!aal || aal.currentLevel !== "aal2") {
    const factors = must(await sb().auth.mfa.listFactors());
    const totp = (factors?.totp || []).find((f) => f.status === "verified");
    return totp ? { stage: "mfa_verify", factorId: totp.id } : { stage: "mfa_enroll" };
  }
  const isAdmin = must(await sb().rpc("saydaliti_is_admin"));
  if (isAdmin !== true) return { stage: "not_admin" };
  return { stage: "ready", email: data.session.user.email || "" };
}

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw cloudError(error);
}

export async function signOut(): Promise<void> {
  await sb().auth.signOut();
}

/** New TOTP factor: the QR (SVG data URI) + the secret to type by hand. Old unverified factors are removed first. */
export async function enrollTotp(): Promise<{ factorId: string; qr: string; secret: string }> {
  const factors = must(await sb().auth.mfa.listFactors());
  for (const f of factors?.all || []) if (f.status !== "verified") await sb().auth.mfa.unenroll({ factorId: f.id });
  const d = must(await sb().auth.mfa.enroll({ factorType: "totp", friendlyName: "Saydaliti admin" }));
  if (!d || d.type !== "totp") throw new Error("مقدرتش أجهّز كود الدخول.");
  return { factorId: d.id, qr: d.totp.qr_code, secret: d.totp.secret };
}

export async function verifyTotp(factorId: string, code: string): Promise<void> {
  const c = String(code || "").replace(/\D/g, "");
  if (c.length !== 6) throw new Error("الكود 6 أرقام.");
  must(await sb().auth.mfa.challengeAndVerify({ factorId, code: c }));
}

// ------------------------------------------------------------------------------------------------ clock
export async function checkServerClock(): Promise<ClockCheck> {
  const sent = Date.now();
  try {
    const res = await sb().rpc("saydaliti_server_time");
    const received = Date.now();
    if (res.error) return compareClock(null, sent, received);
    return compareClock(String(res.data), sent, received);
  } catch {
    return compareClock(null, sent, Date.now());
  }
}

// ------------------------------------------------------------------------------------------------ data
export interface CustomerRow {
  id: string;
  name: string;
  pharmacist_name: string | null;
  phone: string | null;
  city: string | null;
  tenant_id: string | null;
  notes: string | null;
  legacy_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface LicenseRow {
  id: string;
  customer_id: string | null;
  hardware_id: string;
  device_type: "pc" | "tablet" | "phone";
  plan: string;
  features: string[];
  tenant_id: string | null;
  branch_code: string | null;
  ai_monthly_limit: number;
  expiry: string;
  license_text: string;
  fingerprint: string;
  kid: number;
  price: number;
  source: string;
  issued_at: string;
  superseded_at: string | null;
  /** Cancelled by the developer: history only (migration 20261229000000). */
  cancelled_at?: string | null;
}

export interface PaymentRow {
  id: string;
  customer_id: string;
  license_id: string | null;
  amount: number;
  paid_on: string;
  method: string | null;
  note: string | null;
  created_at: string;
}

export interface DeviceInfo {
  hardware_id: string;
  tenant_id: string | null;
  branch_code: string | null;
  key_fp: string;
  registered_at: string | null;
  last_seen_at: string | null;
  revoked_at: string | null;
  reset_until: string | null;
  last_sync_at: string | null;
  app_version: string | null;
  summary_at: string | null;
  ai_month: string;
  ai_used: number;
}

export interface BranchInfo {
  tenant_id: string;
  branch_code: string;
  branch_name: string | null;
  last_sync_at: string | null;
  sync_rows: number;
  app_version: string | null;
  summary_at: string | null;
}

export interface AiUsageRow {
  hardware_id: string;
  tenant_id: string | null;
  month: string;
  request_count: number;
  updated_at: string;
}

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export async function listCustomers(): Promise<CustomerRow[]> {
  return arr<CustomerRow>(must(await sb().from("saydaliti_customers").select("*").order("name").limit(2000)));
}

export async function saveCustomer(c: Partial<CustomerRow> & { name: string }): Promise<CustomerRow> {
  const row = {
    name: c.name.trim(),
    pharmacist_name: c.pharmacist_name?.trim() || null,
    phone: c.phone?.trim() || null,
    city: c.city?.trim() || null,
    tenant_id: c.tenant_id?.trim().toUpperCase() || null,
    notes: c.notes?.trim() || null,
  };
  const q = c.id ? sb().from("saydaliti_customers").update(row).eq("id", c.id) : sb().from("saydaliti_customers").insert(row);
  const saved = must(await q.select("*").single()) as CustomerRow;
  await audit("customer_save", null, { id: saved.id, name: saved.name });
  return saved;
}

/** The cloud id from a new license, kept on the customer's page. One written there by hand is never changed. */
export async function keepCustomerTenant(id: string, tenant: string): Promise<void> {
  must(await sb().from("saydaliti_customers").update({ tenant_id: tenant }).eq("id", id).is("tenant_id", null));
}

export async function deleteCustomer(id: string): Promise<void> {
  must(await sb().from("saydaliti_customers").delete().eq("id", id));
  await audit("customer_delete", null, { id });
}

export async function listLicenses(): Promise<LicenseRow[]> {
  return arr<LicenseRow>(must(await sb().from("saydaliti_licenses").select("*").order("issued_at", { ascending: false }).limit(5000)));
}

/** Saves a license just issued; the older ones of the same device become history. Offline → outbox. */
export async function recordLicense(row: Omit<LicenseRow, "id" | "issued_at" | "superseded_at" | "cancelled_at" | "source"> & { issued_at?: string }): Promise<"saved" | "queued"> {
  const full = { ...row, source: "app", issued_at: row.issued_at || new Date().toISOString() };
  try {
    await insertLicense(full);
    return "saved";
  } catch (e) {
    await addOutbox({ kind: "license", row: full, at: new Date().toISOString() });
    return "queued";
  }
}

/** Marks one license as cancelled. The row stays: nothing is deleted. False = it was cancelled before / is not there. */
async function markCancelled(fingerprint: string, at: string): Promise<boolean> {
  const res = await sb().from("saydaliti_licenses").update({ cancelled_at: at }).eq("fingerprint", fingerprint).is("cancelled_at", null).select("id");
  return arr(must(res)).length > 0;
}

export async function cancelLicense(l: { fingerprint: string; hardware_id: string; expiry: string }): Promise<void> {
  if (!(await markCancelled(l.fingerprint, new Date().toISOString()))) throw new Error("الترخيص ده اتلغى قبل كده. افتح الصفحة تاني.");
  await audit("license_cancel", l.hardware_id, { fingerprint: l.fingerprint, expiry: l.expiry });
}

/** The wrong license, after the right one was made: never lost when the connection drops (→ outbox). */
export async function cancelCorrected(l: { fingerprint: string; hardware_id: string; expiry: string }, correctedBy: string): Promise<"saved" | "queued"> {
  const at = new Date().toISOString();
  let result: "saved" | "queued" = "saved";
  try {
    await markCancelled(l.fingerprint, at);
  } catch {
    await addOutbox({ kind: "cancel", row: { fingerprint: l.fingerprint }, at });
    result = "queued";
  }
  await audit("license_cancel", l.hardware_id, { fingerprint: l.fingerprint, expiry: l.expiry, corrected_by: correctedBy });
  return result;
}

async function insertLicense(row: Record<string, unknown>): Promise<void> {
  const res = await sb().from("saydaliti_licenses").upsert(row, { onConflict: "fingerprint", ignoreDuplicates: true }).select("id");
  if (res.error) throw cloudError(res.error);
  const id = arr<{ id: string }>(res.data)[0]?.id;
  if (id) {
    must(
      await sb()
        .from("saydaliti_licenses")
        .update({ superseded_at: row.issued_at })
        .eq("hardware_id", String(row.hardware_id))
        .is("superseded_at", null)
        .neq("id", id)
        .lt("issued_at", String(row.issued_at))
    );
  }
}

export async function listPayments(customerId?: string): Promise<PaymentRow[]> {
  let q = sb().from("saydaliti_payments").select("*").order("paid_on", { ascending: false }).limit(5000);
  if (customerId) q = q.eq("customer_id", customerId);
  return arr<PaymentRow>(must(await q));
}

export async function addPayment(p: { customer_id: string; amount: number; paid_on: string; method?: string | null; note?: string | null; license_id?: string | null }): Promise<void> {
  if (!(p.amount > 0 && p.amount < 1e9)) throw new Error("المبلغ لازم يكون أكبر من صفر.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.paid_on)) throw new Error("تاريخ الدفع غير صالح.");
  must(await sb().from("saydaliti_payments").insert({ ...p, method: p.method?.trim() || null, note: p.note?.trim() || null }));
  await audit("payment_add", null, { customer_id: p.customer_id, amount: p.amount });
}

export async function deletePayment(id: string): Promise<void> {
  must(await sb().from("saydaliti_payments").delete().eq("id", id));
  await audit("payment_delete", null, { id });
}

export type AuditAction =
  | "license_issue" | "support_pass" | "device_reset" | "device_revoke" | "device_unrevoke"
  | "customer_save" | "customer_delete" | "payment_add" | "payment_delete" | "import" | "key_import"
  | "renewal_reminder" | "license_cancel";

/** Append-only log. Offline / failed → outbox (an action must never be lost from the log). */
export async function audit(action: AuditAction, hardwareId: string | null, detail: Record<string, unknown> = {}): Promise<void> {
  const row = { action, hardware_id: hardwareId, detail };
  try {
    const { data } = await sb().auth.getUser();
    if (!data.user) throw new Error("signed out");
    must(await sb().from("saydaliti_admin_audit").insert({ ...row, actor: data.user.id }));
  } catch {
    await addOutbox({ kind: "audit", row, at: new Date().toISOString() });
  }
}

export async function listAudit(limit = 100): Promise<Array<{ id: number; at: string; action: string; hardware_id: string | null; detail: Record<string, unknown> }>> {
  return arr(must(await sb().from("saydaliti_admin_audit").select("id, at, action, hardware_id, detail").order("at", { ascending: false }).limit(limit)));
}

/** The renewal reminders already sent (for «فكّرته»), newest first. */
export async function listReminders(): Promise<Array<{ at: string; detail: Record<string, unknown> }>> {
  return arr(
    must(await sb().from("saydaliti_admin_audit").select("at, detail").eq("action", "renewal_reminder").order("at", { ascending: false }).limit(1000))
  );
}

/** Sends what was made offline. Returns how many items are still waiting. */
export async function flushOutbox(): Promise<number> {
  const items = await listOutbox();
  const { data } = await sb().auth.getUser();
  if (!data.user) return items.length;
  let left = 0;
  for (const item of items) {
    try {
      if (item.kind === "license") await insertLicense(item.row);
      else if (item.kind === "cancel") await markCancelled(String(item.row.fingerprint), item.at);
      else must(await sb().from("saydaliti_admin_audit").insert({ ...item.row, actor: data.user.id, detail: { ...(item.row.detail as object), offline_at: item.at } }));
      if (item.seq !== undefined) await removeOutbox(item.seq);
    } catch {
      left++;
    }
  }
  return left;
}

export async function adminDevices(): Promise<DeviceInfo[]> {
  return arr<DeviceInfo>(must(await sb().rpc("saydaliti_admin_devices")));
}

// ---- «مين شغال؟» (Dec 30): the last daily signal of each device (migration 20261230000000)
export { type UsageRow } from "../core/usage-state";

export async function adminUsage(): Promise<UsageRow[]> {
  return arr<UsageRow>(must(await sb().rpc("saydaliti_admin_usage")));
}

export async function markOwnDevice(hardwareId: string, own: boolean): Promise<void> {
  must(await sb().rpc("saydaliti_admin_own_device", { p_hardware_id: hardwareId, p_own: own }));
}

export async function adminBranches(): Promise<BranchInfo[]> {
  return arr<BranchInfo>(must(await sb().rpc("saydaliti_admin_branches")));
}

export async function adminAiUsage(month?: string): Promise<AiUsageRow[]> {
  return arr<AiUsageRow>(must(await sb().rpc("saydaliti_admin_ai_usage", month ? { p_month: month } : {})));
}

/** A signed device ticket → the `device` Edge Function (the same path as developer_tools/keygen.cjs). */
export async function sendDeviceTicket(ticket: string): Promise<{ op: string; hardwareId: string; known: boolean }> {
  let res: Response;
  try {
    res = await fetch(`${FUNCTIONS_URL}/device`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify({ action: "ticket", ticket }),
    });
  } catch {
    throw new Error("مفيش اتصال بالسحابة — التذكرة ماتبعتتش.");
  }
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok || !body || body.ok !== true) throw new Error(String(body?.error || `السيرفر رفض التذكرة (${res.status}).`));
  return { op: String(body.op), hardwareId: String(body.hardwareId), known: Boolean(body.known) };
}

/** One-time import of subscriptions.json (customers by legacy_id, licenses by fingerprint: a re-import adds nothing). */
export async function runImport(plan: ImportPlan): Promise<{ customers: number; licenses: number; payments: number }> {
  const existing = new Map((await listCustomers()).filter((c) => c.legacy_id).map((c) => [c.legacy_id as string, c.id]));
  const created = new Set<string>();
  for (const c of plan.customers) {
    if (existing.has(c.legacy_id)) continue;
    const row = must(await sb().from("saydaliti_customers").insert(c).select("id").single()) as { id: string };
    existing.set(c.legacy_id, row.id);
    created.add(c.legacy_id);
  }
  let licenses = 0;
  for (const l of plan.licenses) {
    const { customer_legacy_id, trusted: _t, ...rest } = l;
    const res = await sb()
      .from("saydaliti_licenses")
      .upsert({ ...rest, customer_id: existing.get(customer_legacy_id) ?? null }, { onConflict: "fingerprint", ignoreDuplicates: true })
      .select("id");
    if (res.error) throw cloudError(res.error);
    licenses += arr(res.data).length;
  }
  let payments = 0;
  for (const p of plan.payments) {
    if (!created.has(p.customer_legacy_id)) continue; // payments of a customer imported before are already there
    const { customer_legacy_id, ...rest } = p;
    must(await sb().from("saydaliti_payments").insert({ ...rest, customer_id: existing.get(customer_legacy_id) }));
    payments++;
  }
  await audit("import", null, { customers: created.size, licenses, payments, skipped: plan.skipped.length });
  return { customers: created.size, licenses, payments };
}
