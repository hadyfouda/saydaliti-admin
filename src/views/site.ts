// صيدليتي — برنامج المطوّر: «الموقع» (Dec 24) — saydaliti.site without code: the two videos, prices, offer, numbers
// and every text of the page. Changes stay on this device as a draft → «معاينة» shows the real page with them →
// «انشر» makes them live. Every publish is a version, and any of the last ten can be brought back.
import { cleanSiteFiles, listSiteVersions, publishSite, siteFilesExist, siteOriginal, uploadSiteFile, type SiteVersion } from "../app/cloud";
import { ALL_FIELDS, cleanValue, CONTACT_SECTION, emptyContent, maxLength, PREVIEW_CONTENT, PREVIEW_READY, PRICE_SECTION, readContent, SLOT_IDS, TEXT_SECTIONS, VIDEO_SLOTS, type SiteContent, type SiteField, type SiteSection, type VideoSlot } from "../app/site-content";
import { SITE_MEDIA_URL, SITE_URL } from "../config";
import { lookInside } from "../core/mp4";
import { clear, confirmAction, errorText, fmtDateTime, h, modal, toast } from "../app/ui";

const MB = 1024 * 1024;
const MAX_VIDEO = 30 * MB; // same as the bucket
const BIG_VIDEO = 10 * MB;
/** Supabase free plan: 5 GB of downloads from its cache a month, shared with the pharmacies' updates */
const MONTH_MB = 5 * 1024;
const DRAFT_KEY = "saydaliti-admin-site-draft";
const HINTS: Record<string, string> = {
  "offer.title": "العرض ظاهر دلوقتي في أول الصفحة. لما العشرة يكملوا اكتب - بس هنا وانشر عشان يختفي، وشيل سطر العرض من سعر البرنامج.",
  "contact.wa": "كل زراير الواتساب في الموقع.",
  "contact.call": "زرار الاتصال والرقم في آخر الصفحة.",
};

let versions: SiteVersion[] = [];
let original: Record<string, string> = {};
/** what is being edited: the whole content, not only the changes since the last publish */
let draft: SiteContent | null = null;
/** the version the draft started from */
let draftBase = 0;
/** the upload under way: it survives a redraw of the screen (the keys lock by themselves, the tab changes…) */
let upload: { slot: VideoSlot; part: number; stop: AbortController } | null = null;
const opened = new Set<string>();

const live = (): SiteContent => versions[0]?.content ?? emptyContent();
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const copy = (c: SiteContent): SiteContent => readContent(JSON.parse(JSON.stringify(c)));

function saveDraft(): void {
  try {
    if (changes().length) localStorage.setItem(DRAFT_KEY, JSON.stringify({ base: draftBase, content: draft }));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // private window / full: the draft lives until the app is closed
  }
}

function loadDraft(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
    if (saved?.content) {
      draft = readContent(saved.content);
      draftBase = Number(saved.base) || 0;
      return;
    }
  } catch {
    // unreadable: start from what is live
  }
  startFromLive();
}

function startFromLive(): void {
  draft = copy(live());
  draftBase = versions[0]?.id ?? 0;
}

