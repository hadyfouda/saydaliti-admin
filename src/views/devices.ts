// صيدليتي — برنامج المطوّر: which copies are in use (usage.ts), then the cloud devices (key, last seen, last sync, AI this month) + reset / revoke / unrevoke.
// A change is a LIC-signed ticket sent to the `device` Edge Function (no admin write on the devices table).
import { HW_RE, normalizeHardwareId, signTicket, type TicketOp } from "../core/codec";
import { adminAiUsage, adminBranches, adminDevices, adminUsage, audit, listCustomers, listLicenses, sendDeviceTicket, type DeviceInfo } from "../app/cloud";
import { cloudDevices } from "../core/usage-state";
import { signingKey } from "../app/session";
import { confirmAction, errorText, field, fmtAgo, fmtDateTime, h, toast } from "../app/ui";
import { ensureClock } from "./common";
import { usageSection } from "./usage";

const OP_TEXT: Record<TicketOp, { title: string; body: string; done: string; danger: boolean }> = {
  reset: {
    title: "فتح التسجيل 24 ساعة",
    body: "الجهاز ده هيقدر يسجّل مفتاح جديد خلال 24 ساعة (جهاز اتغيّر، ويندوز اتنزل من جديد، أو بيانات البرنامج اتمسحت). المفتاح القديم بيبطل أول ما الجديد يتسجّل.",
    done: "اتفتح التسجيل لمدة 24 ساعة ✓",
    danger: false,
  },
  revoke: {
    title: "إيقاف الجهاز من السحابة",
    body: "الجهاز ده هيتمنع من المزامنة والذكاء الاصطناعي فوراً (البرنامج نفسه بيفضل شغال على الجهاز من غير سحابة).",
    done: "الجهاز اتوقف ✓",
    danger: true,
  },
  unrevoke: {
    title: "تشغيل الجهاز تاني",
    body: "الجهاز هيرجع يقدر يستخدم السحابة.",
    done: "الجهاز رجع يشتغل ✓",
    danger: false,
  },
};

export async function deviceAction(op: TicketOp, hardwareId: string): Promise<boolean> {
  const id = normalizeHardwareId(hardwareId);
  if (!HW_RE.test(id)) {
    toast("كود الجهاز غير صالح.", "error");
    return false;
  }
  const t = OP_TEXT[op];
  if (!(await confirmAction(t.title, `${id}\n\n${t.body}`, "تمام", t.danger))) return false;
  try {
    const { kid, key } = signingKey("LIC");
    const issuedAtMs = await ensureClock();
    const ticket = await signTicket({ op, hardwareId: id, issuedAtMs }, key, kid);
    const res = await sendDeviceTicket(ticket);
    await audit(op === "reset" ? "device_reset" : op === "revoke" ? "device_revoke" : "device_unrevoke", id, { known: res.known, kid });
    toast(res.known ? t.done : `${t.done} (الجهاز لسه ما اتسجّلش — اتحجز مسبقاً)`, "ok");
    return true;
  } catch (e) {
    toast(errorText(e), "error");
    return false;
  }
}

function deviceCard(d: DeviceInfo, rerender: () => void): HTMLElement {
  const revoked = Boolean(d.revoked_at);
  const resetOpen = d.reset_until && Date.parse(d.reset_until) > Date.now();
  const noKey = !d.key_fp;
  const state = revoked ? ["bad", "موقوف"] : noKey ? ["", "لسه ما اتسجّلش"] : resetOpen ? ["warn", "التسجيل مفتوح"] : ["ok", "شغال"];
  const act = (op: TicketOp, label: string, cls = "btn small") =>
    h("button", { class: cls, onclick: async () => (await deviceAction(op, d.hardware_id)) && rerender() }, label);
  return h(
    "div",
    { class: "item" },
    h("div", { class: "row between" }, h("strong", { dir: "ltr" }, d.hardware_id), h("span", { class: `pill ${state[0]}` }, state[1])),
    h(
      "ul",
      { class: "facts small" },
      h("li", {}, `الصيدلية / الفرع: ${d.tenant_id || "—"} / ${d.branch_code || "—"}`),
      h("li", {}, `آخر ظهور: ${fmtAgo(d.last_seen_at)}`),
      h("li", {}, `آخر مزامنة للفرع: ${fmtAgo(d.last_sync_at)}`),
      h("li", {}, `الذكاء الاصطناعي ${d.ai_month}: ${d.ai_used} طلب`),
      h("li", {}, `الإصدار: ${d.app_version || "—"}`),
      h("li", {}, `أول تسجيل: ${fmtDateTime(d.registered_at)}`),
      d.key_fp ? h("li", { dir: "ltr" }, `key ${d.key_fp}`) : null,
      resetOpen ? h("li", {}, `التسجيل مفتوح لحد ${fmtDateTime(d.reset_until)}`) : null
    ),
    h("div", { class: "row" }, revoked ? act("unrevoke", "شغّله تاني") : act("revoke", "أوقفه", "btn small danger"), !revoked ? act("reset", "افتح التسجيل") : null)
  );
}

