// صيدليتي — what the developer app («الموقع») may change on saydaliti.site, and how it is put on the page. ONE file for
// both sides: edit site/src/site-content.ts; admin_app/src/app/site-content.ts is a copy (node scripts/sync_web_brand.cjs).
//   * The page's own HTML stays the original. The published content holds only the differences, so with no database
//     (or no net) the visitor simply sees the original.
//   * Every value is checked here (known keys, length, file names, phone form) and written with textContent only:
//     nothing typed in the developer app can become markup, a script or a link.
//   * Each field finds its place by a CSS selector that matches exactly one element (tests/site-content.test.ts).

/** line = one line · text = a paragraph · lines = may hold line breaks (a price) · list = one line per item */
export type FieldKind = "line" | "text" | "lines" | "list";
export interface SiteField {
  key: string;
  label: string;
  kind: FieldKind;
  /** no selector: not a text of the original page (offer, numbers) */
  sel?: string;
}
export interface SiteSection {
  id: string;
  title: string;
  /** where the preview opens */
  at: string;
  fields: SiteField[];
}
export type VideoSlot = "tour" | "dawa";
export interface SiteVideo {
  src: string;
  poster: string;
  w: number;
  h: number;
}
export interface SiteContent {
  text: Record<string, string>;
  video: Partial<Record<VideoSlot, SiteVideo>>;
}

const MAX: Record<FieldKind, number> = { line: 160, text: 700, lines: 200, list: 900 };
const f = (key: string, label: string, kind: FieldKind, sel?: string): SiteField => ({ key, label, kind, sel });
const pair = (key: string, title: string, body: string, sel: string, a = "h3", b = "p"): SiteField[] => [
  f(`${key}.title`, title, "line", `${sel} ${a}`),
  f(`${key}.text`, body, "text", `${sel} ${b}`),
];

const PLANS = ["الأساسية", "الذكاء الاصطناعي", "السحابة والفروع", "الفاتورة الإلكترونية"];
const PANELS: [string, string][] = [["sale", "البيع"], ["expiry", "المخزون والصلاحية"], ["ai", "الذكاء الاصطناعي"], ["delivery", "التوصيل"], ["branches", "الفروع"]];
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

export const PRICE_SECTION: SiteSection = {
  id: "prices",
  title: "الأسعار والعرض",
  at: "#plans",
  fields: [
    f("offer.title", "عنوان العرض", "line"),
    f("offer.text", "تفاصيل العرض", "text"),
    ...PLANS.map((name, i) => f(`plan${i + 1}.price`, `سعر «${name}»`, "lines", `.plan-grid .plan:nth-child(${i + 1}) .price`)),
  ],
};

export const CONTACT_SECTION: SiteSection = {
  id: "contact",
  title: "أرقام التواصل",
  at: "#trial",
  fields: [f("contact.wa", "رقم الواتساب", "line"), f("contact.call", "رقم المكالمات", "line")],
};

