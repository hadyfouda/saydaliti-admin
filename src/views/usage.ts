// صيدليتي — برنامج المطوّر: «مين شغال؟» — first card of «الأجهزة»: is each licensed copy running, and is it selling?
import { deviceName, dayText } from "../core/reminders";
import { PLAN_LABELS, type Plan } from "../core/plans";
import { usageCounts, usageLines, type UsageLine, type UsageState } from "../core/usage-state";
import { markOwnDevice, type CustomerRow, type DeviceInfo, type LicenseRow, type UsageRow } from "../app/cloud";
import { errorText, fmtAgo, h, toast } from "../app/ui";

const STATE_TEXT: Record<UsageState, { pill: string; label: string; hint: string }> = {
  selling: { pill: "ok", label: "شغال وبيبيع", hint: "" },
  idle: { pill: "warn", label: "مفتوح ومفيش بيع", hint: "البرنامج بيتفتح، بس مفيش ولا فاتورة بيع في آخر 7 أيام." },
  watching: { pill: "ok", label: "جهاز متابعة", hint: "ده جهاز صاحب الصيدلية: بيتابع بس، ومش بيبيع." },
  silent: { pill: "warn", label: "ساكت", hint: "ده مش معناه إنه بطّل يستخدمه: ممكن يكون من غير نت، أو الصيدلية قافلة. لو البرنامج اتنزّل من جديد على الجهاز، افتحله التسجيل عشان الإشارة ترجع." },
  none: { pill: "", label: "لسه ما بعتش", hint: "يا إما نسخته أقدم من الإشارة، يا إما لسه ما فتحش على نت. ده مش معناه إنه مش بيستخدمه." },
  ended: { pill: "bad", label: "ترخيصه خلص", hint: "" },
  stopped: { pill: "bad", label: "موقوف", hint: "إنت موقفه من السحابة، فإشارته مش بتتقبل." },
};

function usageCard(l: UsageLine<LicenseRow>, customer: string | undefined, onReset: (hardwareId: string) => void, rerender: () => void): HTMLElement {
  const t = STATE_TEXT[l.state];
  const u = l.usage;
  const lic = l.license;
  const own = h("button", { class: "btn small" }, l.own ? "ده جهاز صيدلية" : "ده جهازي");
  own.addEventListener("click", async () => {
    own.setAttribute("disabled", "");
    try {
      await markOwnDevice(l.hardwareId, !l.own);
      rerender();
    } catch (e) {
      toast(errorText(e), "error");
      own.removeAttribute("disabled");
    }
  });
  const hint = l.seenByCloudAt ? `ظهر على السحابة ${fmtAgo(l.seenByCloudAt)}، يعني شغال، بس ${u?.signal_at ? "إشارته اليومية ما وصلتش" : "نسخته لسه مش بتبعت عدد الفواتير"}.` : t.hint;
  return h(
    "div",
    { class: "item usage" },
    h("div", { class: "row between" }, h("strong", {}, customer || "من غير عميل"), h("span", { class: `pill ${t.pill}` }, t.label)),
    h("p", { class: "small muted" }, lic ? `${deviceName(lic.device_type)} ` : "جهاز ", h("span", { dir: "ltr", class: "code" }, l.hardwareId)),
    u?.signal_at
      ? h(
          "ul",
          { class: "facts small" },
          h("li", {}, `آخر إشارة: ${fmtAgo(u.signal_at)}`),
          l.state === "watching" ? null : h("li", {}, `فواتير ${l.branchNumber ? "الفرع" : "البيع"} في ${l.state === "silent" ? "الـ7 أيام اللي قبلها" : "آخر 7 أيام"}: `, h("strong", {}, String(u.invoices_7d ?? "—"))),
          h("li", {}, `الإصدار: ${u.app_version || "—"}`)
        )
      : null,
    h(
      "p",
      { class: `small ${l.licenseCancelled ? "warn" : "muted"}` },
      !lic ? "الترخيص مش متسجّل هنا." : l.licenseCancelled ? "ترخيصه ملغي عندك، والنسخة لسه شغالة على الجهاز." : `الترخيص: ${PLAN_LABELS[lic.plan as Plan] || lic.plan}${lic.expiry === "lifetime" ? "" : `، ${l.state === "ended" ? "خلص" : "ينتهي"} ${dayText(lic.expiry)}`}`
    ),
    hint ? h("p", { class: "small" }, hint) : null,
    h("div", { class: "row" }, l.state === "silent" && !l.seenByCloudAt ? h("button", { class: "btn small", onclick: () => onReset(l.hardwareId) }, "افتح التسجيل") : null, own)
  );
}

export function usageSection(
  data: { licenses: LicenseRow[]; customers: CustomerRow[]; devices: DeviceInfo[]; usage: UsageRow[] | null },
  onReset: (hardwareId: string) => void,
  rerender: () => void,
  nowMs = Date.now()
): HTMLElement {
  const names = new Map(data.customers.map((c) => [c.id, c.name]));
  // not read = nothing is known: never shown as «لسه ما بعتش»
  if (data.usage === null) return h("section", { class: "card" }, h("h2", {}, "مين شغال؟"), h("p", { class: "warn" }, "مقدرتش أقرا الإشارات اليومية دلوقتي. حاول تاني بعد شوية."));
  const lines = usageLines({ licenses: data.licenses, devices: data.devices, usage: data.usage, nowMs });
  const n = usageCounts(lines);
  const card = (l: UsageLine<LicenseRow>) => usageCard(l, names.get(l.license?.customer_id || ""), onReset, rerender);
  const theirs = lines.filter((l) => !l.own);
  const mine = lines.filter((l) => l.own);
  const stat = (label: string, value: number, cls = "") => h("div", { class: `stat ${value ? cls : ""}` }, h("b", {}, String(value)), label);
  return h(
    "section",
    { class: "card" },
    h("h2", {}, "مين شغال؟"),
    h("div", { class: "stats" }, stat("شغال وبيبيع", n.selling), stat("مفتوح ومفيش بيع", n.idle, "warn"), stat("ساكت من 3 أيام", n.silent, "warn"), stat("لسه ما بعتش", n.none)),
    h("div", { class: "list" }, ...theirs.map(card)),
    theirs.length ? null : h("p", { class: "muted" }, "مفيش أجهزة صيدليات لسه."),
    mine.length ? h("details", { class: "fold" }, h("summary", {}, `أجهزتي (${mine.length}) — مش محسوبة فوق`), h("div", { class: "list" }, ...mine.map(card))) : null,
    h("p", { class: "muted small" }, "الإشارة بتوصل مرة في اليوم من الجهاز اللي عليه نت. مفيهاش أسماء ولا أصناف ولا مبالغ.")
  );
}
