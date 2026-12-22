// صيدليتي — برنامج المطوّر: «التحميل» — لينكات التحميل الخاصة (download.saydaliti.site), Dec 22.
// Make a link for one customer (the code is made on this device; only its hash + last 4 are saved), see who opened it
// and what was downloaded, extend it, stop it. No delete: it is the record of who got the program.
import { issueDownloadLink, listDownloadLinks, updateDownloadLink, type DownloadLinkRow } from "../app/cloud";
import { DOWNLOAD_DAYS_DEFAULT, DOWNLOAD_MAX_DEFAULT, downloadCodeHash, downloadLink, downloadMessage, linkLeft, linkState, makeDownloadCode, type LinkState } from "../app/download-rules";
import { confirmAction, copyText, errorText, field, fmtAgo, fmtDateTime, h, modal, toast, whatsappLink } from "../app/ui";
import { PHONE_RE, toEgyptMobile } from "./rxsubs";

const DAY_MS = 86_400_000;
const MAX_LIMIT = 100; // same as the table's check
const DAY_CHOICES = [1, 3, 7, 14, 30] as const;
const STATE_PILL: Record<LinkState, string> = { active: "ok", expired: "bad", used_up: "bad", revoked: "bad" };
const STATE_LABELS: Record<LinkState, string> = { active: "شغّال", expired: "مدته خلصت", used_up: "خلّص عدده", revoked: "متوقف" };
const dayLabel = (d: number) => (d === 1 ? "يوم" : d <= 10 ? `${d} أيام` : `${d} يوم`);

/** Makes the link, saves it, then shows it once with copy + WhatsApp. */
export async function sendDownloadLink(p: { holder: string; phone: string | null; leadId?: string | null; days?: number; max?: number; note?: string | null }): Promise<void> {
  const code = makeDownloadCode();
  const expires = new Date(Date.now() + (p.days ?? DOWNLOAD_DAYS_DEFAULT) * DAY_MS).toISOString();
  await issueDownloadLink({
    code_hash: await downloadCodeHash(code),
    code_hint: code.slice(-4),
    holder: p.holder,
    phone: p.phone,
    lead_id: p.leadId ?? null,
    expires_at: expires,
    max_downloads: p.max ?? DOWNLOAD_MAX_DEFAULT,
    note: p.note ?? null,
  });
  const msg = downloadMessage(code, p.holder, expires);
  await modal(
    "لينك التحميل",
    [
      h("p", {}, `اللينك ده لـ ${p.holder}. ابعته دلوقتي، مش هيظهر تاني (إحنا بنحفظ آخر 4 حروف بس).`),
      h("p", { class: "sub-code", dir: "ltr" }, code),
      h("p", { class: "small muted" }, `شغّال لحد ${fmtDateTime(expires)} · ${p.max ?? DOWNLOAD_MAX_DEFAULT} تحميلات`),
      h(
        "div",
        { class: "row" },
        h("a", { class: "btn primary", href: whatsappLink(msg, p.phone), target: "_blank", rel: "noopener noreferrer" }, "ابعته واتساب"),
        h("button", { class: "btn", onclick: () => void copyText(downloadLink(code)) }, "انسخ اللينك"),
        h("button", { class: "btn", onclick: () => void copyText(msg) }, "انسخ الرسالة")
      ),
    ],
    [{ label: "تمام، بعته", value: true, kind: "primary" }]
  );
}

function newLinkForm(rerender: () => void): HTMLElement {
  const holder = h("input", { maxlength: 80, placeholder: "اسم الصيدلية أو الدكتور" });
  const phone = h("input", { inputmode: "tel", dir: "ltr", maxlength: 20, placeholder: "01XXXXXXXXX" });
  const days = h("select", {}, ...DAY_CHOICES.map((d) => h("option", { value: String(d) }, dayLabel(d))));
  days.value = String(DOWNLOAD_DAYS_DEFAULT);
  const max = h("input", { type: "number", min: 1, max: MAX_LIMIT, value: String(DOWNLOAD_MAX_DEFAULT) });
  const go = h("button", {
    class: "btn primary",
    onclick: async () => {
      const name = holder.value.trim();
      const tel = toEgyptMobile(phone.value);
      const n = Math.floor(Number(max.value));
      if (name.length < 2) return toast("اكتب اسم العميل.", "error");
      if (tel && !PHONE_RE.test(tel)) return toast("الموبايل لازم يكون مصري 11 رقم، زي 01012345678.", "error");
      if (!(n >= 1 && n <= MAX_LIMIT)) return toast(`عدد التحميلات من 1 لـ ${MAX_LIMIT}.`, "error");
      go.disabled = true;
      try {
        await sendDownloadLink({ holder: name, phone: tel || null, days: Number(days.value), max: n });
      } catch (e) {
        go.disabled = false;
        return toast(errorText(e), "error");
      }
      rerender();
    },
  }, "اعمل اللينك");
  return h(
    "section",
    { class: "card" },
    h("h2", {}, "لينك تحميل جديد"),
    h("p", { class: "small muted" }, "للي طلب تجربة من الموقع: زرار «ابعت لينك التحميل» موجود جنب اسمه في ", h("a", { href: "#leads" }, "المهتمين"), "."),
    h("div", { class: "grid2" }, field("العميل", holder), field("الموبايل", phone, "اختياري — عشان زرار الواتساب")),
    h("div", { class: "grid2" }, field("المدة", days), field("عدد التحميلات", max, "ويندوز وأندرويد مع بعض")),
    h("div", { class: "row end" }, go)
  );
}

