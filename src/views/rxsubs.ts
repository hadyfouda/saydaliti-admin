// صيدليتي — برنامج المطوّر: «اشتراكات الروشتة» — قراءة الروشتة في دليل الدواء (dawa.saydaliti.site), Dec 20.
// Issue a code (made on this device; only its hash + last 4 are saved), see who is active, extend, stop.
// No delete (a sales record). Requests from دليل الدواء arrive in «المهتمين» with the badge «دليل الدواء».
import { issueRxSub, listLeads, listRxSubs, rxSubUsageToday, updateRxSub } from "../app/cloud";
import { addMonths, makeSubCode, RX_SUB_DAILY_DEFAULT, RX_SUB_PLANS, RX_SUB_STATE_LABELS, subCodeHash, subMessage, subState, type RxSubRow, type RxSubState } from "../app/rx-subs";
import { confirmAction, copyText, errorText, field, fmtDateTime, h, modal, toast, whatsappLink } from "../app/ui";

const STATE_PILL: Record<RxSubState, string> = { active: "ok", not_started: "warn", expired: "bad", revoked: "bad" };
export const PHONE_RE = /^01[0125][0-9]{8}$/;

export function toEgyptMobile(v: string): string {
  const d = v.replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/\D/g, "");
  return d.startsWith("20") && d.length === 12 ? "0" + d.slice(2) : d;
}

/** the code, shown once, with copy + WhatsApp */
async function showCode(code: string, holder: string, phone: string | null, expires: string): Promise<void> {
  const msg = subMessage(code, holder, expires);
  await modal(
    "كود الاشتراك",
    [
      h("p", {}, "ابعت الكود ده للصيدلية. مش هيظهر تاني (إحنا بنحفظ آخر 4 حروف بس)."),
      h("p", { class: "sub-code", dir: "ltr" }, code),
      h(
        "div",
        { class: "row" },
        h("button", { class: "btn primary", onclick: () => void copyText(code) }, "انسخ الكود"),
        h("button", { class: "btn", onclick: () => void copyText(msg) }, "انسخ الرسالة"),
        h("a", { class: "btn", href: whatsappLink(msg, phone), target: "_blank", rel: "noopener noreferrer" }, "واتساب")
      ),
    ],
    [{ label: "تمام، بعته", value: true, kind: "primary" }]
  );
}

async function issueForm(prefill: { holder?: string; phone?: string; leadId?: string | null }, rerender: () => void): Promise<HTMLElement> {
  const holder = h("input", { maxlength: 80, placeholder: "اسم الصيدلية أو الدكتور", value: prefill.holder ?? "" });
  const phone = h("input", { inputmode: "tel", dir: "ltr", maxlength: 20, placeholder: "01XXXXXXXXX", value: prefill.phone ?? "" });
  const plan = h("select", {}, ...RX_SUB_PLANS.map((m) => h("option", { value: String(m) }, m === 1 ? "شهر" : m === 12 ? "سنة" : `${m} شهور`)));
  const daily = h("input", { type: "number", min: 1, max: 500, value: String(RX_SUB_DAILY_DEFAULT) });
  const note = h("input", { maxlength: 500, placeholder: "ملاحظة (اتدفع كام، إزاي…)" });
  const leadId = prefill.leadId ?? null;
  const go = h("button", {
    class: "btn primary",
    onclick: async () => {
      const name = holder.value.trim();
      const tel = toEgyptMobile(phone.value);
      const perDay = Math.floor(Number(daily.value));
      if (name.length < 2) return toast("اكتب اسم المشترك.", "error");
      if (tel && !PHONE_RE.test(tel)) return toast("الموبايل لازم يكون مصري 11 رقم، زي 01012345678.", "error");
      if (!(perDay >= 1 && perDay <= 500)) return toast("عدد الروشتات في اليوم من 1 لـ 500.", "error");
      const months = Number(plan.value);
      const expires = addMonths(Date.now(), months).toISOString();
      const code = makeSubCode();
      go.setAttribute("disabled", "");
      try {
        await issueRxSub({ code_hash: await subCodeHash(code), code_hint: code.slice(-4), holder: name, phone: tel || null, lead_id: leadId, expires_at: expires, daily_limit: perDay, note: note.value.trim() || null });
      } catch (e) {
        go.removeAttribute("disabled");
        return toast(errorText(e), "error");
      }
      await showCode(code, name, tel || null, expires);
      if (location.hash.includes("lead=")) location.hash = "rxsubs";
      rerender();
    },
  }, "اعمل الكود");
  return h(
    "section",
    { class: "card" },
    h("h2", {}, leadId ? `اشتراك جديد لـ ${prefill.holder ?? ""}` : "اشتراك جديد"),
    h("div", { class: "grid2" }, field("المشترك", holder), field("الموبايل", phone, "اختياري — عشان زرار الواتساب")),
    h("div", { class: "grid2" }, field("المدة", plan), field("روشتات في اليوم", daily, "الحد اليومي لكل اشتراك")),
    field("ملاحظة", note),
    h("div", { class: "row end" }, go)
  );
}