/** names of what differs from the live page */
function changes(from = live(), to = draft ?? live()): string[] {
  const out: string[] = [];
  for (const slot of SLOT_IDS) if (!same(from.video[slot], to.video[slot])) out.push(VIDEO_SLOTS[slot].title);
  const sections = [PRICE_SECTION, CONTACT_SECTION, ...TEXT_SECTIONS];
  for (const field of ALL_FIELDS) {
    if ((from.text[field.key] ?? "") === (to.text[field.key] ?? "")) continue;
    const s = sections.find((x) => x.fields.includes(field));
    out.push(s ? `${s.title}: ${field.label}` : `${SLOT_IDS.map((x) => VIDEO_SLOTS[x]).find((x) => x.caption === field)!.title}: ${field.label}`);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- publish bar
let bar: HTMLElement | null = null;
function paintBar(rerender: () => void): void {
  if (!bar) return;
  const list = changes();
  const last = versions[0];
  clear(bar);
  const row = h(
    "div",
    { class: "row" },
    h("button", { class: "btn small", onclick: () => preview(draft!, "#top") }, "معاينة"),
    h("button", { class: "btn small primary", disabled: !list.length || Boolean(upload), onclick: () => void publish(rerender) }, "انشر على الموقع"),
    list.length
      ? h("button", {
          class: "btn small ghost",
          onclick: async () => {
            if (!(await confirmAction("إلغاء التعديلات", "التعديلات اللي لسه ما اتنشرتش هتتمسح، والموقع هيفضل زي ما هو.", "امسحها", true))) return;
            startFromLive();
            saveDraft();
            rerender();
          },
        }, "الغي التعديلات")
      : null
  );
  bar.append(
    h("p", { class: `small ${list.length ? "warn" : "muted"}` }, upload ? "استنى رفع الفيديو يخلص." : list.length ? `${list.length === 1 ? "تعديل واحد" : `${list.length} تعديلات`} لسه ما اتنشرتش.` : last ? `الموقع عليه آخر نسخة، اتنشرت ${fmtDateTime(last.published_at)}.` : "الموقع على كلامه الأصلي، ومفيش تعديلات."),
    row
  );
  if (list.length && draftBase !== (last?.id ?? 0)) bar.append(h("p", { class: "small error" }, "الموقع اتنشر عليه من جهاز تاني بعد ما بدأت التعديلات دي. لو نشرت، تعديلاتك هي اللي هتفضل."));
}

async function publish(rerender: () => void): Promise<void> {
  const list = changes();
  if (!draft || !list.length) return;
  const okd = await modal(
    "انشر على الموقع",
    [h("p", {}, "الزوار هيشوفوا التعديلات دي على طول:"), h("ul", { class: "facts small" }, ...list.slice(0, 12).map((x) => h("li", {}, x)), list.length > 12 ? h("li", {}, `و${list.length - 12} كمان`) : null)],
    [{ label: "انشر", value: true, kind: "primary" }]
  );
  if (!okd) return;
  await send(draft, list.length > 3 ? `${list.slice(0, 3).join("، ")} و${list.length - 3} كمان` : list.join("، "), "اتنشر ✓", rerender);
}

async function send(content: SiteContent, note: string, done: string, rerender: () => void): Promise<void> {
  try {
    const files = Object.values(content.video).flatMap((x) => [x!.src, x!.poster]);
    if (!(await siteFilesExist(files))) throw new Error("فيديو من التعديلات مش موجود على السحابة. ارفعه تاني وبعدين انشر.");
    await publishSite(content, note);
    versions = await listSiteVersions();
    startFromLive();
    saveDraft();
    toast(done, "ok");
    const used = versions.flatMap((v) => Object.values(v.content.video).flatMap((x) => [x!.src, x!.poster]));
    void cleanSiteFiles(new Set(used)).catch(() => undefined);
  } catch (e) {
    toast(errorText(e), "error");
  }
  rerender();
}

// ---------------------------------------------------------------------------------------------- preview
/** the real page in a frame; it asks for the content when it is ready (site/src/main.ts) */
function preview(content: SiteContent, at: string, label = "معاينة، الزوار لسه مش شايفينها"): void {
  const frame = h("iframe", { class: "site-frame", src: `${SITE_URL}/?preview=1`, title: "معاينة الموقع" });
  const note = h("span", { class: "small" }, "بيفتح…");
  const onMessage = (e: MessageEvent) => {
    if (e.origin !== SITE_URL || e.source !== frame.contentWindow || e.data?.type !== PREVIEW_READY) return;
    window.clearTimeout(slow);
    note.textContent = label;
    frame.contentWindow!.postMessage({ type: PREVIEW_CONTENT, content, at }, SITE_URL);
  };
  const slow = window.setTimeout(() => (note.textContent = "الموقع ما فتحش. اتأكد من النت واقفل وافتح المعاينة تاني."), 15000);
  const close = () => {
    window.clearTimeout(slow);
    window.removeEventListener("message", onMessage);
    box.remove();
  };
  const box = h("div", { class: "site-preview", role: "dialog", "aria-modal": "true", "aria-label": "معاينة الموقع" }, h("div", { class: "row between top" }, note, h("button", { class: "btn small", onclick: close }, "اقفل المعاينة")), frame);
  window.addEventListener("message", onMessage);
  document.body.append(box);
}

// ---------------------------------------------------------------------------------------------- texts
function fieldRow(field: SiteField, onChange: () => void): HTMLElement {
  const base = original[field.key] ?? "";
  const many = field.kind !== "line";
  const phone = field.key.startsWith("contact.");
  const input = many
    ? h("textarea", { rows: field.kind === "text" ? 3 : field.kind === "lines" ? 2 : Math.min(7, base.split("\n").length + 1), maxlength: maxLength(field) }, draft!.text[field.key] ?? base)
    : h("input", { maxlength: phone ? 20 : maxLength(field), value: draft!.text[field.key] ?? base, ...(phone ? { inputmode: "tel", dir: "ltr" } : {}) });
  const back = h("button", { class: "btn small ghost", type: "button" }, "رجّع الأصلي");
  const error = h("small", { class: "error" });
  const paint = () => {
    back.hidden = !base || draft!.text[field.key] === undefined;
  };
  input.addEventListener("input", () => {
    const v = cleanValue(field, input.value);
    error.textContent = phone && input.value.trim() && !v ? "الرقم لازم يكون موبايل مصري 11 رقم. لحد ما يتظبط، الرقم القديم هو اللي هيفضل." : "";
    if (!v || v === base) delete draft!.text[field.key];
    else draft!.text[field.key] = v;
    paint();
    onChange();
  });
  back.addEventListener("click", (e) => {
    e.preventDefault();
    input.value = base;
    delete draft!.text[field.key];
    error.textContent = "";
    paint();
    onChange();
  });
  paint();
  const hint = HINTS[field.key] ?? (field.kind === "list" ? "كل نقطة في سطر." : field.kind === "lines" ? "ينفع سطرين، زي السنة وتحتها الشهر." : "");
  return h("div", { class: "field" }, h("div", { class: "row between" }, h("label", { class: "label", for: `s-${field.key}` }, field.label), back), withId(input, `s-${field.key}`), hint ? h("small", { class: "hint" }, hint) : null, error);
}
function withId<T extends HTMLElement>(el: T, id: string): T {
  el.id = id;
  return el;
}

function sectionCard(s: SiteSection, onChange: () => void): HTMLElement {
  return h(
    "section",
    { class: "card" },
    h("h2", {}, s.title),
    ...s.fields.map((x) => fieldRow(x, onChange)),
    h("div", { class: "row end" }, h("button", { class: "btn small", onclick: () => preview(draft!, s.at) }, "شوفها في الصفحة"))
  );
}

function sectionFold(s: SiteSection, onChange: () => void): HTMLElement {
  const box = h("details", { class: "item", open: opened.has(s.id) }, h("summary", {}, h("strong", {}, s.title)));
  const fill = () => {
    if (box.childElementCount === 1) box.append(h("div", { class: "fold" }, ...s.fields.map((x) => fieldRow(x, onChange)), h("div", { class: "row end" }, h("button", { class: "btn small", onclick: () => preview(draft!, s.at) }, "شوفها في الصفحة"))));
  };
  if (opened.has(s.id)) fill();
  box.addEventListener("toggle", () => {
    if (box.open) (opened.add(s.id), fill());
    else opened.delete(s.id);
  });
  return box;
}

// ---------------------------------------------------------------------------------------------- videos
const mb = (bytes: number) => (bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0);
const once = (el: HTMLElement, type: string, ms: number) =>
  new Promise<void>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error("timeout")), ms);
    el.addEventListener(type, () => (window.clearTimeout(t), resolve()), { once: true });
    el.addEventListener("error", () => (window.clearTimeout(t), reject(new Error("unreadable"))), { once: true });
  });

