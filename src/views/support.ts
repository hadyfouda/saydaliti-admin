// صيدليتي — برنامج المطوّر: support pass (تصريح الدعم الفني): one device, 6 hours, chosen scopes. SUP key.
import { normalizeHardwareId, signSupportPass, SUPPORT_PASS_DURATION_MINUTES, SUPPORT_SCOPE_NAMES, HW_RE, FALLBACK_HARDWARE_ID } from "../core/codec";
import { audit } from "../app/cloud";
import { signingKey } from "../app/session";
import { errorText, field, fmtDateTime, h, toast } from "../app/ui";
import { ensureClock, tokenBox } from "./common";

export const SCOPE_LABELS: Record<string, string> = {
  import: "استيراد من Excel (أصناف، عملاء، موردين، أسعار)",
  diagnostics: "تشخيص + تقرير الدعم",
  repair: "أدوات الإصلاح (المخزون، الموسوعة، فحص القاعدة، نسخة احتياطية)",
  reset_admin_password: "إعادة تعيين باسورد المدير",
  full_view: "عرض كامل (بباسورد المدير من الصيدلية)",
};

export function renderSupport(root: HTMLElement): void {
  const hw = h("input", { dir: "ltr", placeholder: "SAYD-XXXX-XXXX-XXXX", autocomplete: "off" });
  const boxes = SUPPORT_SCOPE_NAMES.map((s) => h("input", { type: "checkbox", value: s, checked: ["import", "diagnostics", "repair"].includes(s) }));
  const note = h("input", { dir: "ltr", maxlength: 24, placeholder: "TICKET-123 (اختياري)" });
  const out = h("div");
  const btn = h("button", { class: "btn primary big" }, "اعمل التصريح");
  btn.addEventListener("click", async () => {
    out.replaceChildren();
    const id = normalizeHardwareId(hw.value);
    if (!HW_RE.test(id) || id === FALLBACK_HARDWARE_ID) return toast("كود الجهاز غير صالح.", "error");
    const scopes = boxes.filter((b) => b.checked).map((b) => b.value);
    if (!scopes.length) return toast("اختار صلاحية واحدة على الأقل.", "error");
    btn.setAttribute("disabled", "");
    try {
      const { kid, key } = signingKey("SUP");
      const issuedAtMs = await ensureClock();
      const token = await signSupportPass({ hardwareId: id, scopes, note: note.value, issuedAtMs }, key, kid);
      const until = new Date(issuedAtMs + SUPPORT_PASS_DURATION_MINUTES * 60000).toISOString();
      await audit("support_pass", id, { scopes, kid, until });
      out.append(tokenBox(`تصريح دعم لـ ${id} — لحد ${fmtDateTime(until)}`, token, null, "تصريح الدعم الفني (6 ساعات): الإعدادات ← الدعم الفني ← الصق التصريح."));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      btn.removeAttribute("disabled");
    }
  });
  root.append(
    h(
      "section",
      { class: "card" },
      h("h2", {}, "تصريح دعم فني"),
      h("p", { class: "muted" }, "صالح 6 ساعات على جهاز واحد بس."),
      field("كود الجهاز", hw),
      h("div", { class: "checks col" }, ...boxes.map((b) => h("label", {}, b, ` ${SCOPE_LABELS[b.value]}`))),
      field("ملاحظة (حروف إنجليزي وأرقام)", note),
      btn,
      out
    )
  );
}
