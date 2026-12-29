// صيدليتي — برنامج المطوّر: issue a license (new / renew / change packages) + inspect a pasted license.
import { HW_RE, KEY_SETS, inspectLicense, normalizeHardwareId, signLicense, tokenFingerprint } from "../core/codec";
import { currentLicenses, endsBefore, licenseHistory, previewIssue, type IssuePreview, type StartMode } from "../core/license-state";
import { FEATURE_LABELS, formatYmd, licenseStatus, normalizeFeatures, PLAN_LABELS, PLANS, STATUS_LABELS, validateLicenseForm, type Plan } from "../core/plans";
import { dayText, soonDaysFor } from "../core/reminders";
import { audit, cancelCorrected, cancelLicense, listCustomers, listLicenses, recordLicense, type CustomerRow, type LicenseRow } from "../app/cloud";
import { signingKey } from "../app/session";
import { confirmAction, errorText, field, fmtDateTime, h, modal, toast } from "../app/ui";
import { ensureClock, tokenBox } from "./common";

export function isTrustedKid(kid: number): boolean {
  return KEY_SETS.LIC.some((k) => k.kid === kid);
}

export async function renderLicenses(root: HTMLElement, cloudReady: boolean, prefill?: { hardwareId?: string; customerId?: string }): Promise<void> {
  let customers: CustomerRow[] = [];
  let licenses: LicenseRow[] = [];
  let known = false; // the licenses were read from the cloud
  if (cloudReady) {
    try {
      [customers, licenses] = await Promise.all([listCustomers(), listLicenses()]);
      known = true;
    } catch (e) {
      toast(errorText(e), "error");
    }
  }
  let latest = currentLicenses(licenses);
  /** «صحّح»: the wrong license; it is cancelled only after the right one is made. */
  let correcting: LicenseRow | null = null;
  let start: StartMode | null = null;
  let filled = ""; // the device code the form was last filled for
  let drawList: () => void = () => undefined;

  const customer = h("select", {}, h("option", { value: "" }, "— من غير عميل —"), ...customers.map((c) => h("option", { value: c.id }, c.name)));
  const hw = h("input", { dir: "ltr", placeholder: "SAYD-XXXX-XXXX-XXXX", autocomplete: "off", value: prefill?.hardwareId || "" });
  const deviceType = h("select", {}, h("option", { value: "pc" }, "كمبيوتر"), h("option", { value: "tablet" }, "تابلت"), h("option", { value: "phone" }, "موبايل"));
  const plan = h("select", {}, h("option", { value: "" }, "— اختار المدة —"), ...PLANS.map((p) => h("option", { value: p }, PLAN_LABELS[p])));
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

  // ---------------------------------------------------------------- what the button will do, before it is pressed
  const endBox = h("div", { class: "end-box", role: "status", "aria-live": "polite" });
  const fixBox = h("div", { class: "fix-box", hidden: true });

  /** The device's current license, without the one being corrected. */
  const currentOf = (id: string): LicenseRow | null => (correcting ? currentLicenses(licenses.filter((l) => l.fingerprint !== correcting?.fingerprint)) : latest).find((l) => l.hardware_id === id) ?? null;

  const preview = (nowMs: number): IssuePreview | null => {
    if (!plan.value) return null;
    const cur = currentOf(normalizeHardwareId(hw.value));
    return previewIssue({ plan: plan.value, customDays: customDays.value, currentExpiry: cur && isTrustedKid(cur.kid) ? cur.expiry : null, correcting: Boolean(correcting), nowMs });
  };
  const endOf = (p: IssuePreview): string | null => (start === null ? null : start === "extend" && p.extend ? p.extend : p.today);

  const paintEnd = () => {
    let p: IssuePreview | null = null;
    try {
      p = preview(Date.now());
    } catch (e) {
      endBox.replaceChildren(h("p", { class: "warn small" }, errorText(e)));
      return;
    }
    if (!p) {
      endBox.replaceChildren(h("p", { class: "muted small" }, "اختار المدة، وهيظهر هنا الترخيص هينتهي إمتى قبل ما تعمله."));
      return;
    }
    const pick = (mode: StartMode, label: string, end: string) =>
      h(
        "label",
        { class: "end-choice" },
        h("input", { type: "radio", name: "license-start", checked: start === mode, onchange: () => ((start = mode), paintEnd()) }),
        h("span", {}, label, " ", h("strong", {}, dayText(end)))
      );
    const end = endOf(p);
    endBox.replaceChildren(
      h("p", {}, end ? "هينتهي: " : "الجهاز ده عليه ترخيص شغال. اختار الجديد يبدأ منين:", end ? h("strong", {}, dayText(end)) : null, end ? (p.extend && start === "extend" ? " (تجديد فوق القديم)" : plan.value === "lifetime" ? null : " (من النهارده)") : null),
      ...(p.extend ? [pick("today", "يبدأ من النهارده، وينتهي", p.today), pick("extend", `يتزوّد بعد القديم (${dayText(p.running!)})، وينتهي`, p.extend)] : []),
      end && endsBefore(end, p.running) ? h("p", { class: "warn small" }, `ده أقصر من الترخيص الشغال على الجهاز (${dayText(p.running!)}).`) : "",
      known ? "" : h("p", { class: "warn small" }, "مش شايف تراخيص السحابة دلوقتي، فالمدة محسوبة من النهارده. لو الجهاز له ترخيص شغال، ادخل السحابة الأول.")
    );
  };
  /** A change in the device or the duration → the choice is asked again. */
  const resetStart = () => {
    try {
      start = preview(Date.now())?.start ?? null;
    } catch {
      start = null;
    }
    paintEnd();
  };

  const stopCorrecting = () => {
    correcting = null;
    fixBox.hidden = true;
    fixBox.replaceChildren();
    resetStart();
  };
  const startCorrecting = (l: LicenseRow) => {
    correcting = l;
    hw.value = l.hardware_id;
    plan.value = "";
    customDays.hidden = true;
    out.replaceChildren();
    fixBox.replaceChildren(
      h("p", {}, `بتصحّح ترخيص «${PLAN_LABELS[l.plan as Plan] || l.plan}» اللي بينتهي ${dayText(l.expiry)}. اختار المدة الصح واعمل الترخيص، والغلط هيتلغي لوحده.`),
      h("button", { class: "btn small", onclick: stopCorrecting }, "سيب التصحيح")
    );
    fixBox.hidden = false;
    filled = l.hardware_id;
    fillFrom(l);
    info.textContent = "";
    resetStart();
    hw.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const refresh = async () => {
    if (cloudReady) {
      try {
        licenses = await listLicenses();
        known = true;
      } catch (e) {
        toast(errorText(e), "error");
      }
    }
    latest = currentLicenses(licenses);
    drawList();
  };

  const fillFromCurrent = () => {
    const id = normalizeHardwareId(hw.value);
    filled = id;
    if (correcting && correcting.hardware_id !== id) stopCorrecting();
    if (correcting) return;
    resetStart();
    const cur = latest.find((l) => l.hardware_id === id);
    if (!cur) {
      info.textContent = !known ? "" : licenses.some((l) => l.hardware_id === id) ? "ترخيصه القديم ملغي: الجديد هيبدأ من النهارده." : "جهاز جديد.";
      return;
    }
    const st = licenseStatus(cur.expiry, Date.now(), { trusted: isTrustedKid(cur.kid), soonDays: soonDaysFor(cur) });
    info.textContent = `الترخيص الحالي: ${formatYmd(cur.expiry)} — ${STATUS_LABELS[st.status]}.`;
    fillFrom(cur);
  };
  const fillFrom = (cur: LicenseRow) => {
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
  // as soon as the code is complete (typed or pasted), so the end date on the screen is right before any tap
  hw.addEventListener("input", () => HW_RE.test(normalizeHardwareId(hw.value)) && fillFromCurrent());
  hw.addEventListener("change", () => normalizeHardwareId(hw.value) !== filled && fillFromCurrent());
  plan.addEventListener("change", () => {
    customDays.hidden = plan.value !== "custom";
    resetStart();
  });
  customDays.addEventListener("input", resetStart);
  customer.addEventListener("change", () => {
    const c = customers.find((x) => x.id === customer.value);
    if (c?.tenant_id && !tenant.value) tenant.value = c.tenant_id;
  });
  if (prefill?.hardwareId) fillFromCurrent();
  else resetStart();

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
    if (!plan.value) return toast("اختار المدة الأول.", "error");
    issue.setAttribute("disabled", "");
    try {
      const shown = preview(Date.now());
      const expiry = shown && endOf(shown);
      if (!shown || !expiry) throw new Error("اختار الترخيص يبدأ من النهارده ولا يتزوّد بعد القديم.");
      const wrong = correcting;
      const { kid, key } = signingKey("LIC");
      const nowMs = await ensureClock();
      const again = preview(nowMs);
      if (!again || endOf(again) !== expiry) {
        paintEnd();
        throw new Error("تاريخ الانتهاء اتغيّر. راجعه واضغط تاني.");
      }
      if (shown.running === "lifetime" && endsBefore(expiry, shown.running) && !(await confirmAction("الجهاز ده ترخيصه مدى الحياة", `الترخيص الجديد هينتهي ${dayText(expiry)}، ولو اتركّب على الجهاز هيشيل ترخيص مدى الحياة.`, "اعمله برضه", true))) return;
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
      await audit("license_issue", form.hardwareId, { fingerprint: fp, kid, expiry, features, plan: plan.value, start });
      const fixed = wrong ? await cancelCorrected(wrong, fp) : null;
      out.append(
        tokenBox(
          `ترخيص ${form.hardwareId} — ينتهي ${dayText(expiry)}`,
          token,
          c?.phone,
          "ترخيص صيدليتي الجديد: انسخه في الإعدادات ← الترخيص."
        ),
        h("p", { class: saved === "saved" ? "muted small" : "warn small" }, saved === "saved" ? "اتسجّل في السحابة ✓" : "مفيش نت: اتحفظ على الموبايل وهيتسجّل أول ما تدخل."),
        wrong ? h("p", { class: fixed === "saved" ? "muted small" : "warn small" }, fixed === "saved" ? "الترخيص الغلط اتلغى ✓" : "الترخيص الغلط لسه ما اتلغاش: هيتلغي أول ما النت يرجع.") : "",
        endsBefore(expiry, wrong ? wrong.expiry : shown.running)
          ? h("p", { class: "small" }, "لو القديم متركّب على الجهاز، حط ده مكانه. البرنامج هيقول إنه أقصر من الحالي: علّم «فهمت» واحفظ.")
          : "",
        // 1.0.0 refuses every license in Settings while the device has a running one (license-preview.ts)
        wrong || shown.running ? h("p", { class: "warn small" }, "لو البرنامج قال «صيغة الترخيص غير صحيحة»، يبقى نسخته قديمة ومحتاجة تحديث الأول.") : ""
      );
      if (wrong) stopCorrecting();
      plan.value = "";
      customDays.hidden = true;
      await refresh();
      resetStart();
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
      fixBox,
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
      endBox,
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

  // ---------------------------------------------------------------- the licenses of every device
  if (cloudReady) {
    const q = h("input", { type: "search", placeholder: "دوّر بكود الجهاز أو العميل أو الصيدلية" });
    const title = h("h2", {});
    const listBox = h("div", { class: "list" });
    const byCustomer = new Map(customers.map((c) => [c.id, c.name]));
    const planName = (l: LicenseRow) => PLAN_LABELS[l.plan as Plan] || l.plan;

    const endText = (l: LicenseRow) => (l.expiry === "lifetime" ? "" : `، ينتهي ${dayText(l.expiry)}`);

    const cancel = async (l: LicenseRow) => {
      const before = currentLicenses(licenses.filter((x) => x !== l)).find((x) => x.hardware_id === l.hardware_id);
      const ended = licenseStatus(l.expiry, Date.now()).status === "expired";
      const cloudToo = l.features.includes("cloud") || l.features.includes("ai");
      const ok = await modal(
        "إلغاء الترخيص",
        [
          h("p", {}, `«${planName(l)}»${endText(l)}، للجهاز `, h("span", { dir: "ltr", class: "code" }, l.hardware_id)),
          h("h4", {}, "اللي هيحصل هنا"),
          h("p", {}, before ? `هيتعلّم ملغي ويفضل في السجل، ويرجع اللي قبله هو الحالي (${dayText(before.expiry)}).` : "هيتعلّم ملغي ويفضل في السجل، والترخيص الجاي للجهاز يبدأ من النهارده."),
          ...(ended
            ? []
            : [
                h("h4", {}, "اللي مش هيحصل على الجهاز"),
                h("p", { class: "warn" }, `لو اتركّب على الجهاز، البرنامج هيفضل شغال بيه ${l.expiry === "lifetime" ? "على طول" : `لحد ${dayText(l.expiry)}`}. عشان يبطل، ركّب ترخيص جديد مكانه.`),
                h("p", { class: "small" }, "ولو نصّه اتبعت لحد، يقدر يتركّب تاني على نفس الجهاز."),
                cloudToo ? h("p", { class: "small" }, "المزامنة والذكاء الاصطناعي تقدر توقفهم فوراً من تبويب «الأجهزة».") : "",
              ]),
        ],
        [{ label: "إلغي الترخيص", value: true, kind: "danger" as const }],
        "رجوع"
      );
      if (ok !== true) return;
      try {
        await cancelLicense(l);
        toast("الترخيص اتلغى ✓", "ok");
        if (correcting?.fingerprint === l.fingerprint) stopCorrecting();
        await refresh();
        if (normalizeHardwareId(hw.value) === l.hardware_id) fillFromCurrent();
      } catch (e) {
        toast(errorText(e), "error");
      }
    };

    drawList = () => {
      const s = q.value.trim().toUpperCase();
      const nowMs = Date.now();
      const rows = [...licenseHistory(licenses)]
        .map(([id, all]) => {
          const cur = latest.find((l) => l.hardware_id === id) ?? null;
          return { id, all, cur, l: cur ?? all[0], st: cur ? licenseStatus(cur.expiry, nowMs, { trusted: isTrustedKid(cur.kid), soonDays: soonDaysFor(cur) }) : null };
        })
        .filter(({ id, l }) => !s || id.includes(s) || (l.tenant_id || "").includes(s) || (byCustomer.get(l.customer_id || "") || "").toUpperCase().includes(s))
        .sort((a, b) => Number(!a.cur) - Number(!b.cur) || (a.st?.daysLeft ?? 99999) - (b.st?.daysLeft ?? 99999));
      title.textContent = `التراخيص (${rows.length} جهاز)`;
      listBox.replaceChildren(
        ...rows.map(({ id, all, cur, l, st }) =>
          h(
            "div",
            { class: "item" },
            h("div", { class: "row between" }, h("strong", { dir: "ltr" }, id), h("span", { class: `pill ${st?.status ?? ""}` }, st ? STATUS_LABELS[st.status] : "ملغي")),
            h(
              "p",
              { class: "small" },
              cur && st
                ? `${byCustomer.get(l.customer_id || "") || "من غير عميل"} — ${planName(l)}${endText(l)}${st.daysLeft !== null && st.daysLeft >= 0 ? ` (باقي ${st.daysLeft} يوم)` : ""} — ${l.features.map((f) => FEATURE_LABELS[f] || f).join("، ")}`
                : `${byCustomer.get(l.customer_id || "") || "من غير عميل"} — مفيش ترخيص حالي`
            ),
            h(
              "div",
              { class: "row" },
              h(
                "button",
                {
                  class: "btn small",
                  onclick: () => {
                    if (correcting) stopCorrecting();
                    hw.value = id;
                    fillFromCurrent();
                    hw.scrollIntoView({ behavior: "smooth", block: "center" });
                  },
                },
                cur ? "جدّد / غيّر الباقة" : "ترخيص جديد"
              ),
              cur ? h("button", { class: "btn small", onclick: () => startCorrecting(cur) }, "صحّح المدة") : null,
              cur ? h("button", { class: "btn small danger", onclick: () => void cancel(cur) }, "إلغي") : null
            ),
            all.length > 1 || !cur
              ? h(
                  "details",
                  {},
                  h("summary", { class: "small" }, `السجل (${all.length})`),
                  ...all.map((x) =>
                    h(
                      "p",
                      { class: `small ${x.cancelled_at ? "muted" : ""}` },
                      `${planName(x)}، اتعمل ${fmtDateTime(x.issued_at)}${endText(x)}: `,
                      h("strong", {}, x.cancelled_at ? `ملغي ${fmtDateTime(x.cancelled_at)}` : x === cur ? "الحالي" : "قديم")
                    )
                  )
                )
              : null
          )
        )
      );
      if (!rows.length) listBox.append(h("p", { class: "muted" }, "مفيش تراخيص."));
    };
    q.addEventListener("input", drawList);
    drawList();
    root.append(h("section", { class: "card" }, title, q, listBox));
  }
}
