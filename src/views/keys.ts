// صيدليتي — برنامج المطوّر: import / unlock / lock the LIC + SUP key files.
import { checkTrusted, KeyFileError, parseKeyFile } from "../core/keyfile";
import { audit } from "../app/cloud";
import { isUnlocked, lockAll, unlock } from "../app/session";
import { deleteKey, listKeys, saveKey } from "../app/store";
import { confirmAction, errorText, field, h, toast } from "../app/ui";

const NAMES: Record<string, string> = { LIC: "التراخيص وتذاكر الأجهزة", SUP: "تصاريح الدعم الفني" };

export async function renderKeys(root: HTMLElement, rerender: () => void): Promise<void> {
  const file = h("input", { type: "file", accept: ".json,application/json" });
  root.append(
    h(
      "section",
      { class: "card" },
      h("h2", {}, "المفاتيح على الموبايل ده"),
      h(
        "p",
        { class: "muted" },
        "استورد LIC-k2.key.json و SUP-k2.key.json من فولدر developer_tools\\keys\\signing على اللابتوب (مرة واحدة). الملف بيفضل مشفّر بباسورد المفاتيح، والباسورد مش بيتحفظ في أي مكان."
      ),
      field("ملف مفتاح (.key.json)", file),
      h(
        "button",
        {
          class: "btn",
          onclick: async () => {
            const f = file.files?.[0];
            if (!f) return toast("اختار الملف الأول.", "error");
            if (f.size > 8192) return toast("الملف أكبر من ملف مفتاح.", "error");
            try {
              const rec = parseKeyFile(await f.text());
              checkTrusted(rec);
              await saveKey(rec);
              await audit("key_import", null, { purpose: rec.purpose, kid: rec.kid });
              toast(`اتستورد مفتاح ${NAMES[rec.purpose]} (k${rec.kid}) ✓`, "ok");
              rerender();
            } catch (e) {
              toast(e instanceof KeyFileError ? e.message : errorText(e), "error");
            }
          },
        },
        "استورد"
      )
    )
  );

  const keys = await listKeys();
  const list = h("section", { class: "card" }, h("h3", {}, "المفاتيح المستوردة"));
  if (!keys.length) list.append(h("p", { class: "muted" }, "لسه مفيش مفاتيح."));
  for (const k of keys) {
    let trusted = true;
    let problem = "";
    try {
      checkTrusted(k.record);
    } catch (e) {
      trusted = false;
      problem = errorText(e);
    }
    const purpose = k.record.purpose as "LIC" | "SUP";
    const open = trusted && isUnlocked(purpose);
    const pass = h("input", { type: "password", autocomplete: "off", dir: "ltr", placeholder: "باسورد المفاتيح" });
    const progress = h("progress", { max: 1, value: 0, hidden: true });
    const row = h(
      "div",
      { class: "item" },
      h("div", { class: "row between" }, h("strong", {}, `${NAMES[purpose] ?? purpose} — ${k.id}`), h("span", { class: `pill ${open ? "ok" : trusted ? "" : "bad"}` }, open ? "مفتوح" : trusted ? "مقفول" : "مش موثوق"))
    );
    if (!trusted) row.append(h("p", { class: "error" }, problem));
    if (trusted && !open) {
      const btn = h("button", { class: "btn primary" }, "افتح");
      btn.addEventListener("click", async () => {
        btn.setAttribute("disabled", "");
        progress.hidden = false;
        const t0 = performance.now();
        try {
          await unlock(k.record, pass.value, (f) => (progress.value = f));
          pass.value = "";
          toast(`اتفتح في ${((performance.now() - t0) / 1000).toFixed(1)} ثانية ✓`, "ok");
          rerender();
        } catch (e) {
          toast(e instanceof KeyFileError ? e.message : errorText(e), "error");
        } finally {
          btn.removeAttribute("disabled");
          progress.hidden = true;
        }
      });
      row.append(h("div", { class: "row" }, pass, btn), progress);
    }
    row.append(
      h(
        "button",
        {
          class: "btn ghost small",
          onclick: async () => {
            if (!(await confirmAction("مسح المفتاح من الموبايل", `هيتمسح ${k.id} من الموبايل ده بس (النسخة اللي على اللابتوب والفلاشة زي ما هي).`, "امسح", true))) return;
            await deleteKey(k.id);
            lockAll();
            rerender();
          },
        },
        "امسح من الموبايل"
      )
    );
    list.append(row);
  }
  list.append(h("button", { class: "btn", onclick: () => (lockAll(), rerender()) }, "اقفل كل المفاتيح دلوقتي"));
  list.append(
    h(
      "p",
      { class: "muted small" },
      "لو الموبايل ضاع: على اللابتوب شغّل rotate_keys promote LIC و promote SUP وطلّع إصدار جديد — المفاتيح اللي كانت على الموبايل بتبطل."
    )
  );
  root.append(list);
}