export const TEXT_SECTIONS: SiteSection[] = [
  {
    id: "hero",
    title: "أول الصفحة",
    at: "#top",
    fields: [
      f("hero.title", "العنوان الكبير", "line", ".hero h1"),
      f("hero.title2", "السطر التاني", "line", ".hero h1 em"),
      f("hero.text", "الكلام تحته", "text", ".hero-text > p"),
      f("hero.pills", "الكلمات الصغيرة", "list", ".hero .pills"),
    ],
  },
  {
    id: "tour",
    title: "كلام فيديو البرنامج",
    at: "#demo",
    fields: [f("tour.title", "العنوان", "line", "#demo-title"), f("tour.text", "الوصف", "text", ".demo .sub")],
  },
  {
    id: "why",
    title: "ليه صيدليتي؟",
    at: ".why",
    fields: [f("why.title", "العنوان", "line", "#why-title"), ...range(4).flatMap((i) => pair(`why${i}`, `كارت ${i}: العنوان`, `كارت ${i}: الكلام`, `.why-grid .card:nth-child(${i})`))],
  },
  {
    id: "features",
    title: "المميزات",
    at: "#features",
    fields: [
      f("features.title", "العنوان", "line", "#features-title"),
      ...PANELS.flatMap(([id, name]) => [
        f(`${id}.title`, `${name}: العنوان`, "line", `#panel-${id} h3`),
        f(`${id}.text`, `${name}: الكلام`, "text", `#panel-${id} .lead`),
        f(`${id}.list`, `${name}: النقط`, "list", `#panel-${id} .checks`),
      ]),
      ...range(6).flatMap((i) => pair(`mini${i}`, `مربع ${i}: العنوان`, `مربع ${i}: الكلام`, `.mini-grid .mini:nth-child(${i})`)),
    ],
  },
  {
    id: "dawa",
    title: "دليل الدواء",
    at: "#dawa",
    fields: [
      f("dawa.chip", "الشريط الصغير", "line", ".dawa .chip"),
      f("dawa.title", "العنوان", "line", "#dawa-title"),
      f("dawa.text", "الكلام", "text", ".dawa .lead"),
      ...range(6).flatMap((i) => pair(`dawa${i}`, `كارت ${i}: العنوان`, `كارت ${i}: الكلام`, `.dawa-cards .mini:nth-child(${i})`)),
      f("dawa.note", "السطر الأخير", "text", ".dawa-note"),
    ],
  },
  {
    id: "move",
    title: "نقل البيانات",
    at: "#move",
    fields: [
      f("move.title", "العنوان", "line", "#move-title"),
      f("move.text", "السطر تحته", "text", ".move .sub"),
      ...range(4).flatMap((i) => pair(`move${i}`, `كارت ${i}: العنوان`, `كارت ${i}: الكلام`, `.move-cards .card:nth-child(${i})`)),
      f("move.steps", "الخطوات", "list", ".move .steps"),
    ],
  },
  {
    id: "plans",
    title: "كلام الباقات",
    at: "#plans",
    fields: [
      f("plans.title", "العنوان", "line", "#plans-title"),
      f("plans.text", "السطر تحته", "text", ".plans .sub"),
      ...PLANS.flatMap((name, i) => [
        f(`plan${i + 1}.title`, `باقة ${i + 1}: الاسم`, "line", `.plan-grid .plan:nth-child(${i + 1}) h3`),
        f(`plan${i + 1}.for`, `«${name}»: لمين`, "line", `.plan-grid .plan:nth-child(${i + 1}) .for`),
        f(`plan${i + 1}.list`, `«${name}»: النقط`, "list", `.plan-grid .plan:nth-child(${i + 1}) .checks`),
      ]),
    ],
  },
  {
    id: "faq",
    title: "الأسئلة الشائعة",
    at: "#faq",
    fields: [
      f("faq.title", "العنوان", "line", "#faq-title"),
      f("faq.text", "السطر تحته", "text", ".faq-side .sub"),
      ...range(6).flatMap((i) => pair(`faq${i}`, `سؤال ${i}`, `إجابة ${i}`, `.faq-list details:nth-child(${i})`, "summary")),
    ],
  },
  {
    id: "trial",
    title: "طلب التجربة",
    at: "#trial",
    fields: [f("trial.title", "العنوان", "line", "#trial-title"), f("trial.text", "الكلام", "text", ".final-text > p")],
  },
];

export const VIDEO_SLOTS: Record<VideoSlot, { title: string; at: string; box: string; shape: "wide" | "tall"; caption: SiteField }> = {
  tour: { title: "فيديو البرنامج", at: "#demo", box: ".demo-video video", shape: "wide", caption: f("tour.caption", "الكلام اللي تحت الفيديو", "text", ".demo-note") },
  dawa: { title: "فيديو دليل الدواء", at: "#dawa", box: ".dawa-phone video", shape: "tall", caption: f("dawa.caption", "الكلام اللي تحت الفيديو", "text", ".dawa-phone figcaption") },
};
export const SLOT_IDS = Object.keys(VIDEO_SLOTS) as VideoSlot[];

export const ALL_FIELDS: SiteField[] = [
  ...PRICE_SECTION.fields,
  ...CONTACT_SECTION.fields,
  ...SLOT_IDS.map((s) => VIDEO_SLOTS[s].caption),
  ...TEXT_SECTIONS.flatMap((s) => s.fields),
];
const BY_KEY = new Map(ALL_FIELDS.map((x) => [x.key, x]));

export const PHONE = /^01[0125]\d{8}$/;
const FILE = /^(tour|dawa)-[0-9a-f-]{36}\.(mp4|jpg)$/;
export const emptyContent = (): SiteContent => ({ text: {}, video: {} });

// control characters and the marks that turn the text's direction around (they can hide what a line really says)
const HIDDEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u202a-\u202e\u2066-\u2069\ufeff]/g;

/** one typed value → what may go on the page ("" = nothing, the original stays) */
export function cleanValue(field: SiteField, raw: unknown): string {
  if (typeof raw !== "string") return "";
  let s = raw.replace(/\r\n?/g, "\n").replace(HIDDEN, " ");
  if (field.key.startsWith("contact.")) {
    s = s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "").replace(/^(00)?20(?=1)/, "0");
    return PHONE.test(s) ? s : "";
  }
  const many = field.kind === "lines" || field.kind === "list";
  s = many
    ? s.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, field.kind === "list" ? 12 : 3).join("\n")
    : s.replace(/\s+/g, " ").trim();
  return s.slice(0, MAX[field.kind]).trim();
}
export const maxLength = (field: SiteField): number => MAX[field.kind];

