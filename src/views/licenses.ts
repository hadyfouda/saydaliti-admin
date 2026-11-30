// صيدليتي — برنامج المطوّر: issue a license (new / renew / change packages) + inspect a pasted license.
import { KEY_SETS, inspectLicense, normalizeHardwareId, signLicense, tokenFingerprint } from "../core/codec";
import { expiryForPlan, FEATURE_LABELS, formatYmd, licenseStatus, normalizeFeatures, PLAN_LABELS, PLANS, STATUS_LABELS, validateLicenseForm } from "../core/plans";
import { EXPIRING_SOON_DAYS } from "../config";
import { audit, listCustomers, listLicenses, recordLicense, type CustomerRow, type LicenseRow } from "../app/cloud";
import { signingKey } from "../app/session";
import { errorText, field, h, toast } from "../app/ui";
import { ensureClock, tokenBox } from "./common";

export function isTrustedKid(kid: number): boolean {
  return KEY_SETS.LIC.some((k) => k.kid === kid);
}

/** The newest license per device (history excluded). */
export function currentLicenses(rows: LicenseRow[]): LicenseRow[] {
  const byHw = new Map<string, LicenseRow>();
  for (const r of rows) {
    const cur = byHw.get(r.hardware_id);
    if (!cur || r.issued_at > cur.issued_at) byHw.set(r.hardware_id, r);
  }
  return [...byHw.values()];
}

