// صيدليتي — زرار «ثبّت» (نفس سلوك دليل الدواء): where the browser can install a site (Chrome / Edge / Samsung on
// Android, desktop Chrome) it opens the browser's own install prompt; where no site can install itself (iPhone / iPad,
// or a browser that gave no prompt) it shows the steps. Hidden once the app runs installed (from its home-screen icon).
import { h } from "./ui";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: string }> };
let installEvent: InstallPrompt | null = null;
let installed = false;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvent = e as InstallPrompt;
});
window.addEventListener("appinstalled", () => {
  installed = true;
  document.querySelectorAll<HTMLElement>(".install").forEach((b) => (b.hidden = true));
});

export function runsInstalled(): boolean {
  return installed || window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** iPhone / iPad (iPadOS says «Macintosh» but has touch). */
function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function steps(): string[] {
  if (isIos()) return ["دوس على زرار المشاركة (المربع اللي طالع منه سهم ⬆️).", "اختار «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).", "دوس «إضافة»."];
  return ["افتح قايمة المتصفح (⋮ فوق أو تحت).", "اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».", "دوس «تثبيت»."];
}

function showSteps(): void {
  const close = () => overlay.remove();
  const overlay: HTMLDivElement = h(
    "div",
    { class: "overlay", onclick: (e: Event) => e.target === overlay && close() },
    h(
      "div",
      { class: "dialog", role: "dialog", "aria-modal": "true", "aria-label": "ثبّت البرنامج" },
      h("h3", {}, "ثبّت صيدليتي المطوّر على الموبايل"),
      h("ol", { class: "install-steps" }, ...steps().map((t) => h("li", {}, t))),
      h("button", { class: "btn primary", onclick: close }, "تمام")
    )
  );
  document.body.append(overlay);
}

async function install(btn: HTMLElement): Promise<void> {
  const ev = installEvent;
  if (!ev) return showSteps();
  installEvent = null; // a prompt can be shown once
  try {
    await ev.prompt();
    if ((await ev.userChoice)?.outcome === "accepted") btn.hidden = true;
  } catch {
    showSteps();
  }
}

/** The header's «ثبّت» button (null when the app already runs installed). */
export function installButton(): HTMLElement | null {
  if (runsInstalled()) return null;
  const btn: HTMLButtonElement = h("button", { class: "btn small install", type: "button", "aria-label": "ثبّت البرنامج على الموبايل", onclick: () => void install(btn) }, "ثبّت");
  return btn;
}
