// صيدليتي — برنامج المطوّر: the first screen — the pharmacies to remind today, then the numbers and the keys.
import { deviceName, lineText, remindedText, reminderDetail, reminderMessage, type ReminderGroup } from "../core/reminders";
import { STATUS_LABELS } from "../core/plans";
import { audit, flushOutbox } from "../app/cloud";
import { loadReminders } from "../app/reminder-count";
import { isUnlocked } from "../app/session";
import { listOutbox } from "../app/store";
import { errorText, h, toast, whatsappLink } from "../app/ui";

/** Two taps on the same button (WhatsApp did not open the first time) = one line in the log. */
const SAME_REMINDER_MS = 10 * 60 * 1000;

function renewRoute(g: ReminderGroup, hardwareId: string): string {
  const q = new URLSearchParams({ hw: hardwareId });
  if (g.customer) q.set("customer", g.customer.id);
  return `licenses?${q.toString()}`;
}

function deviceRow(g: ReminderGroup, i: number, go: (route: string) => void): HTMLElement {
  const l = g.lines[i];
  return h(
    "div",
    { class: "device" },
    h(
      "p",
      { class: "small" },
      `${deviceName(l.deviceType)} `,
      h("span", { dir: "ltr" }, l.hardwareId),
      l.plan === "trial" ? " (تجربة)" : null,
      h("br"),
      lineText(l)
    ),
    h("button", { class: "btn small", onclick: () => go(renewRoute(g, l.hardwareId)) }, "جدّد")
  );
}

function reminderCard(g: ReminderGroup, go: (route: string) => void): HTMLElement {
  const worst = g.lines[0].status;
  const reminded = h("span", { class: "muted small" });
  let lastMs = g.remindedAtMs;
  let missing = g.notReminded;
  const paint = () => {
    reminded.textContent = lastMs === null ? "لسه ما فكّرتوش" : `${remindedText(lastMs, Date.now())}${missing ? ` (من غير ${missing} من الأجهزة)` : ""}`;
  };
  paint();
  const onSend = async () => {
    const nowMs = Date.now();
    if (lastMs !== null && !missing && nowMs - lastMs < SAME_REMINDER_MS) return;
    lastMs = nowMs;
    missing = 0;
    paint();
    try {
      await audit("renewal_reminder", g.lines.length === 1 ? g.lines[0].hardwareId : null, reminderDetail(g));
    } catch (e) {
      toast(`التذكير ما اتسجّلش: ${errorText(e)}`, "error");
    }
  };
  const phone = g.customer?.phone?.trim();
  return h(
    "div",
    { class: "item reminder" },
    h("div", { class: "row between" }, h("strong", {}, g.customer?.name || "جهاز من غير عميل"), h("span", { class: `pill ${worst}` }, STATUS_LABELS[worst])),
    ...g.lines.map((_, i) => deviceRow(g, i, go)),
    phone
      ? h(
          "div",
          { class: "row actions" },
          h("a", { class: "btn small primary", href: whatsappLink(reminderMessage(g), phone), target: "_blank", rel: "noopener noreferrer", onclick: () => void onSend() }, "فكّره واتساب"),
          reminded
        )
      : h("p", { class: "warn small" }, g.customer ? "مفيش رقم تليفون للعميل ده. ضيفه من تبويب «العملاء»." : "الترخيص ده مش مربوط بعميل، فمفيش رقم نبعتله.")
  );
}

export async function renderHome(root: HTMLElement, cloudReady: boolean, go: (route: string) => void): Promise<void> {
  const keys = h(
    "section",
    { class: "card" },
    h("h2", {}, "المفاتيح"),
    h("p", {}, `التراخيص: ${isUnlocked("LIC") ? "مفتوح ✓" : "مقفول"} — تصاريح الدعم: ${isUnlocked("SUP") ? "مفتوح ✓" : "مقفول"}`),
    h("button", { class: "btn small", onclick: () => go("keys") }, "المفاتيح")
  );
  if (!cloudReady) {
    root.append(keys);
    const pending = (await listOutbox()).length;
    root.append(h("section", { class: "card" }, h("p", { class: "warn" }, `مش داخل على السحابة، فتنبيهات الاشتراكات مش ظاهرة.${pending ? ` في ${pending} عملية مستنية تتسجّل.` : ""}`)));
    return;
  }
  const alerts = h("section", { class: "card" }, h("p", { class: "muted" }, "بيحمّل…"));
  const numbers = h("section", { class: "card", hidden: true });
  root.append(alerts, numbers, keys);
  try {
    const left = await flushOutbox();
    const { customers, devices, reminders, nowMs } = await loadReminders();
    const { due, old } = reminders;
    const revoked = devices.filter((d) => d.revoked_at).length;
    const aiTotal = devices.reduce((n, d) => n + (Number(d.ai_used) || 0), 0);
    const silent = devices.filter((d) => !d.revoked_at && d.last_seen_at && nowMs - Date.parse(d.last_seen_at) > 7 * 86_400_000).length;
    alerts.replaceChildren(
      h("h2", {}, due.length ? `تنبيهات الاشتراكات (${due.length})` : "تنبيهات الاشتراكات"),
      ...due.map((g) => reminderCard(g, go)),
      due.length ? "" : h("p", { class: "ok" }, "مفيش حد محتاج تذكير دلوقتي ✓"),
      old.length
        ? h("details", {}, h("summary", {}, `قديم: خلص من أكتر من 30 يوم (${old.length})`), ...old.map((g) => reminderCard(g, go)))
        : ""
    );
    numbers.replaceChildren(
      h(
        "div",
        { class: "stats" },
        h("div", { class: "stat" }, h("b", {}, String(customers.length)), "عميل"),
        h("div", { class: "stat" }, h("b", {}, String(devices.length)), "جهاز على السحابة"),
        h("div", { class: "stat" }, h("b", {}, String(aiTotal)), "طلب AI الشهر ده"),
        revoked ? h("div", { class: "stat bad" }, h("b", {}, String(revoked)), "جهاز موقوف") : null,
        silent ? h("div", { class: "stat warn" }, h("b", {}, String(silent)), "جهاز ما ظهرش من أسبوع") : null
      ),
      left ? h("p", { class: "warn small" }, `${left} عملية لسه ما اتسجّلتش في السحابة.`) : ""
    );
    numbers.hidden = false;
  } catch (e) {
    alerts.replaceChildren(h("h2", {}, "تنبيهات الاشتراكات"), h("p", { class: "error" }, errorText(e)));
  }
}