/** a picture (a video frame or a chosen photo) → a jpeg of at most 1280 px */
async function toJpeg(src: CanvasImageSource, w: number, h0: number): Promise<Blob> {
  const k = Math.min(1, 1280 / Math.max(w, h0));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k);
  c.height = Math.round(h0 * k);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("canvas"))), "image/jpeg", 0.82));
}

/** size + the picture at `second` */
async function videoFrame(file: Blob, second: number): Promise<{ w: number; h: number; length: number; jpeg: Blob }> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  try {
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    const ready = once(v, "loadeddata", 20000);
    v.src = url;
    v.load();
    await ready;
    const seeked = once(v, "seeked", 15000);
    v.currentTime = Math.min(second, Math.max(0, (v.duration || 0) - 0.1));
    await seeked;
    return { w: v.videoWidth, h: v.videoHeight, length: v.duration, jpeg: await toJpeg(v, v.videoWidth, v.videoHeight) };
  } finally {
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  }
}

/** checks the picked file, lets him choose the poster, then uploads both. Nothing changes on the site. */
async function pickVideo(slot: VideoSlot, file: File, rerender: () => void): Promise<void> {
  if (upload) return toast("استنى الفيديو اللي بيترفع دلوقتي.", "error");
  if (file.size > MAX_VIDEO) return toast(`الفيديو ${mb(file.size)} ميجا، والمسموح لحد 30 ميجا. صغّره وارفعه تاني.`, "error");
  toast("بفحص الفيديو…");
  const look = await lookInside(file);
  if (!look.ok) return toast(look.error!, "error");
  let frame: Awaited<ReturnType<typeof videoFrame>>;
  try {
    frame = await videoFrame(file, 1.5);
  } catch {
    return toast("الموبايل مقدرش يفتح الفيديو ده. اتأكد إنه بيشتغل عندك وجرّب تاني.", "error");
  }
  const wide = frame.w >= frame.h;
  const shape = VIDEO_SLOTS[slot].shape;
  let poster = frame.jpeg;
  let posterUrl = URL.createObjectURL(poster);
  const img = h("img", { class: "site-poster", src: posterUrl, alt: "صورة الفيديو" });
  const setPoster = (b: Blob) => {
    URL.revokeObjectURL(posterUrl);
    poster = b;
    img.src = posterUrl = URL.createObjectURL(b);
  };
  const at = h("input", { type: "range", min: 0, max: Math.max(1, Math.floor(frame.length)), step: 0.5, value: 1.5, "aria-label": "اختار اللقطة" });
  at.addEventListener("change", () => void videoFrame(file, Number(at.value)).then((x) => setPoster(x.jpeg)).catch(() => toast("مقدرتش آخد اللقطة دي.", "error")));
  const own = h("input", { type: "file", accept: "image/*", hidden: true });
  own.addEventListener("change", async () => {
    const pic = own.files?.[0];
    if (!pic) return;
    const url = URL.createObjectURL(pic);
    const i = new Image();
    try {
      const loaded = once(i, "load", 15000);
      i.src = url;
      await loaded;
      setPoster(await toJpeg(i, i.naturalWidth, i.naturalHeight));
    } catch {
      toast("مقدرتش أفتح الصورة دي.", "error");
    } finally {
      URL.revokeObjectURL(url);
    }
  });
  const plays = Math.floor(MONTH_MB / (file.size / MB) / 10) * 10;
  const go = await modal(
    VIDEO_SLOTS[slot].title,
    [
      img,
      h("label", { class: "field" }, h("span", { class: "label" }, "الصورة اللي بتظهر قبل التشغيل: حرّك واختار لقطة"), at),
      h("button", { class: "btn small", type: "button", onclick: () => own.click() }, "أو اختار صورة من عندك"),
      own,
      h("p", { class: "small" }, `${mb(file.size)} ميجا · ${look.sound ? "بالصوت" : "من غير صوت"} · ${wide ? "بالعرض" : "بالطول"}`),
      wide !== (shape === "wide") ? h("p", { class: "small warn" }, `المكان ده معمول لفيديو ${shape === "wide" ? "بالعرض" : "بالطول"}، فهيظهر بهوامش.`) : null,
      h("p", { class: `small ${file.size > BIG_VIDEO ? "warn" : "muted"}` }, `بالحجم ده، حوالي ${plays} مشاهدة كاملة في الشهر بتخلّص حد التحميل المجاني، وهو نفس الحد اللي بتنزل منه تحديثات الصيدليات.${file.size > BIG_VIDEO ? " الأحسن تصغّره لأقل من 10 ميجا." : ""}`),
    ],
    [{ label: "ارفع", value: true, kind: "primary" }]
  );
  URL.revokeObjectURL(posterUrl);
  if (!go) return;

  const id = crypto.randomUUID();
  const names = { src: `${slot}-${id}.mp4`, poster: `${slot}-${id}.jpg` };
  upload = { slot, part: 0, stop: new AbortController() };
  rerender();
  try {
    await uploadSiteFile(names.poster, poster, "image/jpeg", () => undefined, upload.stop.signal);
    await uploadSiteFile(names.src, file, "video/mp4", (part) => {
      if (upload) upload.part = part;
      paintUpload();
    }, upload.stop.signal);
    draft!.video[slot] = { ...names, w: frame.w, h: frame.h };
    saveDraft();
    toast("الفيديو اترفع ✓ شوفه في المعاينة، وبعدها انشر.", "ok");
  } catch (e) {
    toast(errorText(e), "error");
  }
  upload = null;
  if (location.hash.startsWith("#site")) rerender();
}

