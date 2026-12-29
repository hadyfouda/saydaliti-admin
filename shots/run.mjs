// real browsers, the real build, a made-up cloud (in memory) and a throwaway key
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium, webkit } from "playwright";
const DIST = process.argv[2], OUT = process.argv[3];
const T = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/json" };
const srv = http.createServer((q, r) => { const u = new URL(q.url, "http://x").pathname; const f = path.join(DIST, u === "/" ? "index.html" : u); if (!fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { "content-type": T[path.extname(f)] || "application/octet-stream" }).end(fs.readFileSync(f)); }).listen(4173);
const SB = "https://jdyjgwotsayajmvnrqip.supabase.co";
const DAY = 864e5;
const cairo = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(d)).replace(/-/g, "");
const plus = (n) => { const t = cairo(Date.now()); return new Date(Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6)) + n * DAY).toISOString().slice(0, 10).replace(/-/g, ""); };
const show = (y) => `${+y.slice(6)}/${+y.slice(4, 6)}/${y.slice(0, 4)}`;
const A = "SAYD-AAAA-1111-0001", B = "SAYD-BBBB-2222-0002", C = "SAYD-CCCC-3333-0003", D = "SAYD-DDDD-4444-0004";
let fails = 0;
const ok = (name, c, x) => { console.log(`${c ? "ok  " : "FAIL"} ${name}${c ? "" : " -> " + JSON.stringify(x)}`); if (!c) fails++; };
let n = 0;
const lic = (hw, plan, expiry, agoMin, x = {}) => ({ id: `id-${++n}`, customer_id: null, hardware_id: hw, device_type: "phone", plan, features: ["base"], tenant_id: null, branch_code: null, ai_monthly_limit: 0, expiry, license_text: "SAYD2.x", fingerprint: String(n).padStart(16, "0"), kid: 2, price: 0, source: "app", issued_at: new Date(Date.now() - agoMin * 6e4).toISOString(), superseded_at: null, cancelled_at: null, ...x });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const USER = { id: "11111111-1111-1111-1111-111111111111", aud: "authenticated", role: "authenticated", email: "test@example.com", factors: [{ id: "f", factor_type: "totp", status: "verified" }], app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const exp = Math.floor(Date.now() / 1000) + 36000;
const SESSION = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER.id, aal: "aal2", role: "authenticated", exp, amr: [] })}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 36000, expires_at: exp, user: USER };