export async function renderDevices(root: HTMLElement, rerender: () => void): Promise<void> {
  const box = h("section", { class: "card" }, h("h2", {}, "أجهزة السحابة"), h("p", { class: "muted" }, "بيحمّل…"));
  root.append(box);
  try {
    const [all, branches, usage, signals, licenses, customers] = await Promise.all([
      adminDevices(),
      adminBranches(),
      adminAiUsage(),
      adminUsage().catch(() => null), // without the signals the rest of the screen still works
      listLicenses(),
      listCustomers(),
    ]);
    const devices = cloudDevices(all, licenses);
    box.before(usageSection({ licenses, customers, devices: all, usage: signals }, async (id) => (await deviceAction("reset", id)) && rerender(), rerender));
    const q = h("input", { type: "search", placeholder: "دوّر بكود الجهاز أو الصيدلية" });
    const list = h("div", { class: "list" });
    const draw = () => {
      const s = q.value.trim().toUpperCase();
      const rows = devices.filter((d) => !s || d.hardware_id.includes(s) || (d.tenant_id || "").includes(s) || (d.branch_code || "").includes(s));
      list.replaceChildren(...rows.map((d) => deviceCard(d, rerender)));
      if (!rows.length) list.append(h("p", { class: "muted" }, "مفيش أجهزة متسجّلة لسه."));
    };
    q.addEventListener("input", draw);
    draw();
    const manual = h("input", { dir: "ltr", placeholder: "SAYD-XXXX-XXXX-XXXX", autocomplete: "off" });
    box.replaceChildren(
      h("h2", {}, `أجهزة السحابة (${devices.length})`),
      q,
      list,
      h(
        "details",
        {},
        h("summary", {}, "جهاز مش في القايمة؟"),
        field("كود الجهاز", manual),
        h(
          "div",
          { class: "row" },
          h("button", { class: "btn small danger", onclick: async () => (await deviceAction("revoke", manual.value)) && rerender() }, "أوقفه"),
          h("button", { class: "btn small", onclick: async () => (await deviceAction("unrevoke", manual.value)) && rerender() }, "شغّله"),
          h("button", { class: "btn small", onclick: async () => (await deviceAction("reset", manual.value)) && rerender() }, "افتح التسجيل")
        )
      )
    );

    root.append(
      h(
        "section",
        { class: "card" },
        h("h2", {}, `الفروع على السحابة (${branches.length})`),
        ...branches.map((b) =>
          h(
            "div",
            { class: "item" },
            h("strong", {}, `${b.branch_name || b.branch_code} — ${b.tenant_id}/${b.branch_code}`),
            h("p", { class: "small" }, `آخر مزامنة: ${fmtAgo(b.last_sync_at)} — ${b.sync_rows} سجل — إصدار ${b.app_version || "—"} — آخر ملخص ${fmtAgo(b.summary_at)}`)
          )
        ),
        branches.length ? null : h("p", { class: "muted" }, "لسه مفيش فروع بتزامن.")
      ),
      h(
        "section",
        { class: "card" },
        h("h2", {}, `الذكاء الاصطناعي الشهر ده (${usage.reduce((n, u) => n + u.request_count, 0)} طلب)`),
        ...usage.map((u) => h("div", { class: "row between small" }, h("span", { dir: "ltr" }, `${u.hardware_id} (${u.tenant_id || "—"})`), h("strong", {}, String(u.request_count)))),
        usage.length ? null : h("p", { class: "muted" }, "مفيش استهلاك الشهر ده.")
      )
    );
  } catch (e) {
    box.replaceChildren(h("h2", {}, "أجهزة السحابة"), h("p", { class: "error" }, errorText(e)));
  }
}
