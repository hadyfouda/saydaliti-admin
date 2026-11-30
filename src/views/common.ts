// صيدليتي — برنامج المطوّر: shared pieces of the signing screens.
import { checkServerClock } from "../app/cloud";
import { confirmAction, copyText, fmtDateTime, h, whatsappLink } from "../app/ui";

/**
 * Before any signature: the phone clock must match the server (±10 min). Offline, the developer confirms the
 * date and time shown; a clock that the server says is wrong always stops the signature.
 */
export async function ensureClock(): Promise<number> {
  const c = await checkServerClock();
  if (c.ok) return Date.now();
  if (c.skewMs !== null) throw new Error(c.message);
  const now = Date.now();
  const okd = await confirmAction(
    "تأكيد ساعة الموبايل",
    `${c.message}\nالتاريخ والوقت على الموبايل: ${fmtDateTime(new Date(now).toISOString())}. لو مش مظبوطين التوقيع هيطلع بتاريخ غلط.`,
    "مظبوطين، كمّل"
  );
  if (!okd) throw new Error("اتلغى.");
  return Date.now();
}

/** The issued text with copy + WhatsApp buttons. */
export function tokenBox(title: string, token: string, phone?: string | null, extra?: string): HTMLElement {
  const msg = extra ? `${extra}\n\n${token}` : token;
  return h(
    "div",
    { class: "result" },
    h("h3", {}, title),
    h("textarea", { readonly: true, rows: 4, dir: "ltr", class: "token" }, token),
    h(
      "div",
      { class: "row" },
      h("button", { class: "btn primary", onclick: () => copyText(token) }, "انسخ"),
      h("a", { class: "btn", href: whatsappLink(msg, phone), target: "_blank", rel: "noopener noreferrer" }, "ابعته واتساب")
    )
  );
}
