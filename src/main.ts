// صيدليتي — برنامج المطوّر (PWA): shell + routing. Signing works offline; the cloud screens need the developer
// account with MFA.
import "./styles.css";
import { APP_VERSION } from "./config";
import { authState, listAudit, signOut, type AuthState } from "./app/cloud";
import { installAutoLock, lockAll, onLockChange, unlockedPurposes } from "./app/session";
import { brandBlock, errorText, fmtDateTime, h, toast } from "./app/ui";
import { onReminderCount, refreshReminderCount, reminderCount, resetReminderCount } from "./app/reminder-count";
import { installButton, reloadButton } from "./app/install";
import { renderAuth } from "./views/auth";
import { renderCustomers } from "./views/customers";
import { renderDawa } from "./views/dawa";
import { renderDevices } from "./views/devices";
import { renderDownloads } from "./views/downloads";
import { renderHome } from "./views/home";
import { renderKeys } from "./views/keys";
import { renderLeads } from "./views/leads";
import { renderLicenses } from "./views/licenses";
import { renderRxSubs } from "./views/rxsubs";
import { renderSite } from "./views/site";
import { renderSupport } from "./views/support";

const TABS: { id: string; label: string; cloud: boolean }[] = [
  { id: "home", label: "الرئيسية", cloud: false },
  { id: "licenses", label: "التراخيص", cloud: false },
  { id: "support", label: "الدعم", cloud: false },
  { id: "devices", label: "الأجهزة", cloud: true },
  { id: "customers", label: "العملاء", cloud: true },
  { id: "leads", label: "المهتمين", cloud: true },
  { id: "downloads", label: "التحميل", cloud: true },
  { id: "site", label: "الموقع", cloud: true },
  { id: "dawa", label: "دليل الدواء", cloud: true },
  { id: "rxsubs", label: "اشتراكات الروشتة", cloud: true },
  { id: "keys", label: "المفاتيح", cloud: false },
  { id: "log", label: "السجل", cloud: true },
];

let auth: AuthState = { stage: "signed_out" };
const app = document.getElementById("app") as HTMLElement;

function route(): { id: string; params: URLSearchParams } {
  const raw = location.hash.replace(/^#/, "") || "home";
  const [id, query] = raw.split("?");
  return { id: TABS.some((t) => t.id === id) ? id : "home", params: new URLSearchParams(query || "") };
}

function go(r: string): void {
  if (location.hash === `#${r}`) void render();
  else location.hash = r;
}

async function refreshAuth(): Promise<void> {
  try {
    auth = await authState();
  } catch (e) {
    auth = { stage: "signed_out" };
    if (navigator.onLine) toast(errorText(e), "error");
  }
}

/** «الرئيسية» carries the number of pharmacies waiting for a reminder, on every screen. */
function paintReminderCount(): void {
  const link = app.querySelector<HTMLAnchorElement>('nav.tabs a[href="#home"]');
  if (!link) return;
  link.querySelector(".tab-count")?.remove();
  const n = reminderCount();
  if (n) link.append(h("span", { class: "tab-count", "aria-label": `${n} محتاجين متابعة` }, n > 99 ? "99+" : String(n)));
}

async function render(): Promise<void> {
  const { id, params } = route();
  const ready = auth.stage === "ready";
  const open = unlockedPurposes();
  const header = h(
    "header",
    { class: "top" },
    brandBlock("صيدليتي", "برنامج المطوّر"),
    h(
      "div",
      { class: "row" },
      installButton(),
      reloadButton(),
      h("span", { class: `pill ${open.length ? "ok" : ""}`, title: "المفاتيح" }, open.length ? `🔓 ${open.join(" + ")}` : "🔒"),
      open.length ? h("button", { class: "btn small", onclick: () => lockAll() }, "اقفل") : null,
      ready ? h("button", { class: "btn small ghost", onclick: async () => (await signOut(), resetReminderCount(), await refreshAuth(), void render()) }, "خروج") : null
    )
  );
  const nav = h("nav", { class: "tabs" }, ...TABS.map((t) => h("a", { href: `#${t.id}`, class: t.id === id ? "active" : "" }, t.label)));
  const main = h("main", {});
  app.replaceChildren(header, nav, main);
  paintReminderCount();
  if (ready && id !== "home") void refreshReminderCount(); // the home screen counts by itself

  const tab = TABS.find((t) => t.id === id)!;
  if (tab.cloud && !ready) {
    renderAuth(main, auth, async () => {
      await refreshAuth();
      void render();
    });
    return;
  }
  try {
    switch (id) {
      case "home":
        if (!ready && navigator.onLine) {
          renderAuth(main, auth, async () => {
            await refreshAuth();
            void render();
          });
        }
        await renderHome(main, ready, go);
        break;
      case "licenses":
        await renderLicenses(main, ready, { hardwareId: params.get("hw") || undefined, customerId: params.get("customer") || undefined });
        break;
      case "support":
        renderSupport(main);
        break;
      case "devices":
        await renderDevices(main, () => void render());
        break;
      case "customers":
        await renderCustomers(main, () => void render(), (p) => {
          const q = new URLSearchParams();
          if (p.hardwareId) q.set("hw", p.hardwareId);
          if (p.customerId) q.set("customer", p.customerId);
          go(`licenses?${q.toString()}`);
        });
        break;
      case "leads":
        await renderLeads(main, () => void render());
        break;
      case "downloads":
        await renderDownloads(main, () => void render());
        break;
      case "site":
        await renderSite(main, () => void render());
        break;
      case "dawa":
        await renderDawa(main, () => void render());
        break;
      case "rxsubs":
        await renderRxSubs(main, params, () => void render());
        break;
      case "keys":
        await renderKeys(main, () => void render());
        break;
      case "log": {
        const rows = await listAudit(200);
        main.append(
          h(
            "section",
            { class: "card" },
            h("h2", {}, "سجل العمليات"),
            ...rows.map((r) => h("div", { class: "row between small item" }, h("span", {}, fmtDateTime(r.at)), h("strong", {}, r.action), h("span", { dir: "ltr" }, r.hardware_id || ""))),
            rows.length ? null : h("p", { class: "muted" }, "فاضي.")
          )
        );
        break;
      }
    }
  } catch (e) {
    main.append(h("section", { class: "card" }, h("p", { class: "error" }, errorText(e))));
  }
  main.append(h("footer", { class: "muted small" }, `v${APP_VERSION}`));
}

async function start(): Promise<void> {
  installAutoLock();
  onLockChange(() => void render());
  onReminderCount(paintReminderCount);
  window.addEventListener("hashchange", () => void render());
  window.addEventListener("online", async () => (await refreshAuth(), void render()));
  // the app stays open on the phone for days: back to it → today's days and number (the list stays if there is no net)
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState !== "visible" || auth.stage !== "ready") return;
    if ((await refreshReminderCount()) && route().id === "home") void render();
  });
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => undefined);
  }
  await refreshAuth();
  await render();
}

void start();