function paintUpload(): void {
  const p = document.querySelector<HTMLProgressElement>("#site-upload progress");
  const t = document.querySelector("#site-upload span");
  if (!p || !t || !upload) return;
  p.value = upload.part;
  t.textContent = upload.part >= 1 ? "بيتحفظ…" : `${Math.round(upload.part * 100)}%`;
}

function videoCard(slot: VideoSlot, onChange: () => void, rerender: () => void): HTMLElement {
  const def = VIDEO_SLOTS[slot];
  const v = draft!.video[slot];
  const pick = h("input", { type: "file", accept: "video/mp4,.mp4", hidden: true });
  pick.addEventListener("change", () => {
    const file = pick.files?.[0];
    pick.value = "";
    if (file) void pickVideo(slot, file, rerender).catch((e) => toast(errorText(e), "error"));
  });
  const busy = upload?.slot === slot;
  return h(
    "div",
    { class: "item" },
    h("div", { class: "row between" }, h("strong", {}, def.title), h("span", { class: `pill ${same(v, live().video[slot]) ? "" : "warn"}` }, same(v, live().video[slot]) ? (v ? "منشور" : "الفيديو الأصلي") : "لسه ما اتنشرش")),
    v ? h("img", { class: "site-poster", src: `${SITE_MEDIA_URL}/${v.poster}`, alt: "صورة الفيديو", loading: "lazy" }) : null,
    busy
      ? h("div", { id: "site-upload" }, h("progress", { max: 1, value: upload!.part }), h("div", { class: "row between small" }, h("span", {}, `${Math.round(upload!.part * 100)}%`), "سيب الصفحة مفتوحة لحد ما يخلص", h("button", { class: "btn small ghost", onclick: () => upload?.stop.abort() }, "الغي الرفع")))
      : h(
          "div",
          { class: "row" },
          h("button", { class: "btn small primary", disabled: Boolean(upload), onclick: () => pick.click() }, v ? "ارفع فيديو تاني" : "ارفع فيديو"),
          h("button", { class: "btn small", onclick: () => preview(draft!, def.at) }, "شوفه في الصفحة"),
          v ? h("button", { class: "btn small ghost", onclick: () => (delete draft!.video[slot], saveDraft(), rerender()) }, "رجّع الأصلي") : null
        ),
    pick,
    fieldRow(def.caption, onChange)
  );
}

