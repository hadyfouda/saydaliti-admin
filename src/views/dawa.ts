// صيدليتي — برنامج المطوّر: «دليل الدواء» (Dec 21) — كل حاجة عن dawa.saydaliti.site في مكان واحد:
//   1. الأجهزة: كام جهاز فتح الدليل، كام جهاز ثبّته، مين فتحه النهارده / الأسبوع / الشهر، وكل يوم كام جهاز جديد
//      (counts only, dawa_device_stats(); the page sends a random id, the server keeps its hash).
//   2. المهتمين بدليل الدواء: requests sent from the guide itself (source «dawa_rx», a prescription-reading
//      subscription request), with the same card as «المهتمين» + whether a subscription was already issued.
import { dawaDeviceStats, LEAD_STATUSES, LEAD_STATUS_LABELS, listLeads, listRxSubs, type DawaStats, type LeadStatus } from "../app/cloud";
import { leadsCsv } from "../app/leads-csv";
import { subState } from "../app/rx-subs";
import { download, fmtDateTime, h } from "../app/ui";
import { leadCard } from "./leads";

const PLATFORM_LABELS: Record<string, string> = { android: "أندرويد", ios: "آيفون / آيباد", desktop: "كمبيوتر", other: "غير معروف" };

/** "2026-12-21" → "21/12" */
function shortDay(day: string): string {
  const [, m, d] = day.split("-");
  return `${Number(d)}/${Number(m)}`;
}

function stat(label: string, value: number, cls = ""): HTMLElement {
  return h("div", { class: `stat ${cls}` }, label, h("b", {}, String(value)));
}

export function devicesCard(s: DawaStats | null): HTMLElement {
  if (!s) return h("section", { class: "card" }, h("h2", {}, "أجهزة دليل الدواء"), h("p", { class: "muted" }, "مفيش أرقام دلوقتي."));
  const openedOnly = Math.max(s.total - s.installed, 0);
  const days = s.daily.filter((d) => d.new || d.installs);
  return h(
    "section",
    { class: "card" },
    h("h2", {}, "أجهزة دليل الدواء"),
    h(
      "div",
      { class: "stats" },
      stat("كل الأجهزة", s.total),
      stat("ثبّتوه", s.installed),
      stat("فتحوه بس", openedOnly),
      stat("فتحوه النهارده", s.active_today, "warn")
    ),
    h(
      "div",
      { class: "stats" },
      stat("آخر 7 أيام", s.active_7),
      stat("آخر 30 يوم", s.active_30),
      stat("جديد الأسبوع ده", s.new_7),
      stat("رجعوا تاني", s.returning)
    ),
    s.platforms.length
      ? h(
          "div",
          { class: "list" },
          h("h3", {}, "نوع الجهاز"),
          ...s.platforms.map((p) =>
            h("div", { class: "row between small item" }, h("strong", {}, PLATFORM_LABELS[p.platform] ?? p.platform), h("span", {}, `${p.total} جهاز`), h("span", { class: "muted" }, `ثبّته ${p.installed}`))
          )
        )
      : null,
    h(
      "div",
      { class: "list" },
      h("h3", {}, "كل يوم (آخر 14 يوم)"),
      ...days.map((d) => h("div", { class: "row between small item" }, h("strong", {}, shortDay(d.day)), h("span", {}, `${d.new} جهاز جديد`), h("span", { class: "muted" }, `${d.installs} تثبيت`))),
      days.length ? null : h("p", { class: "muted small" }, "لسه مفيش أجهزة اتسجّلت.")
    ),
    h(
      "p",
      { class: "muted small" },
      s.since ? `العدّ شغال من ${fmtDateTime(s.since)}. ` : "العدّ بيبدأ من أول ما النسخة الجديدة من الدليل تنزل. ",
      "«جهاز» = متصفح واحد: الدليل بيبعت رقم عشوائي مرة في اليوم ومرة لما يتثبّت، ومفيش أي بحث أو اسم بيتبعت. على الآيفون الأيقونة اللي على الشاشة بتتعدّ جهاز لوحدها، غير Safari."
    )
  );
}

let filter: LeadStatus | "all" = "all";

export async function renderDawa(main: HTMLElement, rerender: () => void): Promise<void> {
  const [stats, leads, subs] = await Promise.all([dawaDeviceStats(14), listLeads(), listRxSubs()]);
  main.append(devicesCard(stats));

  const rows = leads.filter((r) => r.source === "dawa_rx");
  const withSub = new Set(subs.map((s) => s.lead_id).filter(Boolean));
  const activeSubs = subs.filter((s) => subState(s) === "active").length;
  const shown = filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const count = (st: LeadStatus) => rows.filter((r) => r.status === st).length;
  const chip = (id: LeadStatus | "all", label: string) =>
    h("button", { class: `btn small ${filter === id ? "primary" : ""}`, onclick: () => ((filter = id), rerender()) }, label);
  main.append(
    h(
      "section",
      { class: "card" },
      h("h2", {}, "المهتمين بدليل الدواء"),
      h("p", { class: "small muted" }, "الطلبات اللي اتبعتت من الدليل نفسه (طلب اشتراك قراءة الروشتة). طلبات تجربة صيدليتي في «المهتمين»."),
      h(
        "div",
        { class: "stats" },
        stat("كل الطلبات", rows.length),
        stat("جديد", count("new"), "warn"),
        stat("اتعمل لهم اشتراك", rows.filter((r) => withSub.has(r.id)).length),
        h("a", { class: "stat", href: "#rxsubs" }, "اشتراكات شغالة", h("b", {}, String(activeSubs)))
      ),
      h("div", { class: "row" }, chip("all", `الكل (${rows.length})`), ...LEAD_STATUSES.map((st) => chip(st, `${LEAD_STATUS_LABELS[st]} (${count(st)})`))),
      h(
        "div",
        { class: "row end" },
        h("button", { class: "btn small", onclick: () => download(`dawa-leads-${new Date().toISOString().slice(0, 10)}.csv`, leadsCsv(rows)) }, "تصدير CSV")
      ),
      h("div", { class: "list" }, ...shown.map((r) => leadCard(r, rerender))),
      shown.length ? null : h("p", { class: "muted" }, rows.length ? "مفيش طلبات بالحالة دي." : "لسه محدش طلب من دليل الدواء.")
    )
  );
}
