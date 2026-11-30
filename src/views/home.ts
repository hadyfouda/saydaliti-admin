// صيدليتي — برنامج المطوّر: the first screen — what needs action today (+ the app icon badge).
import { formatYmd, licenseStatus, STATUS_LABELS } from "../core/plans";
import { EXPIRING_SOON_DAYS } from "../config";
import { adminDevices, flushOutbox, listCustomers, listLicenses } from "../app/cloud";
import { isUnlocked } from "../app/session";
import { listOutbox } from "../app/store";
import { errorText, h, whatsappLink } from "../app/ui";
import { currentLicenses, isTrustedKid } from "./licenses";

export function setBadge(n: number): void {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (n > 0) void nav.setAppBadge?.(n);
    else void nav.clearAppBadge?.();
  } catch {
    // not supported on this browser
  }
}

export async function renderHome(root: HTMLElement, cloudReady: boolean, go: (route: string) => void): Promise<void> {
  const keys = h(
    "section",
    { class: "card" },
    h("h2", {}, "المفاتيح"),
    h("p", {}, `التراخيص: ${isUnlocked("LIC") ? "مفتوح ✓" : "مقفول"} — تصاريح الدعم: ${isUnlocked("SUP") ? "مفتوح ✓" : "مقفول"}`),
    h("button", { class: "btn small", onclick: () => go("keys") }, "المفاتيح")
  );
  root.append(keys);
  if (!cloudReady) {
    const pending = (await listOutbox()).length;
    root.append(h("section", { class: "card" }, h("p", { class: "warn" }, `مش داخل على السحابة.${pending ? ` في ${pending} عملية مستنية تتسجّل.` : ""}`)));
    return;
  }
  const box = h("section", { class: "card" }, h("p", { class: "muted" }, "بيحمّل…"));
  root.append(box);
  try {
    const left = await flushOutbox();
    const [customers, licenses, devices] = await Promise.all([listCustomers(), listLicenses(), adminDevices()]);
    const byId = new Map(customers.map((c) => [c.id, c]));
    const nowMs = Date.now();
    const alerts = currentLicenses(licenses)
      .map((l) => ({ l, st: licenseStatus(l.expiry, nowMs, { trusted: isTrustedKid(l.kid), soonDays: EXPIRING_SOON_DAYS }) }))
      .filter(({ st }) => st.status === "expired" || st.status === "expiring_soon" || st.status === "needs_reissue")
      .sort((a, b) => (a.st.daysLeft ?? -9999) - (b.st.daysLeft ?? -9999));
    setBadge(alerts.length);
    const revoked = devices.filter((d) => d.revoked_at).length;
    const aiTotal = devices.reduce((n, d) => n + (Number(d.ai_used) || 0), 0);
    const silent = devices.filter((d) => !d.revoked_at && d.last_seen_at && nowMs - Date.parse(d.last_seen_at) > 7 * 86_400_000).length;
    box.replaceChildren(
      h(
        "div",
        { class: "stats" },
        h("div", { class: "stat" }, h("b", {}, String(customers.length)), "عميل"),
        h("div", { class: "stat" }, h("b", {}, String(devices.length)), "جهاز على السحابة"),
        h("div", { class: `stat ${alerts.length ? "warn" : ""}` }, h("b", {}, String(alerts.length)), "محتاج متابعة"),
        h("div", { class: "stat" }, h("b", {}, String(aiTotal)), "طلب AI الشهر ده"),
        revoked ? h("div", { class: "stat bad" }, h("b", {}, String(revoked)), "جهاز موقوف") : null,
        silent ? h("div", { class: "stat warn" }, h("b", {}, String(silent)), "جهاز ما ظهرش من أسبوع") : null
      ),
      left ? h("p", { class: "warn small" }, `${left} عملية لسه ما اتسجّلتش في السحابة.`) : "",
      h("h3", {}, "تنبيهات الاشتراكات"),
      ...alerts.map(({ l, st }) => {
        const c = byId.get(l.customer_id || "");
        const msg =
          st.status === "expired"
            ? `أهلاً ${c?.pharmacist_name || ""}، اشتراك صيدليتي على الجهاز ${l.hardware_id} انتهى يوم ${formatYmd(l.expiry)}. تحب نجدده؟`
            : st.status === "expiring_soon"
              ? `أهلاً ${c?.pharmacist_name || ""}، اشتراك صيدليتي على الجهاز ${l.hardware_id} هينتهي يوم ${formatYmd(l.expiry)} (باقي ${st.daysLeft} يوم). تحب نجدده؟`
              : `أهلاً ${c?.pharmacist_name || ""}، محتاجين نبعتلك ترخيص صيدليتي جديد للجهاز ${l.hardware_id} (تحديث الأمان v1.20).`;
        return h(
          "div",
          { class: "item" },
          h("div", { class: "row between" }, h("strong", {}, c?.name || l.hardware_id), h("span", { class: `pill ${st.status}` }, STATUS_LABELS[st.status])),
          h("p", { class: "small" }, `${l.hardware_id} — ${formatYmd(l.expiry)}${st.daysLeft !== null ? ` — ${st.daysLeft >= 0 ? `باقي ${st.daysLeft} يوم` : `من ${-st.daysLeft} يوم`}` : ""}`),
          h(
            "div",
            { class: "row" },
            c?.phone ? h("a", { class: "btn small", href: whatsappLink(msg, c.phone), target: "_blank", rel: "noopener noreferrer" }, "ابعتله واتساب") : null,
            h("button", { class: "btn small primary", onclick: () => go(`licenses?hw=${encodeURIComponent(l.hardware_id)}`) }, "جدّد")
          )
        );
      }),
      alerts.length ? "" : h("p", { class: "ok" }, "كل الاشتراكات تمام ✓")
    );
  } catch (e) {
    box.replaceChildren(h("p", { class: "error" }, errorText(e)));
  }
}
