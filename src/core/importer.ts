// صيدليتي — برنامج المطوّر: one-time import of developer_tools/subscriptions.json (the old laptop tracker).
// The file is device-centred; here a customer (pharmacy) owns devices (licenses) and payments.
// Nothing is guessed: every license text is opened and checked, its fingerprint de-duplicates re-imports, and a
// license signed with the pre-v1.20 key is kept (history) but shows «محتاج ترخيص جديد».
import { CODE_RE, HW_RE, inspectLicense, normalizeHardwareId, tokenFingerprint } from "./codec";
import { normalizeFeatures, PLANS } from "./plans";

export interface ImportCustomer {
  legacy_id: string;
  name: string;
  pharmacist_name: string | null;
  phone: string | null;
  city: string | null;
  tenant_id: string | null;
  notes: string | null;
}

export interface ImportLicense {
  customer_legacy_id: string;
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
  source: "import";
  issued_at: string;
  superseded_at: string | null;
  trusted: boolean;
}

export interface ImportPayment {
  customer_legacy_id: string;
  amount: number;
  paid_on: string;
  method: string | null;
  note: string | null;
}

export interface ImportPlan {
  customers: ImportCustomer[];
  licenses: ImportLicense[];
  payments: ImportPayment[];
  skipped: string[];
}

function text(v: unknown, max: number): string | null {
  if (v === null || v === undefined) return null;
  // eslint-disable-next-line no-control-regex
  const s = String(v).replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return s ? s.slice(0, max) : null;
}

function code(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim().toUpperCase();
  return s && s.length <= max && CODE_RE.test(s) ? s : null;
}

function isoOr(v: unknown, fallback: string): string {
  const ms = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
}

/** Reads the parsed JSON of subscriptions.json. Never throws for a bad record: it is listed in `skipped`. */
export async function planImport(json: unknown, nowIso: string = new Date().toISOString()): Promise<ImportPlan> {
  const devices: any[] = json && typeof json === "object" && Array.isArray((json as any).devices) ? (json as any).devices : [];
  const plan: ImportPlan = { customers: [], licenses: [], payments: [], skipped: [] };
  const byCustomerKey = new Map<string, ImportCustomer>();
  const seenFingerprints = new Set<string>();

  for (const [i, dev] of devices.entries()) {
    if (!dev || typeof dev !== "object") {
      plan.skipped.push(`سجل رقم ${i + 1}: مش جهاز.`);
      continue;
    }
    const hw = normalizeHardwareId(dev.hardwareId);
    if (!HW_RE.test(hw)) {
      plan.skipped.push(`سجل رقم ${i + 1}: كود جهاز غير صالح.`);
      continue;
    }
    const name = text(dev.clientName, 120) || `بدون اسم (${hw})`;
    const phone = text(dev.phone, 40);
    const key = `${name.toLowerCase()}|${(phone || "").replace(/\D/g, "")}`;
    let customer = byCustomerKey.get(key);
    if (!customer) {
      customer = {
        legacy_id: `subs:${text(dev.id, 70) || hw}`,
        name,
        pharmacist_name: text(dev.pharmacistName, 120),
        phone,
        city: text(dev.city, 80),
        tenant_id: code(dev.tenantId, 24),
        notes: text(dev.notes, 2000),
      };
      byCustomerKey.set(key, customer);
      plan.customers.push(customer);
    }

    const deviceType = dev.deviceType === "tablet" || dev.deviceType === "phone" ? dev.deviceType : "pc";
    const devPlan = (PLANS as readonly string[]).includes(dev.plan) ? String(dev.plan) : "custom";
    // the current license first, then the history (newest first); each text once
    const entries: { token: string; at: string; current: boolean }[] = [];
    if (typeof dev.licenseKey === "string") entries.push({ token: dev.licenseKey, at: isoOr(dev.issuedAt, nowIso), current: true });
    for (const h of Array.isArray(dev.history) ? dev.history : []) {
      if (h && typeof h.licenseKey === "string") entries.push({ token: h.licenseKey, at: isoOr(h.at, nowIso), current: false });
    }
    let currentAt: string | null = null;
    for (const e of entries) {
      const token = e.token.replace(/\s+/g, "");
      if (!/^SAYD2\.[A-Za-z0-9_-]{100,400}$/.test(token)) {
        plan.skipped.push(`${hw}: نص ترخيص بصيغة قديمة أو تالفة (اتساب).`);
        continue;
      }
      // read the license BEFORE de-duplicating: a text copied onto another device's record must be reported
      const info = await inspectLicense(token);
      const lic = info.kind === "license" ? info.license : null;
      if (!lic || lic.hardwareId !== hw) {
        plan.skipped.push(`${hw}: ترخيص مش مفهوم أو لجهاز تاني (اتساب).`);
        continue;
      }
      const fp = await tokenFingerprint(token);
      if (seenFingerprints.has(fp)) continue;
      seenFingerprints.add(fp);
      if (e.current) currentAt = e.at;
      plan.licenses.push({
        customer_legacy_id: customer.legacy_id,
        hardware_id: hw,
        device_type: deviceType,
        plan: e.current ? devPlan : lic.isLifetime ? "lifetime" : "custom",
        features: normalizeFeatures(lic.features),
        tenant_id: lic.tenantId,
        branch_code: lic.branchCode,
        ai_monthly_limit: lic.aiMonthlyLimit,
        expiry: lic.isLifetime ? "lifetime" : (lic.expiryDate as string).replace(/-/g, ""),
        license_text: token,
        fingerprint: fp,
        kid: info.kind === "license" && info.kid ? info.kid : 1,
        price: e.current ? Math.max(0, Math.min(999999999, Number(dev.price) || 0)) : 0,
        source: "import",
        issued_at: e.at,
        superseded_at: null,
        trusted: info.valid,
      });
    }
    // every license of this device except the newest one is history
    const mine = plan.licenses.filter((l) => l.hardware_id === hw);
    const newest = mine.reduce<ImportLicense | null>((a, b) => (!a || b.issued_at > a.issued_at ? b : a), null);
    for (const l of mine) if (l !== newest) l.superseded_at = l.superseded_at || currentAt || newest?.issued_at || nowIso;

    for (const p of Array.isArray(dev.payments) ? dev.payments : []) {
      const amount = Math.round(Number(p?.amount) * 100) / 100;
      if (!(amount > 0 && amount < 1e9)) continue;
      plan.payments.push({
        customer_legacy_id: customer.legacy_id,
        amount,
        paid_on: isoOr(p?.at ?? p?.date, nowIso).slice(0, 10),
        method: text(p?.method, 40),
        note: text(p?.note, 500),
      });
    }
  }
  return plan;
}
