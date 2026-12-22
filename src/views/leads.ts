// صيدليتي — برنامج المطوّر: «المهتمين» — طلبات التجربة اللي جاية من الموقع التسويقي (saydaliti.site).
// Requests from دليل الدواء (source «dawa_rx») show in the tab «دليل الدواء» instead (Dec 21), with the same card.
// Read + status + a private note; a WhatsApp / call button per request. No delete (a sales record).
import { LEAD_STATUSES, LEAD_STATUS_LABELS, listLeads, updateLead, type LeadRow, type LeadStatus } from "../app/cloud";
import { leadsCsv } from "../app/leads-csv";
import { download, errorText, fmtAgo, fmtDateTime, h, toast, whatsappLink } from "../app/ui";
import { sendDownloadLink } from "./downloads";

const STATUS_PILL: Record<LeadStatus, string> = { new: "warn", contacted: "", trial: "ok", customer: "ok", not_interested: "bad" };
let filter: LeadStatus | "all" = "all";

/** makes the customer's private download link right away (a week, 6 downloads) and shows it once, with WhatsApp */
function downloadButton(r: LeadRow): HTMLButtonElement {
  const b = h("button", {
    class: "btn small",
    onclick: async () => {
      b.disabled = true; // one press = one link
      try {
        await sendDownloadLink({ holder: r.pharmacy_name, phone: r.phone, leadId: r.id });
      } catch (ex) {
        toast(errorText(ex), "error");
      } finally {
        b.disabled = false;
      }
    },
  }, "ابعت لينك التحميل");
  return b;
}

export function leadCard(r: LeadRow, rerender: () => void): HTMLElement {
  const status = h(
    "select",
    {
      "aria-label": "الحالة",
      onchange: async (e: Event) => {
        try {
          await updateLead(r.id, { status: (e.target as HTMLSelectElement).value as LeadStatus });
          toast("اتحفظت ✓", "ok");
          rerender();
        } catch (ex) {
          toast(errorText(ex), "error");
        }
      },
    },
    ...LEAD_STATUSES.map((s) => {
      const o = h("option", { value: s }, LEAD_STATUS_LABELS[s]);
      o.selected = s === r.status;
      return o;
    })
  );
  const note = h("textarea", { rows: 2, maxlength: 1000, placeholder: "ملاحظتك (مش بتظهر لحد)" });
  note.value = r.admin_note ?? "";
  // «دليل الدواء»: a request for a prescription-reading subscription (not a trial of the program)
  const isDawa = r.source === "dawa_rx";
  const hello = isDawa
    ? `أهلاً${r.contact_name ? ` ${r.contact_name}` : ""}، معاك صيدليتي بخصوص طلب اشتراك قراءة الروشتة في دليل الدواء لصيدلية ${r.pharmacy_name}.`
    : `أهلاً${r.contact_name ? ` ${r.contact_name}` : ""}، معاك صيدليتي بخصوص طلب تجربة البرنامج لصيدلية ${r.pharmacy_name}.`;
  return h(
    "div",
    { class: "item" },
    h(
      "div",
      { class: "row between" },
      h("strong", {}, r.pharmacy_name),
      h("span", { class: "row" }, isDawa ? h("span", { class: "pill warn" }, "دليل الدواء") : null, h("span", { class: `pill ${STATUS_PILL[r.status] ?? ""}` }, LEAD_STATUS_LABELS[r.status] ?? r.status))
    ),
    h(
      "p",
      { class: "small muted" },
      [r.contact_name, r.governorate, r.branches].filter(Boolean).join(" — ") || "—",
      " · ",
      h("span", { title: fmtDateTime(r.created_at) }, fmtAgo(r.created_at))
    ),
    r.note ? h("p", { class: "small" }, `«${r.note}»`) : null,
    h(
      "div",
      { class: "row" },
      h("a", { class: "btn small primary", href: whatsappLink(hello, r.phone), target: "_blank", rel: "noopener noreferrer" }, "واتساب"),
      h("a", { class: "btn small", href: `tel:${r.phone}`, dir: "ltr" }, r.phone),
      isDawa ? h("a", { class: "btn small", href: `#rxsubs?lead=${encodeURIComponent(r.id)}` }, "اعمل اشتراك") : downloadButton(r),
      status
    ),
    h("div", { class: "row nowrap" }, note, h("button", {
      class: "btn small",
      onclick: async () => {
        try {
          await updateLead(r.id, { admin_note: note.value });
          toast("اتحفظت ✓", "ok");
        } catch (ex) {
          toast(errorText(ex), "error");
        }
      },
    }, "حفظ"))
  );
}

export async function renderLeads(main: HTMLElement, rerender: () => void): Promise<void> {
  const all = await listLeads();
  const rows = all.filter((r) => r.source !== "dawa_rx");
  const dawa = all.length - rows.length;
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length])) as Record<LeadStatus, number>;
  const shown = filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const chip = (id: LeadStatus | "all", label: string) =>
    h("button", { class: `btn small ${filter === id ? "primary" : ""}`, onclick: () => ((filter = id), rerender()) }, label);
  main.append(
    h(
      "section",
      { class: "card" },
      h("h2", {}, "المهتمين — طلبات التجربة من saydaliti.site"),
      dawa ? h("p", { class: "small muted" }, `طلبات دليل الدواء (${dawa}) في تبويب `, h("a", { href: "#dawa" }, "دليل الدواء"), ".") : null,
      h(
        "div",
        { class: "stats" },
        h("div", { class: "stat warn" }, "جديد", h("b", {}, String(counts.new))),
        h("div", { class: "stat" }, "اتكلمت معاه", h("b", {}, String(counts.contacted))),
        h("div", { class: "stat" }, "بيجرّب", h("b", {}, String(counts.trial))),
        h("div", { class: "stat" }, "اشترى", h("b", {}, String(counts.customer)))
      ),
      h("div", { class: "row" }, chip("all", `الكل (${rows.length})`), ...LEAD_STATUSES.map((s) => chip(s, `${LEAD_STATUS_LABELS[s]} (${counts[s]})`))),
      h(
        "div",
        { class: "row end" },
        h("button", { class: "btn small", onclick: () => download(`saydaliti-leads-${new Date().toISOString().slice(0, 10)}.csv`, leadsCsv(rows)) }, "تصدير CSV")
      ),
      h("div", { class: "list" }, ...shown.map((r) => leadCard(r, rerender))),
      shown.length ? null : h("p", { class: "muted" }, rows.length ? "مفيش طلبات بالحالة دي." : "لسه مفيش طلبات تجربة.")
    )
  );
}