async function open(browser, w, width = 390) {
  const ctx = await browser.newContext({ viewport: { width, height: width > 800 ? 900 : 844 }, deviceScaleFactor: width > 800 ? 1 : 2, locale: "ar-EG", timezoneId: "Africa/Cairo" });
  await ctx.addInitScript((s) => localStorage.setItem("saydaliti-admin-auth", s), JSON.stringify(SESSION));
  await ctx.route(`${SB}/**`, async (route) => {
    const r = route.request(), u = new URL(r.url()), m = r.method();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" };
    const send = (b, status = 200) => route.fulfill({ status, headers, body: JSON.stringify(b) });
    if (m === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (u.pathname === "/auth/v1/user") return send(USER);
    if (u.pathname.endsWith("/rpc/saydaliti_is_admin")) return send(true);
    if (u.pathname.endsWith("/rpc/saydaliti_server_time")) return send(new Date().toISOString());
    if (u.pathname.includes("/rpc/")) return send([]);
    if (u.pathname.endsWith("/saydaliti_customers")) return send([{ id: "c1", name: "صيدلية الأمل (تجربة)", phone: null, tenant_id: null }]);
    if (u.pathname.endsWith("/saydaliti_admin_audit")) { if (m === "POST") { if (w.down) return route.abort(); const a = r.postDataJSON(); if (a.action !== "key_import") w.audit.push(a); return send([], 201); } return send([]); }
    if (u.pathname.endsWith("/saydaliti_licenses")) {
      if (m === "GET") return send([...w.rows].sort((a, b) => (a.issued_at < b.issued_at ? 1 : -1)));
      if (w.down) return route.abort();
      if (m === "POST") { const row = { ...lic("", "", "", 0), ...r.postDataJSON() }; w.rows.push(row); return send([{ id: row.id }], 201); }
      if (m === "PATCH") {
        const body = r.postDataJSON(), q = u.searchParams;
        if (w.noColumn && "cancelled_at" in body) return send({ code: "PGRST204", message: "Could not find the 'cancelled_at' column" }, 400);
        const v = (k, op) => { const x = q.getAll(k).find((y) => y.startsWith(op + ".")); return x === undefined ? undefined : x.slice(op.length + 1); };
        const hit = w.rows.filter((x) => ["id", "fingerprint", "hardware_id"].every((k) => v(k, "eq") === undefined || x[k] === v(k, "eq")) && (v("id", "neq") === undefined || x.id !== v("id", "neq")) && ["superseded_at", "cancelled_at"].every((k) => v(k, "is") === undefined || x[k] === null) && (v("issued_at", "lt") === undefined || x.issued_at < v("issued_at", "lt")));
        hit.forEach((x) => Object.assign(x, body));
        return send(hit.map((x) => ({ id: x.id })));
      }
    }
    return send([]);
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => ok("no page error", false, String(e)));
  await page.goto("http://localhost:4173/#keys");
  await page.setInputFiles('input[type="file"]', "/tmp/LIC-k2.key.json");
  if (!(await page.locator('input[type="password"]').count())) await page.locator("main button").first().click();
  await page.fill('input[type="password"]', "shots-only-passphrase");
  await page.getByRole("button", { name: "افتح", exact: true }).click();
  await page.getByText("🔓 LIC").waitFor({ timeout: 30000 });
  await page.goto("http://localhost:4173/#licenses");
  await page.getByRole("heading", { name: /التراخيص \(/ }).waitFor();
  return { ctx, page };
}
const world = () => ({ audit: [], down: false, noColumn: false, rows: [
  lic(A, "annual", plus(365), 20, { customer_id: "c1" }),
  lic(B, "lifetime", "lifetime", 9000, { device_type: "pc" }),
  lic(C, "annual", plus(120), 300000, { customer_id: "c1", superseded_at: new Date().toISOString() }), lic(C, "annual", plus(485), 60, { customer_id: "c1", features: ["cloud"], tenant_id: "T1", branch_code: "BR-1" }) ] });
const item = (p, hw) => p.locator(".item", { hasText: hw });
const planSel = (p) => p.locator("label.field", { hasText: "المدة" }).locator("select");
const hwIn = (p) => p.locator('input[placeholder="SAYD-XXXX-XXXX-XXXX"]').first();
const box = (p) => p.locator(".end-box");
const issue = (p) => p.getByRole("button", { name: "اعمل الترخيص" });
const shot = async (p, name, loc) => { if (loc) await loc.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" })); await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/${name}.png` }); };

for (const [bn, type] of [["chrome", chromium], ["webkit", webkit]]) {
  const br = await type.launch();
  const S = (name) => `${bn}-${name}`;
  {
    const w = world(); const { page: p, ctx } = await open(br, w);
    ok(`${bn}: the duration opens on nothing`, (await planSel(p).inputValue()) === "");
    await hwIn(p).fill(D); await issue(p).click();
    ok(`${bn}: no duration → nothing made`, w.rows.length === 4 && /اختار المدة/.test(await p.locator("#toast").innerText()));
    await hwIn(p).fill(A);
    await planSel(p).selectOption("trial");
    const t = await box(p).innerText();
    ok(`${bn}: trial on a running year: both ends, nothing picked`, t.includes(show(plus(30))) && t.includes(show(plus(395))) && (await box(p).locator("input:checked").count()) === 0, t);
    await issue(p).click(); await p.waitForTimeout(300);
    ok(`${bn}: pressed without a choice → nothing made`, w.rows.length === 4);
    await p.waitForTimeout(7200);
    await shot(p, S("1-choice"), box(p));
    await box(p).locator("input").first().check();
    ok(`${bn}: «من النهارده» → the end and «أقصر» are shown`, /هينتهي/.test(await box(p).innerText()) && /أقصر/.test(await box(p).innerText()));
    await planSel(p).selectOption("annual");
    ok(`${bn}: a yearly renewal stays added after the old one`, (await box(p).locator("input").nth(1).isChecked()) && (await box(p).innerText()).includes(show(plus(730))));

    // correct
    await item(p, A).getByRole("button", { name: "صحّح المدة" }).click();
    ok(`${bn}: correcting: the duration is asked again`, (await planSel(p).inputValue()) === "" && (await p.locator(".fix-box").isVisible()));
    await planSel(p).selectOption("trial");
    ok(`${bn}: correcting: from today, no question`, (await box(p).innerText()).includes(show(plus(30))) && (await box(p).locator("input").count()) === 0, await box(p).innerText());
    await shot(p, S("2-correct"), p.locator(".fix-box"));
    await shot(p, S("2b-correct-end"), issue(p));
    await issue(p).click();
    await p.locator(".result").waitFor();
    const a = w.rows.filter((x) => x.hardware_id === A);
    ok(`${bn}: the right license is saved from today, the wrong one cancelled, nothing deleted`, a.length === 2 && a[1].plan === "trial" && a[1].expiry === plus(30) && a[1].cancelled_at === null && Boolean(a[0].cancelled_at), a);
    ok(`${bn}: the other devices are not touched`, w.rows.filter((x) => x.hardware_id !== A).every((x) => !x.cancelled_at));
    ok(`${bn}: the log has the issue and the cancel`, w.audit.map((x) => x.action).join() === "license_issue,license_cancel" && w.audit[1].detail.corrected_by === a[1].fingerprint, w.audit);
    ok(`${bn}: the correction is over and the duration is empty again (a second press makes nothing)`, !(await p.locator(".fix-box").isVisible()) && (await planSel(p).inputValue()) === "");
    await shot(p, S("3-done"), p.locator(".result"));
    await item(p, A).locator("summary").click();
    const hist = await item(p, A).innerText();
    ok(`${bn}: the history shows the current one and the cancelled one`, /الحالي/.test(hist) && /ملغي/.test(hist), hist);
    await shot(p, S("4-list"), item(p, A));

    // cancel a wrong renewal → the one before it is back
    await item(p, C).getByRole("button", { name: "إلغي", exact: true }).click();
    const d = await p.locator(".dialog").innerText();
    ok(`${bn}: the cancel screen: what happens, what does not, the end on the device, the cloud`, /اللي هيحصل هنا/.test(d) && /مش هيحصل على الجهاز/.test(d) && d.includes(show(plus(485))) && d.includes(show(plus(120))) && /الأجهزة/.test(d), d);
    await shot(p, S("5-cancel"));
    await p.getByRole("button", { name: "رجوع" }).click();
    ok(`${bn}: «رجوع» cancels nothing`, w.rows.filter((x) => x.hardware_id === C).every((x) => !x.cancelled_at));
    await item(p, C).getByRole("button", { name: "إلغي", exact: true }).click();
    await p.getByRole("button", { name: "إلغي الترخيص" }).click();
    await item(p, C).getByText(`ينتهي ${show(plus(120))}`).first().waitFor();
    ok(`${bn}: only the wrong renewal is cancelled`, w.rows.filter((x) => x.hardware_id === C).map((x) => Boolean(x.cancelled_at)).join() === "false,true");

    // all cancelled → a fresh start
    await item(p, A).getByRole("button", { name: "إلغي", exact: true }).click();
    ok(`${bn}: nothing before it → «يبدأ من النهارده»`, /يبدأ من النهارده/.test(await p.locator(".dialog").innerText()));
    await p.getByRole("button", { name: "إلغي الترخيص" }).click();
    await item(p, A).getByText("مفيش ترخيص حالي").waitFor();
    await item(p, A).getByRole("button", { name: "ترخيص جديد" }).click();
    await planSel(p).selectOption("trial");
    ok(`${bn}: the next one starts today, with no question`, (await box(p).locator("input").count()) === 0 && (await box(p).innerText()).includes(show(plus(30))));

    // lifetime
    await hwIn(p).fill(B); await planSel(p).selectOption("trial");
    const before = w.rows.length;
    await issue(p).click();
    await p.locator(".dialog").waitFor();
    ok(`${bn}: over a lifetime license → asked first`, /مدى الحياة/.test(await p.locator(".dialog").innerText()));
    await p.locator(".dialog .ghost").click(); await p.waitForTimeout(300);
    ok(`${bn}: refused → nothing made`, w.rows.length === before && !w.rows.find((x) => x.hardware_id === B).cancelled_at);
    await ctx.close();
  }
  { // the connection drops while correcting
    const w = world(); const { page: p, ctx } = await open(br, w);
    await item(p, A).getByRole("button", { name: "صحّح المدة" }).click();
    await planSel(p).selectOption("trial"); w.down = true;
    await issue(p).click(); await p.locator(".result").waitFor({ timeout: 60000 });
    ok(`${bn}: offline: both wait on the phone and it says so`, w.rows.length === 4 && /هيتلغي أول ما النت يرجع/.test(await p.locator("main").innerText()));
    w.down = false; await p.goto("http://localhost:4173/#home"); await p.waitForTimeout(2500);
    const a = w.rows.filter((x) => x.hardware_id === A);
    ok(`${bn}: back online: the right one saved, the wrong one cancelled`, a.length === 2 && a[1].expiry === plus(30) && Boolean(a[0].cancelled_at) && !a[1].cancelled_at, a);
    await ctx.close();
  }
  { // the page is published before the column is there
    const w = world(); w.noColumn = true; w.rows.forEach((x) => delete x.cancelled_at); const { page: p, ctx } = await open(br, w);
    await item(p, A).getByRole("button", { name: "إلغي", exact: true }).click();
    await p.getByRole("button", { name: "إلغي الترخيص" }).click(); await p.locator("#toast.error").waitFor();
    ok(`${bn}: without the column: an error, nothing logged, the list still works`, w.audit.length === 0 && (await item(p, A).count()) === 1);
    await ctx.close();
  }
  for (const width of [320, 390, 1280]) {
    const { page: p, ctx } = await open(br, world(), width);
    await item(p, A).getByRole("button", { name: "صحّح المدة" }).click(); await planSel(p).selectOption("trial");
    ok(`${bn} ${width}: nothing wider than the screen`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width === 1280) await shot(p, S("6-desktop"), box(p));
    await ctx.close();
  }
  await br.close();
}
srv.close();
console.log(fails ? `${fails} FAILED` : "ALL OK");
process.exit(fails ? 1 : 0);
