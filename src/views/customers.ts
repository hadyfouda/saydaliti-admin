// صيدليتي — برنامج المطوّر: customers (pharmacies), their devices / licenses, payments, import + CSV export.
import { toCsv } from "../core/csv";
import { planImport } from "../core/importer";
import { currentLicenses, customerTenant, placeText } from "../core/license-state";
import { FEATURE_LABELS, formatYmd, licenseStatus, STATUS_LABELS } from "../core/plans";
import { END_LABELS, packageStates, planName } from "../core/purchase";
import { soonDaysFor } from "../core/reminders";
import { addPayment, deleteCustomer, deletePayment, listCustomers, listLicenses, listPayments, runImport, saveCustomer, type CustomerRow, type LicenseRow, type PaymentRow } from "../app/cloud";
import { confirmAction, download, errorText, field, h, modal, toast, whatsappLink } from "../app/ui";
import { isTrustedKid } from "./licenses";

function customerForm(c: Partial<CustomerRow>): { el: HTMLElement; read: () => Partial<CustomerRow> & { name: string } } {
  const name = h("input", { value: c.name || "", maxlength: 120, required: true });
  const pharmacist = h("input", { value: c.pharmacist_name || "", maxlength: 120 });
  const phone = h("input", { value: c.phone || "", maxlength: 40, dir: "ltr", inputmode: "tel" });
  const city = h("input", { value: c.city || "", maxlength: 80 });
  const tenant = h("input", { value: c.tenant_id || "", maxlength: 24, dir: "ltr", placeholder: "PHARMA-01" });
  const notes = h("textarea", { rows: 3, maxlength: 2000 }, c.notes || "");
  return {
    el: h("div", {}, field("اسم الصيدلية", name), field("الصيدلي", pharmacist), h("div", { class: "grid2" }, field("التليفون", phone), field("المدينة", city)), field("معرف الصيدلية (للسحابة)", tenant), field("ملاحظات", notes)),
    read: () => ({ id: c.id, name: name.value, pharmacist_name: pharmacist.value, phone: phone.value, city: city.value, tenant_id: tenant.value, notes: notes.value }),
  };
}

/** The end of the license, or of each monthly package of a bought program. */
function endsText(l: LicenseRow): string {
  const parts = packageStates(l, Date.now());
  return parts.length ? parts.map((p) => `${END_LABELS[p.key]} ${formatYmd(p.end)}`).join(" + ") : formatYmd(l.expiry);
}