// ---------------------------------------------------------------------------------------------- versions
function versionsCard(rerender: () => void): HTMLElement {
  const bring = async (content: SiteContent, when: string) => {
    const lost = changes().length ? "\nالتعديلات اللي لسه ما اتنشرتش هتتمسح." : "";
    if (upload) return toast("استنى رفع الفيديو يخلص.", "error");
    if (await confirmAction("رجوع لنسخة قديمة", `الموقع هيرجع على طول لـ${when}.${lost}`, "رجّعها")) await send(content, `رجوع لـ${when}`, "رجعت ✓", rerender);
  };
  const row = (title: string, note: string | null, content: SiteContent, isLive: boolean, when: string) =>
    h(
      "div",
      { class: "item" },
      h("div", { class: "row between" }, h("strong", {}, title), isLive ? h("span", { class: "pill ok" }, "على الموقع") : null),
      note ? h("p", { class: "small muted" }, note) : null,
      isLive ? null : h("div", { class: "row" }, h("button", { class: "btn small", onclick: () => preview(content, "#top", when) }, "شوفها"), h("button", { class: "btn small", onclick: () => void bring(content, when) }, "ارجع لها"))
    );
  return h(
    "section",
    { class: "card" },
    h("h2", {}, "النسخ اللي اتنشرت"),
    h("p", { class: "small muted" }, "آخر 10 نسخ. فيديو مش مستخدم في أي نسخة منهم بيتمسح من السحابة لوحده."),
    h(
      "div",
      { class: "list" },
      ...versions.map((v, i) => row(fmtDateTime(v.published_at), v.note, v.content, i === 0, `نسخة ${fmtDateTime(v.published_at)}`)),
      row("الموقع الأصلي", "الكلام والفيديوهات اللي في الموقع نفسه من غير أي تعديل من هنا.", emptyContent(), !versions.length, "الموقع الأصلي")
    )
  );
}