export async function renderLicenses(root: HTMLElement, cloudReady: boolean, prefill?: { hardwareId?: string; customerId?: string }): Promise<void> {
  let customers: CustomerRow[] = [];
  let licenses: LicenseRow[] = [];
  if (cloudReady) {
    try {
      [customers, licenses] = await Promise.all([listCustomers(), listLicenses()]);
    } catch (e) {
      toast(errorText(e), "error");
    }
  }
  const latest = currentLicenses(licenses);

  const customer = h("select", {}, h("option", { value: "" }, "— من غير عميل —"), ...customers.map((c) => h("option", { value: c.id }, c.name)));
  const hw = h("input", { dir: "ltr", placeholder: "SAYD-XXXX-XXXX-XXXX", autocomplete: "off", value: prefill?.hardwareId || "" });
  const deviceType = h("select", {}, h("option", { value: "pc" }, "كمبيوتر"), h("option", { value: "tablet" }, "تابلت"), h("option", { value: "phone" }, "موبايل"));
  const plan = h("select", {}, ...PLANS.map((p) => h("option", { value: p }, PLAN_LABELS[p])));
  plan.value = "annual";
  const customDays = h("input", { type: "number", min: 1, max: 3650, value: 30, hidden: true });
  const tier = h("select", {}, h("option", { value: "base" }, "أساسي"), h("option", { value: "pro" }, "برو"));
  const addon = (name: string) => h("input", { type: "checkbox", value: name });
  const ai = addon("ai");
  const cloud = addon("cloud");
  const einv = addon("einvoice");
  const tenant = h("input", { dir: "ltr", maxlength: 24, placeholder: "PHARMA-01", autocomplete: "off" });
  const branch = h("input", { dir: "ltr", maxlength: 12, placeholder: "BR-01", autocomplete: "off" });
  const aiLimit = h("input", { type: "number", min: 0, max: 65535, value: 300 });
  const price = h("input", { type: "number", min: 0, step: "0.01", value: 0 });
  // fixed height + a hint from the start: the line fills when the device code is left, and must not push the
  // form down under the finger (a tap on «سحابة» right after typing the code was lost)
  const info = h("p", { class: "muted small info-line" }, "اكتب كود الجهاز: لو له ترخيص قبل كده الباقات بتتملى لوحدها.");
  const out = h("div");
  if (prefill?.customerId) customer.value = prefill.customerId;

  const fillFromCurrent = () => {
    const id = normalizeHardwareId(hw.value);
    const cur = latest.find((l) => l.hardware_id === id);
    if (!cur) {
      info.textContent = "جهاز جديد.";
      return;
    }
    const st = licenseStatus(cur.expiry, Date.now(), { trusted: isTrustedKid(cur.kid), soonDays: EXPIRING_SOON_DAYS });
    info.textContent = `الترخيص الحالي: ${formatYmd(cur.expiry)} — ${STATUS_LABELS[st.status]}. التجديد بيكمّل من بعد آخر يوم لو لسه شغال.`;
    tier.value = cur.features.includes("pro") ? "pro" : "base";
    ai.checked = cur.features.includes("ai");
    cloud.checked = cur.features.includes("cloud");
    einv.checked = cur.features.includes("einvoice");
    tenant.value = cur.tenant_id || "";
    branch.value = cur.branch_code || "";
    aiLimit.value = String(cur.ai_monthly_limit || 300);
    deviceType.value = cur.device_type;
    if (cur.customer_id) customer.value = cur.customer_id;
  };
  hw.addEventListener("change", fillFromCurrent);
  plan.addEventListener("change", () => (customDays.hidden = plan.value !== "custom"));
  customer.addEventListener("change", () => {
    const c = customers.find((x) => x.id === customer.value);
    if (c?.tenant_id && !tenant.value) tenant.value = c.tenant_id;
  });
  if (prefill?.hardwareId) fillFromCurrent();

  const issue = h("button", { class: "btn primary big" }, "اعمل الترخيص");
  issue.addEventListener("click", async () => {
    out.replaceChildren();
    const features = normalizeFeatures([tier.value, ...[ai, cloud, einv].filter((c) => c.checked).map((c) => c.value)]);
    const form = {
      hardwareId: normalizeHardwareId(hw.value),
      features,
      tenantId: features.includes("cloud") ? tenant.value.trim().toUpperCase() : "",
      branchCode: features.includes("cloud") ? branch.value.trim().toUpperCase() : "",
      aiMonthlyLimit: features.includes("ai") ? Math.floor(Number(aiLimit.value)) : 0,
    };
    const problems = validateLicenseForm(form);
    if (problems.length) return toast(problems.join("\n"), "error");
    issue.setAttribute("disabled", "");
    try {
      const { kid, key } = signingKey("LIC");
      const nowMs = await ensureClock();
      const cur = latest.find((l) => l.hardware_id === form.hardwareId);
      const expiry = expiryForPlan(plan.value, customDays.value, cur && isTrustedKid(cur.kid) ? cur.expiry : null, nowMs);
      const token = await signLicense({ ...form, expiry }, key, kid, nowMs);
      const check = await inspectLicense(token);
      if (!check.valid) throw new Error("الترخيص اللي اتعمل مش بيعدّي الفحص — ماتبعتهوش.");
      const fp = await tokenFingerprint(token);
      const c = customers.find((x) => x.id === customer.value) || null;
      const saved = await recordLicense({
        customer_id: c?.id ?? null,
        hardware_id: form.hardwareId,
        device_type: deviceType.value as "pc" | "tablet" | "phone",
        plan: plan.value,
        features,
        tenant_id: form.tenantId || null,
        branch_code: form.branchCode || null,
        ai_monthly_limit: form.aiMonthlyLimit,
        expiry,
        license_text: token,
        fingerprint: fp,
        kid,
        price: Math.max(0, Number(price.value) || 0),
      });
      await audit("license_issue", form.hardwareId, { fingerprint: fp, kid, expiry, features, plan: plan.value });
      out.append(
        tokenBox(
          `ترخيص ${form.hardwareId} — لحد ${formatYmd(expiry)}`,
          token,
          c?.phone,
          "ترخيص صيدليتي الجديد: انسخه في الإعدادات ← الترخيص."
        ),
        h("p", { class: saved === "saved" ? "muted small" : "warn small" }, saved === "saved" ? "اتسجّل في السحابة ✓" : "مفيش نت: اتحفظ على الموبايل وهيتسجّل أول ما تدخل.")
      );
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      issue.removeAttribute("disabled");
    }
  });

  root.append(
    h(
      "section",
      { class: "card" },
      h("h2", {}, "ترخيص جديد / تجديد"),
      cloudReady ? field("العميل", customer) : h("p", { class: "warn small" }, "مش داخل على السحابة: الترخيص هيتعمل ويتحفظ على الموبايل لحد ما تدخل."),
      field("كود الجهاز", hw),
      info,
      h("div", { class: "grid2" }, field("نوع الجهاز", deviceType), field("المدة", plan)),
      customDays,
      field("الباقة", tier),
      h(
        "div",
        { class: "checks" },
        h("label", {}, ai, ` ${FEATURE_LABELS.ai}`),
        h("label", {}, cloud, ` ${FEATURE_LABELS.cloud}`),
        h("label", {}, einv, ` ${FEATURE_LABELS.einvoice}`)
      ),
      h("div", { class: "grid2" }, field("معرف الصيدلية (للسحابة)", tenant), field("كود الفرع", branch)),
      h("div", { class: "grid2" }, field("حد طلبات الـ AI في الشهر", aiLimit), field("السعر (جنيه)", price)),
      issue,
      out
    )
  );

  // ---------------------------------------------------------------- inspect
  const pasted = h("textarea", { rows: 3, dir: "ltr", placeholder: "SAYD2.…" });
  const result = h("div");
  root.append(
    h(
      "section",
      { class: "card" },
      h("h2", {}, "افحص ترخيص"),
      pasted,
      h(
        "button",
        {
          class: "btn",
          onclick: async () => {
            const r = await inspectLicense(pasted.value);
            const l = r.kind === "license" ? r.license : null;
            result.replaceChildren(
              h("p", { class: r.valid ? "ok" : "error" }, r.valid ? `سليم ✓ (مفتاح k${r.kind === "license" ? r.kid : ""})` : r.problem || "غير صالح"),
              l
                ? h(
                    "ul",
                    { class: "facts" },
                    h("li", {}, `الجهاز: ${l.hardwareId}`),
                    h("li", {}, `ينتهي: ${l.isLifetime ? "مدى الحياة" : l.expiryDate}`),
                    h("li", {}, `اتعمل يوم: ${l.issuedDate}`),
                    h("li", {}, `الباقات: ${l.features.map((f) => FEATURE_LABELS[f] || f).join("، ")}`),
                    h("li", {}, `السحابة: ${l.tenantId ? `${l.tenantId} / ${l.branchCode}` : "—"}`),
                    h("li", {}, `حد الـ AI: ${l.aiMonthlyLimit || "الافتراضي"}`)
                  )
                : ""
            );
          },
        },
        "افحص"
      ),
      result
    )
  );

  // ---------------------------------------------------------------- current licenses
  if (cloudReady) {
    const q = h("input", { type: "search", placeholder: "دوّر بكود الجهاز أو العميل أو الصيدلية" });
    const listBox = h("div", { class: "list" });
    const byCustomer = new Map(customers.map((c) => [c.id, c.name]));
    const draw = () => {
      const s = q.value.trim().toUpperCase();
      const nowMs = Date.now();
      const rows = latest
        .map((l) => ({ l, st: licenseStatus(l.expiry, nowMs, { trusted: isTrustedKid(l.kid), soonDays: EXPIRING_SOON_DAYS }) }))
        .filter(({ l }) => !s || l.hardware_id.includes(s) || (l.tenant_id || "").includes(s) || (byCustomer.get(l.customer_id || "") || "").toUpperCase().includes(s))
        .sort((a, b) => (a.st.daysLeft ?? 99999) - (b.st.daysLeft ?? 99999));
      listBox.replaceChildren(
        ...rows.map(({ l, st }) =>
          h(
            "div",
            { class: "item" },
            h("div", { class: "row between" }, h("strong", { dir: "ltr" }, l.hardware_id), h("span", { class: `pill ${st.status}` }, STATUS_LABELS[st.status])),
            h(
              "p",
              { class: "small" },
              `${byCustomer.get(l.customer_id || "") || "من غير عميل"} — ${formatYmd(l.expiry)}${st.daysLeft !== null && st.daysLeft >= 0 ? ` (باقي ${st.daysLeft} يوم)` : ""} — ${l.features.map((f) => FEATURE_LABELS[f] || f).join("، ")}`
            ),
            h(
              "button",
              {
                class: "btn small",
                onclick: () => {
                  hw.value = l.hardware_id;
                  fillFromCurrent();
                  hw.scrollIntoView({ behavior: "smooth", block: "center" });
                },
              },
              "جدّد / غيّر الباقة"
            )
          )
        )
      );
      if (!rows.length) listBox.append(h("p", { class: "muted" }, "مفيش تراخيص."));
    };
    q.addEventListener("input", draw);
    draw();
    root.append(h("section", { class: "card" }, h("h2", {}, `التراخيص (${latest.length} جهاز)`), q, listBox));
  }
}