export async function renderCustomers(root: HTMLElement, rerender: () => void, goIssue: (p: { hardwareId?: string; customerId?: string }) => void): Promise<void> {
  let customers: CustomerRow[] = [];
  let licenses: LicenseRow[] = [];
  let payments: PaymentRow[] = [];
  try {
    [customers, licenses, payments] = await Promise.all([listCustomers(), listLicenses(), listPayments()]);
  } catch (e) {
    root.append(h("section", { class: "card" }, h("p", { class: "error" }, errorText(e))));
    return;
  }
  const latest = currentLicenses(licenses);
  const nowMs = Date.now();

  // ---------------------------------------------------------------- toolbar
  const q = h("input", { type: "search", placeholder: "دوّر بالاسم أو التليفون أو المدينة" });
  root.append(
    h(
      "section",
      { class: "card" },
      h(
        "div",
        { class: "row between" },
        h("h2", {}, `العملاء (${customers.length})`),
        h(
          "button",
          {
            class: "btn primary",
            onclick: async () => {
              const f = customerForm({});
              if ((await modal("عميل جديد", f.el, [{ label: "احفظ", value: true, kind: "primary" }])) !== true) return;
              try {
                const v = f.read();
                if (!v.name.trim()) throw new Error("اسم الصيدلية مطلوب.");
                await saveCustomer(v);
                toast("اتحفظ ✓", "ok");
                rerender();
              } catch (e) {
                toast(errorText(e), "error");
              }
            },
          },
          "+ عميل"
        )
      ),
      q
    )
  );

  // ---------------------------------------------------------------- list
  const list = h("div", { class: "list" });
  const draw = () => {
    const s = q.value.trim().toLowerCase();
    const rows = customers.filter((c) => !s || [c.name, c.phone, c.city, c.pharmacist_name, c.tenant_id].some((x) => String(x || "").toLowerCase().includes(s)));
    list.replaceChildren(
      ...rows.map((c) => {
        const mine = latest.filter((l) => l.customer_id === c.id);
        const paid = payments.filter((p) => p.customer_id === c.id).reduce((n, p) => n + Number(p.amount), 0);
        const statuses = mine.map((l) => licenseStatus(l.expiry, nowMs, { trusted: isTrustedKid(l.kid), soonDays: soonDaysFor(l) }));
        const worst = statuses.find((x) => x.status === "expired") || statuses.find((x) => x.status === "needs_reissue") || statuses.find((x) => x.status === "expiring_soon");
        const details = h("details", {});
        details.append(
          h("summary", {}, h("strong", {}, c.name), " ", worst ? h("span", { class: `pill ${worst.status}` }, STATUS_LABELS[worst.status]) : null, h("span", { class: "muted small" }, ` — ${mine.length} جهاز — مدفوع ${paid.toLocaleString("ar-EG")} ج`)),
          h("p", { class: "small" }, [c.pharmacist_name, c.city].filter(Boolean).join(" — ") || "—"),
          customerTenant(c, licenses) ? h("p", { class: "small" }, "معرف الصيدلية (للسحابة): ", h("strong", { dir: "ltr" }, customerTenant(c, licenses))) : "",
          c.phone ? h("a", { class: "btn small", href: whatsappLink("", c.phone), target: "_blank", rel: "noopener noreferrer" }, `واتساب ${c.phone}`) : "",
          c.notes ? h("p", { class: "muted small" }, c.notes) : "",
          h("h4", {}, "الأجهزة"),
          ...mine.map((l) => {
            const st = licenseStatus(l.expiry, nowMs, { trusted: isTrustedKid(l.kid), soonDays: soonDaysFor(l) });
            return h(
              "div",
              { class: "row between small" },
              h("span", { dir: "ltr" }, l.hardware_id),
              h("span", {}, `${planName(l)} — ${endsText(l)} — ${l.features.map((f) => FEATURE_LABELS[f] || f).join("، ")}`),
              placeText(l) ? h("span", {}, placeText(l)) : null,
              h("span", { class: `pill ${st.status}` }, STATUS_LABELS[st.status]),
              h("button", { class: "btn small", onclick: () => goIssue({ hardwareId: l.hardware_id, customerId: c.id }) }, "جدّد")
            );
          }),
          h("button", { class: "btn small", onclick: () => goIssue({ customerId: c.id }) }, "+ جهاز / ترخيص"),
          h("h4", {}, "المدفوعات"),
          ...payments
            .filter((p) => p.customer_id === c.id)
            .map((p) =>
              h(
                "div",
                { class: "row between small" },
                h("span", {}, `${p.paid_on} — ${Number(p.amount).toLocaleString("ar-EG")} ج ${p.method ? `(${p.method})` : ""} ${p.note || ""}`),
                h(
                  "button",
                  {
                    class: "btn ghost small",
                    onclick: async () => {
                      if (!(await confirmAction("مسح دفعة", `${p.amount} ج يوم ${p.paid_on}`, "امسح", true))) return;
                      try {
                        await deletePayment(p.id);
                        rerender();
                      } catch (e) {
                        toast(errorText(e), "error");
                      }
                    },
                  },
                  "مسح"
                )
              )
            ),
          h(
            "div",
            { class: "row" },
            h(
              "button",
              {
                class: "btn small",
                onclick: async () => {
                  const amount = h("input", { type: "number", min: 0, step: "0.01" });
                  const date = h("input", { type: "date", value: new Date().toISOString().slice(0, 10) });
                  const method = h("input", { maxlength: 40, placeholder: "كاش / فودافون كاش / تحويل" });
                  const note = h("input", { maxlength: 500 });
                  if ((await modal(`دفعة من ${c.name}`, [field("المبلغ (جنيه)", amount), field("التاريخ", date), field("الطريقة", method), field("ملاحظة", note)], [{ label: "سجّل", value: true, kind: "primary" }])) !== true) return;
                  try {
                    await addPayment({ customer_id: c.id, amount: Number(amount.value), paid_on: date.value, method: method.value, note: note.value });
                    toast("اتسجّلت ✓", "ok");
                    rerender();
                  } catch (e) {
                    toast(errorText(e), "error");
                  }
                },
              },
              "+ دفعة"
            ),
            h(
              "button",
              {
                class: "btn small",
                onclick: async () => {
                  const f = customerForm({ ...c, tenant_id: customerTenant(c, licenses) || null });
                  if ((await modal("تعديل العميل", f.el, [{ label: "احفظ", value: true, kind: "primary" }])) !== true) return;
                  try {
                    await saveCustomer(f.read());
                    rerender();
                  } catch (e) {
                    toast(errorText(e), "error");
                  }
                },
              },
              "تعديل"
            ),
            h(
              "button",
              {
                class: "btn ghost small danger",
                onclick: async () => {
                  if (!(await confirmAction("مسح العميل", `${c.name}: المدفوعات بتاعته هتتمسح، والتراخيص بتفضل من غير عميل.`, "امسح", true))) return;
                  try {
                    await deleteCustomer(c.id);
                    rerender();
                  } catch (e) {
                    toast(errorText(e), "error");
                  }
                },
              },
              "مسح العميل"
            )
          )
        );
        return h("div", { class: "item" }, details);
      })
    );
    if (!rows.length) list.append(h("p", { class: "muted" }, "مفيش عملاء."));
  };
  q.addEventListener("input", draw);
  draw();
  root.append(h("section", { class: "card" }, list));

  // ---------------------------------------------------------------- import / export
  const file = h("input", { type: "file", accept: ".json,application/json" });
  root.append(
    h(
      "section",
      { class: "card" },
      h("h3", {}, "استيراد من البرنامج القديم"),
      file,
      h(
        "button",
        {
          class: "btn",
          onclick: async () => {
            const f = file.files?.[0];
            if (!f) return toast("اختار الملف الأول.", "error");
            if (f.size > 5 * 1024 * 1024) return toast("الملف كبير بزيادة.", "error");
            try {
              const plan = await planImport(JSON.parse(await f.text()));
              const ok = await confirmAction(
                "استيراد",
                `${plan.customers.length} عميل، ${plan.licenses.length} ترخيص (${plan.licenses.filter((l) => !l.trusted).length} منهم بالمفتاح القديم ومحتاجين ترخيص جديد)، ${plan.payments.length} دفعة. اتساب ${plan.skipped.length}.`,
                "استورد"
              );
              if (!ok) return;
              const r = await runImport(plan);
              toast(`اتستورد: ${r.customers} عميل، ${r.licenses} ترخيص، ${r.payments} دفعة ✓`, "ok");
              rerender();
            } catch (e) {
              toast(e instanceof SyntaxError ? "الملف مش JSON سليم." : errorText(e), "error");
            }
          },
        },
        "استورد"
      ),
      h("h3", {}, "تصدير"),
      h(
        "button",
        {
          class: "btn",
          onclick: () => {
            const byId = new Map(customers.map((c) => [c.id, c]));
            const rows = latest.map((l) => {
              const c = byId.get(l.customer_id || "");
              const st = licenseStatus(l.expiry, Date.now(), { trusted: isTrustedKid(l.kid), soonDays: soonDaysFor(l) });
              return {
                customer: c?.name || "",
                phone: c?.phone || "",
                city: c?.city || "",
                hardware_id: l.hardware_id,
                plan: planName(l),
                features: l.features.map((f) => FEATURE_LABELS[f] || f).join(" + "),
                expiry: endsText(l),
                status: STATUS_LABELS[st.status],
                days_left: st.daysLeft ?? "",
                tenant: l.tenant_id || "",
                branch: l.branch_code || "",
                paid: payments.filter((p) => p.customer_id === l.customer_id).reduce((n, p) => n + Number(p.amount), 0),
              };
            });
            const csv = toCsv(
              [
                { key: "customer", title: "العميل" },
                { key: "phone", title: "التليفون" },
                { key: "city", title: "المدينة" },
                { key: "hardware_id", title: "كود الجهاز" },
                { key: "plan", title: "المدة" },
                { key: "features", title: "الباقات" },
                { key: "expiry", title: "ينتهي" },
                { key: "status", title: "الحالة" },
                { key: "days_left", title: "الأيام الباقية" },
                { key: "tenant", title: "الصيدلية" },
                { key: "branch", title: "الفرع" },
                { key: "paid", title: "المدفوع" },
              ],
              rows
            );
            download(`saydaliti-customers-${new Date().toISOString().slice(0, 10)}.csv`, csv);
          },
        },
        "نزّل CSV"
      )
    )
  );
}