function linkCard(r: DownloadLinkRow, rerender: () => void): HTMLElement {
  const st = linkState(r, Date.now());
  const save = async (patch: Parameters<typeof updateDownloadLink>[1], done: string) => {
    try {
      await updateDownloadLink(r.id, patch);
      toast(done, "ok");
    } catch (ex) {
      toast(errorText(ex), "error");
    }
    rerender();
  };
  // a week more (from its end while it runs, from now once it ended) and, when nothing is left, the usual number again
  const more = h("button", {
    class: "btn small",
    onclick: async () => {
      const to = new Date(Math.max(Date.parse(r.expires_at) || 0, Date.now()) + DOWNLOAD_DAYS_DEFAULT * DAY_MS).toISOString();
      const max = linkLeft(r) > 0 ? r.max_downloads : Math.min(MAX_LIMIT, r.max_downloads + DOWNLOAD_MAX_DEFAULT);
      if (linkLeft(r) <= 0 && max === r.max_downloads) return toast(`اللينك ده وصل لأقصى عدد (${MAX_LIMIT}). اعمل لينك جديد.`, "error");
      const extra = max > r.max_downloads ? ` ويزيد ${max - r.max_downloads} تحميلات` : "";
      if (await confirmAction("مدّ اللينك", `نفس اللينك هيبقى شغّال لحد ${fmtDateTime(to)}${extra}.`, "مدّ")) await save({ expires_at: to, max_downloads: max }, "اتمدّ ✓");
    },
  }, "مدّ أسبوع");
  const stop = h("button", {
    class: `btn small ${st === "revoked" ? "" : "danger"}`,
    onclick: async () => {
      const back = st === "revoked";
      if (await confirmAction(back ? "رجّع اللينك" : "وقّف اللينك", back ? "اللينك هيشتغل تاني لو مدته وعدده لسه مخلصوش." : "محدش هيقدر يحمّل منه من دلوقتي.", back ? "رجّعه" : "وقّفه", !back)) await save({ revoked_at: back ? null : new Date().toISOString() }, "اتحفظ ✓");
    },
  }, st === "revoked" ? "رجّعه" : "وقّفه");
  const used = r.windows_count + r.android_count;
  return h(
    "div",
    { class: "item" },
    h("div", { class: "row between" }, h("strong", {}, r.holder), h("span", { class: `pill ${STATE_PILL[st]}` }, STATE_LABELS[st])),
    h("p", { class: "small muted" }, h("span", { dir: "ltr" }, `…-${r.code_hint}`), ` · لحد ${fmtDateTime(r.expires_at)}`),
    h(
      "p",
      { class: "small" },
      used
        ? `حمّل ${used} من ${r.max_downloads} (ويندوز ${r.windows_count} · أندرويد ${r.android_count}) · آخر مرة ${fmtAgo(r.last_download_at)}`
        : r.first_opened_at
          ? `فتح اللينك ${fmtAgo(r.first_opened_at)} ولسه ما حمّلش`
          : "لسه ما فتحش اللينك"
    ),
    h("div", { class: "row" }, r.phone ? h("a", { class: "btn small", href: `tel:${r.phone}`, dir: "ltr" }, r.phone) : null, st === "revoked" ? null : more, stop)
  );
}

export async function renderDownloads(main: HTMLElement, rerender: () => void): Promise<void> {
  const rows = await listDownloadLinks();
  const now = Date.now();
  const active = rows.filter((r) => linkState(r, now) === "active").length;
  const got = rows.filter((r) => r.windows_count + r.android_count > 0).length;
  main.append(
    newLinkForm(rerender),
    h(
      "section",
      { class: "card" },
      h("h2", {}, "لينكات التحميل"),
      h(
        "div",
        { class: "stats" },
        h("div", { class: "stat" }, "شغّال", h("b", {}, String(active))),
        h("div", { class: "stat" }, "حمّلوا", h("b", {}, String(got))),
        h("div", { class: "stat" }, "الكل", h("b", {}, String(rows.length)))
      ),
      h("div", { class: "list" }, ...rows.map((r) => linkCard(r, rerender))),
      rows.length ? null : h("p", { class: "muted" }, "لسه مفيش لينكات.")
    )
  );
}