function subCard(r: RxSubRow, usedToday: number, rerender: () => void): HTMLElement {
  const st = subState(r);
  const extend = h(
    "select",
    {
      "aria-label": "مدّ الاشتراك",
      onchange: async (e: Event) => {
        const m = Number((e.target as HTMLSelectElement).value);
        if (!m) return;
        // from its end if still running, from today if it ended
        const from = Math.max(Date.parse(r.expires_at), Date.now());
        const to = addMonths(from, m).toISOString();
        if (!(await confirmAction("مدّ الاشتراك", `هيبقى شغّال لحد ${fmtDateTime(to)}.`, "مدّ"))) return rerender();
        try {
          await updateRxSub(r.id, { expires_at: to });
          toast("اتمدّ ✓", "ok");
        } catch (ex) {
          toast(errorText(ex), "error");
        }
        rerender();
      },
    },
    h("option", { value: "" }, "مدّ…"),
    ...RX_SUB_PLANS.map((m) => h("option", { value: String(m) }, m === 1 ? "+ شهر" : m === 12 ? "+ سنة" : `+ ${m} شهور`))
  );
  const stop = h(
    "button",
    {
      class: `btn small ${st === "revoked" ? "" : "danger"}`,
      onclick: async () => {
        const back = st === "revoked";
        if (!(await confirmAction(back ? "رجّع الاشتراك" : "وقّف الاشتراك", back ? "الكود هيشتغل تاني." : "الكود هيبطل يقرا روشتات من دلوقتي.", back ? "رجّعه" : "وقّفه", !back))) return;
        try {
          await updateRxSub(r.id, { revoked_at: back ? null : new Date().toISOString() });
          toast("اتحفظ ✓", "ok");
        } catch (ex) {
          toast(errorText(ex), "error");
        }
        rerender();
      },
    },
    st === "revoked" ? "رجّعه" : "وقّفه"
  );
  return h(
    "div",
    { class: "item" },
    h("div", { class: "row between" }, h("strong", {}, r.holder), h("span", { class: `pill ${STATE_PILL[st]}` }, RX_SUB_STATE_LABELS[st])),
    h("p", { class: "small muted" }, h("span", { dir: "ltr" }, `DAWA-…-${r.code_hint}`), ` · لحد ${fmtDateTime(r.expires_at)} · النهارده ${usedToday} من ${r.daily_limit}`),
    r.note ? h("p", { class: "small" }, r.note) : null,
    h("div", { class: "row" }, r.phone ? h("a", { class: "btn small", href: `tel:${r.phone}`, dir: "ltr" }, r.phone) : null, extend, stop)
  );
}

export async function renderRxSubs(main: HTMLElement, params: URLSearchParams, rerender: () => void): Promise<void> {
  const [rows, used] = await Promise.all([listRxSubs(), rxSubUsageToday().catch(() => new Map<string, number>())]);
  const leadId = params.get("lead");
  let prefill: { holder?: string; phone?: string; leadId?: string | null } = {};
  if (leadId) {
    const lead = (await listLeads()).find((l) => l.id === leadId);
    if (lead) prefill = { holder: lead.pharmacy_name, phone: lead.phone, leadId: lead.id };
  }
  const active = rows.filter((r) => subState(r) === "active").length;
  main.append(
    await issueForm(prefill, rerender),
    h(
      "section",
      { class: "card" },
      h("h2", {}, "اشتراكات قراءة الروشتة — دليل الدواء"),
      h("div", { class: "stats" }, h("div", { class: "stat" }, "شغّال", h("b", {}, String(active))), h("div", { class: "stat" }, "الكل", h("b", {}, String(rows.length)))),
      h("div", { class: "list" }, ...rows.map((r) => subCard(r, used.get(r.id) ?? 0, rerender))),
      rows.length ? null : h("p", { class: "muted" }, "لسه مفيش اشتراكات.")
    )
  );
}