/** anything from outside (database, preview message, saved draft) → only what is known and well-formed */
export function readContent(raw: unknown): SiteContent {
  const out = emptyContent();
  if (!raw || typeof raw !== "object") return out;
  const { text, video } = raw as { text?: unknown; video?: unknown };
  if (text && typeof text === "object") {
    for (const [key, value] of Object.entries(text)) {
      const field = BY_KEY.get(key);
      const v = field ? cleanValue(field, value) : "";
      if (v) out.text[key] = v;
    }
  }
  if (video && typeof video === "object") {
    for (const slot of SLOT_IDS) {
      const v = (video as Record<string, Partial<SiteVideo> | undefined>)[slot];
      if (!v || typeof v !== "object") continue;
      const okFile = (name: unknown, ext: string) => typeof name === "string" && FILE.test(name) && name.startsWith(`${slot}-`) && name.endsWith(ext);
      const okSize = (n: unknown) => Number.isInteger(n) && (n as number) >= 16 && (n as number) <= 8192;
      if (okFile(v.src, ".mp4") && okFile(v.poster, ".jpg") && okSize(v.w) && okSize(v.h)) out.video[slot] = { src: v.src!, poster: v.poster!, w: v.w!, h: v.h! };
    }
  }
  return out;
}

/** the element's own words: its first piece of text that is not blank (a «قريباً» badge or an icon beside it stays) */
function ownText(el: Element): Text | null {
  for (const n of Array.from(el.childNodes)) if (n.nodeType === 3 && (n.textContent || "").trim()) return n as Text;
  return null;
}

/** the original page → every field's text (what the developer app shows before a change) */
export function readOriginal(doc: Document): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of ALL_FIELDS) {
    const el = field.sel ? doc.querySelector(field.sel) : null;
    if (!el) continue;
    out[field.key] = cleanValue(field, field.kind === "list" ? Array.from(el.children).map((li) => (li.textContent || "").replace(/\s+/g, " ")).join("\n") : ownText(el)?.data);
  }
  const tel = doc.querySelector('.final-text a[href^="tel:"]');
  out["contact.wa"] = out["contact.call"] = cleanValue(BY_KEY.get("contact.call")!, tel?.textContent || "");
  return out;
}

/** puts the content on the page. Text goes in as text; addresses are built here from checked parts. */
export function applyContent(doc: Document, content: SiteContent, mediaBase: string): void {
  for (const [key, value] of Object.entries(content.text)) {
    const field = BY_KEY.get(key);
    const el = field?.sel ? doc.querySelector(field.sel) : null;
    if (!field || !el) continue;
    if (field.kind === "list") {
      el.replaceChildren(...value.split("\n").map((line) => {
        const li = doc.createElement("li");
        li.textContent = line;
        return li;
      }));
      continue;
    }
    const own = ownText(el);
    if (own) own.data = el.childElementCount ? `${value} ` : value;
    else el.prepend(value);
  }
  putOffer(doc, content.text["offer.title"] || "", content.text["offer.text"] || "");
  const call = content.text["contact.call"];
  if (call) {
    for (const a of Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href^="tel:"]'))) {
      a.setAttribute("href", `tel:+2${call}`);
      (a.querySelector("span") || a).textContent = call;
    }
  }
  for (const slot of SLOT_IDS) {
    const v = content.video[slot];
    const el = v ? doc.querySelector<HTMLVideoElement>(VIDEO_SLOTS[slot].box) : null;
    if (v && el && el.paused !== false) putVideo(doc, el, v, mediaBase);
  }
}

function putOffer(doc: Document, title: string, text: string): void {
  doc.querySelector(".plans .offer")?.remove();
  const grid = doc.querySelector(".plans .plan-grid");
  if (!grid || (!title && !text)) return;
  const box = doc.createElement("div");
  box.className = "offer";
  for (const [tag, value] of [["strong", title], ["p", text]] as const) {
    if (!value) continue;
    const el = doc.createElement(tag);
    el.textContent = value;
    box.append(el);
  }
  grid.before(box);
}

function putVideo(doc: Document, el: HTMLVideoElement, v: SiteVideo, mediaBase: string): void {
  const src = `${mediaBase}/${v.src}`;
  el.setAttribute("poster", `${mediaBase}/${v.poster}`);
  el.setAttribute("width", String(v.w));
  el.setAttribute("height", String(v.h));
  const source = doc.createElement("source");
  source.setAttribute("src", src);
  source.setAttribute("type", "video/mp4");
  const link = doc.createElement("a");
  link.setAttribute("href", src);
  link.textContent = "شوف الفيديو";
  el.replaceChildren(source, link);
  if (typeof el.load === "function") el.load(); // preload="none": nothing is downloaded until the visitor presses play
}

/** the preview window ↔ the developer app */
export const PREVIEW_READY = "saydaliti-preview-ready";
export const PREVIEW_CONTENT = "saydaliti-preview-content";