export async function renderSite(main: HTMLElement, rerender: () => void): Promise<void> {
  [versions, original] = await Promise.all([listSiteVersions(), siteOriginal()]);
  if (!draft) loadDraft();
  // nothing typed since the draft was taken → follow what is live now (it may have been published from another device)
  const base = versions.find((v) => v.id === draftBase)?.content ?? (draftBase ? null : emptyContent());
  if (base && !changes(base, draft!).length) startFromLive();
  bar = h("section", { class: "card site-bar", "aria-live": "polite" });
  const onChange = () => {
    saveDraft();
    paintBar(rerender);
  };
  paintBar(rerender);
  main.append(
    h("section", { class: "card" }, h("h2", {}, "الفيديوهات"), h("p", { class: "small muted" }, "MP4 لحد 30 ميجا. اللي ترفعه مش بيظهر للزوار غير لما تنشر."), h("div", { class: "list" }, ...SLOT_IDS.map((s) => videoCard(s, onChange, rerender)))),
    sectionCard(PRICE_SECTION, onChange),
    sectionCard(CONTACT_SECTION, onChange),
    h("section", { class: "card" }, h("h2", {}, "كلام الصفحة"), h("p", { class: "small muted" }, "افتح الجزء اللي عايز تعدّله. خانة فاضية معناها الكلام الأصلي."), h("div", { class: "list" }, ...TEXT_SECTIONS.map((s) => sectionFold(s, onChange)))),
    versionsCard(rerender),
    bar // last in the page, and always in reach at the bottom of the screen
  );
}
