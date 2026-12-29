// صيدليتي — برنامج المطوّر: tiny DOM helpers. Text always goes through textContent (never innerHTML), so a
// customer name or a server message can never become markup.

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, "").toLowerCase(), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (k === "value" && "value" in el) (el as HTMLInputElement).value = String(v);
    else if (k === "checked" && "checked" in el) (el as HTMLInputElement).checked = Boolean(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  append(el, ...children);
  return el;
}

export function append(el: Element, ...children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** v1.32: the name «صيدليتي» carries the small «foudio» mark above its last letter, as in the logo (a pharmacy's own name does not). */
function brandName(name: string): HTMLElement {
  if (name !== "صيدليتي") return h("span", { class: "brand-name" }, name);
  return h("span", { class: "brand-name wm" }, name, h("img", { class: "fd", src: "./foudio-white.png", alt: "", width: 43, height: 9, decoding: "async" }));
}

/** v1.31: the header's brand block — logo mark + name + a small second line (text or a live element). */
export function brandBlock(name: string, sub: Node | string): HTMLElement {
  return h(
    "div",
    { class: "brand" },
    h("img", { src: "./logo-mark.png", alt: "", width: 38, height: 38, decoding: "async" }),
    h("span", { class: "brand-text" }, brandName(name), sub instanceof Node ? sub : h("small", {}, sub))
  );
}

let toastTimer: number | undefined;
export function toast(message: string, kind: "ok" | "error" | "info" = "info"): void {
  let box = document.getElementById("toast");
  if (!box) {
    box = h("div", { id: "toast", role: "status", "aria-live": "polite" });
    document.body.append(box);
  }
  box.textContent = message;
  box.className = `toast show ${kind}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => box && (box.className = "toast"), kind === "error" ? 7000 : 3500);
}

/** A modal with buttons; resolves with the chosen value (or null when closed). */
export function modal<T>(title: string, body: Child | Child[], buttons: { label: string; value: T; kind?: "primary" | "danger" }[], closeLabel = "إلغاء"): Promise<T | null> {
  return new Promise((resolve) => {
    const close = (v: T | null) => {
      overlay.remove();
      resolve(v);
    };
    const overlay: HTMLDivElement = h(
      "div",
      { class: "overlay", onclick: (e: Event) => e.target === overlay && close(null) },
      h(
        "div",
        { class: "dialog", role: "dialog", "aria-modal": "true" },
        h("h3", {}, title),
        h("div", { class: "dialog-body" }, ...(Array.isArray(body) ? body : [body])),
        h("div", { class: "row end" }, ...buttons.map((b) => h("button", { class: `btn ${b.kind ?? ""}`, onclick: () => close(b.value) }, b.label)), h("button", { class: "btn ghost", onclick: () => close(null) }, closeLabel))
      )
    );
    document.body.append(overlay);
  });
}

export async function confirmAction(title: string, message: string, label = "تمام", danger = false): Promise<boolean> {
  return (await modal(title, h("p", {}, message), [{ label, value: true, kind: danger ? "danger" : "primary" }])) === true;
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast("اتنسخ ✓", "ok");
  } catch {
    toast("النسخ مش متاح هنا — علّم النص وانسخه بإيدك.", "error");
  }
}

/** WhatsApp share link (opens the app; nothing is sent by this page). */
export function whatsappLink(text: string, phone?: string | null): string {
  const digits = String(phone || "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)) // a number typed with Arabic digits
    .replace(/\D/g, "")
    .replace(/^00/, "");
  const intl = digits.startsWith("0") ? "2" + digits : digits; // Egyptian 01xxxxxxxxx → 201xxxxxxxxx
  return `https://wa.me/${intl.length >= 11 ? intl : ""}?text=${encodeURIComponent(text)}`;
}

export function download(filename: string, content: string, type = "text/csv;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" }).format(d);
}

export function fmtAgo(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return "ولا مرة";
  const ms = nowMs - Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  const min = Math.round(ms / 60000);
  if (min < 2) return "دلوقتي";
  if (min < 60) return `من ${min} دقيقة`;
  const hr = Math.round(min / 60);
  if (hr < 48) return `من ${hr} ساعة`;
  return `من ${Math.round(hr / 24)} يوم`;
}

export function field(label: string, input: HTMLElement, hint?: string): HTMLElement {
  return h("label", { class: "field" }, h("span", { class: "label" }, label), input, hint ? h("small", { class: "hint" }, hint) : null);
}

export function errorText(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message || "حصل خطأ.");
  return String(e || "حصل خطأ.");
}
