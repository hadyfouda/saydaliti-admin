// صيدليتي — برنامج المطوّر: sign-in → TOTP (first time: scan the QR) → admin check.
import { enrollTotp, signIn, signOut, verifyTotp, type AuthState } from "../app/cloud";
import { errorText, field, h, toast } from "../app/ui";

export function renderAuth(root: HTMLElement, state: AuthState, done: () => void): void {
  if (state.stage === "signed_out") {
    const email = h("input", { type: "email", autocomplete: "username", required: true, dir: "ltr" });
    const password = h("input", { type: "password", autocomplete: "current-password", required: true, dir: "ltr" });
    const btn = h("button", { class: "btn primary", type: "submit" }, "دخول");
    root.append(
      h(
        "form",
        {
          class: "card narrow",
          onsubmit: async (e: Event) => {
            e.preventDefault();
            btn.setAttribute("disabled", "");
            try {
              await signIn(email.value, password.value);
              password.value = "";
              done();
            } catch (err) {
              toast(errorText(err), "error");
            } finally {
              btn.removeAttribute("disabled");
            }
          },
        },
        h("h2", {}, "دخول المطوّر"),
        h("p", { class: "muted" }, "حساب واحد بس على Supabase، والتسجيل الجديد مقفول."),
        field("الإيميل", email),
        field("الباسورد", password),
        btn
      )
    );
    return;
  }

  if (state.stage === "mfa_enroll") {
    const box = h("div", { class: "card narrow" }, h("h2", {}, "تفعيل كود الدخول (MFA)"), h("p", { class: "muted" }, "بيجهّز…"));
    root.append(box);
    enrollTotp()
      .then(({ factorId, qr, secret }) => {
        const code = h("input", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, dir: "ltr" });
        box.replaceChildren(
          h("h2", {}, "تفعيل كود الدخول (MFA)"),
          h("p", {}, "افتح Google Authenticator أو Microsoft Authenticator وامسح الكود ده، أو اكتب المفتاح بإيدك:"),
          h("img", { class: "qr", src: qr, alt: "QR" }),
          h("code", { class: "secret", dir: "ltr" }, secret),
          field("الكود اللي ظاهر في التطبيق", code),
          h(
            "button",
            {
              class: "btn primary",
              onclick: async () => {
                try {
                  await verifyTotp(factorId, code.value);
                  toast("اتفعّل ✓", "ok");
                  done();
                } catch (err) {
                  toast(errorText(err), "error");
                }
              },
            },
            "تأكيد"
          )
        );
      })
      .catch((err) => box.replaceChildren(h("h2", {}, "تفعيل كود الدخول"), h("p", { class: "error" }, errorText(err))));
    return;
  }

  if (state.stage === "mfa_verify") {
    const code = h("input", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, dir: "ltr", autofocus: true });
    root.append(
      h(
        "form",
        {
          class: "card narrow",
          onsubmit: async (e: Event) => {
            e.preventDefault();
            try {
              await verifyTotp(state.factorId, code.value);
              done();
            } catch (err) {
              toast(errorText(err), "error");
            }
          },
        },
        h("h2", {}, "كود الدخول"),
        field("الكود من تطبيق Authenticator", code),
        h("button", { class: "btn primary", type: "submit" }, "دخول"),
        h("button", { class: "btn ghost", type: "button", onclick: async () => (await signOut(), done()) }, "خروج")
      )
    );
    return;
  }

  if (state.stage === "not_admin") {
    root.append(
      h(
        "div",
        { class: "card narrow" },
        h("h2", {}, "الحساب ده مش حساب المطوّر"),
        h("p", {}, "الحساب لازم يتضاف في جدول saydaliti_admins على Supabase (مرة واحدة)."),
        h("button", { class: "btn", onclick: async () => (await signOut(), done()) }, "خروج")
      )
    );
  }
}
