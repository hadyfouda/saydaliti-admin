import { chromium, webkit } from "playwright";
import fs from "node:fs"; import path from "node:path";
const A="../admin/", OUT=A+"shots/out/", DEV="https://dev.saydaliti.site", SITE="https://saydaliti.site", SB="https://jdyjgwotsayajmvnrqip.supabase.co";
const T={".html":"text/html",".js":"text/javascript",".css":"text/css",".png":"image/png",".jpg":"image/jpeg",".woff2":"font/woff2",".mp4":"video/mp4",".webmanifest":"application/json"};
let fail=0; const contexts=[]; setTimeout(async()=>{console.log("WATCHDOG 75s"); for(const [n,c] of contexts) for(const [i,p] of c.pages().entries()) await Promise.race([p.screenshot({path:`${OUT}${n}-stuck${i}.png`,timeout:3000}).catch(()=>0),new Promise(r=>setTimeout(r,3000))]); process.exit(1)},75000); const ok=(n,c,d="")=>{ if(!c) fail++; console.log((c?"OK   ":"FAIL ")+n+(c?"":" -> "+JSON.stringify(d))); };
const b64=(o)=>Buffer.from(JSON.stringify(o)).toString("base64url");
const exp=Math.floor(Date.now()/1000)+36000, user={id:"11111111-1111-1111-1111-111111111111",aud:"authenticated",role:"authenticated",email:"test@example.com",factors:[]};
const session={access_token:`${b64({alg:"HS256",typ:"JWT"})}.${b64({sub:user.id,aal:"aal2",amr:[{method:"totp",timestamp:exp}],exp,role:"authenticated"})}.c2lnbmF0dXJl`,refresh_token:"r",token_type:"bearer",expires_in:36000,expires_at:exp,user};
const cors={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"};
function server(){ const s={versions:[],files:new Map(),down:false,uploadFail:false,leads:0,log:[]};
 s.route=async(route)=>{ const r=route.request(),u=new URL(r.url()); const j=(b,st=200)=>route.fulfill({status:st,headers:{...cors,"content-type":"application/json"},body:JSON.stringify(b)});
  if(u.origin===DEV||u.origin===SITE){ let p=u.pathname==="/"?"/index.html":u.pathname; const f=(u.origin===DEV?"../admin/dist":"../site/dist")+p; if(!fs.existsSync(f)) s.log.push("404 "+p); if(!fs.existsSync(f)) return route.fulfill({status:404,body:"no"});
    const body=fs.readFileSync(f); const h={"content-type":T[path.extname(f)]||"application/octet-stream","access-control-allow-origin":"*","accept-ranges":"bytes"}; const m=/bytes=(\d+)-(\d*)/.exec(r.headers().range||""); if(m){const a=+m[1],b=m[2]?+m[2]:body.length-1;return route.fulfill({status:206,headers:{...h,"content-range":`bytes ${a}-${b}/${body.length}`},body:body.subarray(a,b+1)});} return route.fulfill({status:200,headers:h,body}); }
  if(u.origin!==SB){ s.log.push("OUTSIDE "+u.href); return route.abort(); }
  if(r.method()==="OPTIONS") return route.fulfill({status:204,headers:cors});
  if(s.down) return route.abort();
  const p=u.pathname;
  if(p.endsWith("/rpc/saydaliti_site_content")) return j(s.versions[0]?.content??{});
  if(p.endsWith("/rpc/saydaliti_is_admin")) return j(true);
  if(p.endsWith("/saydaliti_site_versions")){ if(r.method()==="POST"){ const b=JSON.parse(r.postData()); s.versions.unshift({id:s.versions.length+1,published_at:new Date().toISOString(),...b}); return route.fulfill({status:201,headers:cors}); } return j(s.versions.slice(0,10)); }
  if(p==="/storage/v1/object/list/site") return j([...s.files.keys()].map(name=>({name,created_at:new Date().toISOString()})));
  if(p.startsWith("/storage/v1/object/public/site/")){ const f=s.files.get(p.split("/").pop()); if(!f) return j({},404); const m=/bytes=(\d+)-(\d*)/.exec(r.headers().range||""); const h={...cors,"content-type":f.type,"accept-ranges":"bytes"}; if(m){const a=+m[1],b=m[2]?+m[2]:f.body.length-1;return route.fulfill({status:206,headers:{...h,"content-range":`bytes ${a}-${b}/${f.body.length}`},body:f.body.subarray(a,b+1)});} return route.fulfill({status:200,headers:h,body:f.body}); }
  if(p.startsWith("/storage/v1/object/site/")){ if(s.uploadFail) return route.abort(); await new Promise(r=>setTimeout(r,1200)); const type=r.headers()["content-type"]; s.files.set(p.split("/").pop(),{type,body:type==="video/mp4"?fs.readFileSync("../admin/shots/good.mp4"):r.postDataBuffer()}); s.log.push(`UP ${type} ${r.postDataBuffer()?.length} ${r.headers()["cache-control"]}`); return j({}); }
  if(p.endsWith("/user")) return j(user);
  if(p.endsWith("/lead")) { s.leads++; return j({ok:true}); }
  return j([]); };
 return s; }
async function run(name,browser,full){
 console.log("==== "+name); const s=server(); const bad=[]; const ok=(n,c,d="")=>{ if(!c) fail++; console.log(name+(c?" OK   ":" FAIL ")+n+(c?"":" -> "+JSON.stringify(d))); };
 const ctx=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,locale:"ar-EG",timezoneId:"Africa/Cairo",serviceWorkers:"block"});
 await ctx.route("**/*",s.route);
 await ctx.addInitScript((x)=>{ if(location.origin==="https://dev.saydaliti.site"&&window.top===window) localStorage.setItem("saydaliti-admin-auth",x); window.__xss=0; },JSON.stringify(session));
 ctx.setDefaultTimeout(10000); contexts.push([name,ctx]); const page=await ctx.newPage(); const watch=(p)=>{ p.on("console",m=>{ if(m.type()==="error") bad.push(m.text().slice(0,220)); }); p.on("pageerror",e=>bad.push("PAGE "+e.message)); }; watch(page);
 const shot=(p,n,o={})=>(console.log(name+" .. "+n),p).screenshot({path:`${OUT}${name}-${n}.png`,...o});
 await page.goto(DEV+"/#site"); await page.waitForSelector(".site-bar",{timeout:20000}).catch(async()=>{ok("tab opens",false,await page.innerText("body"));});
 await shot(page,"01-tab"); await shot(page,"01-tab-full",{fullPage:true});
 ok("shows the original text",(await page.inputValue("#s-plan1\\.price"))==="كلّمنا للسعر");
 ok("publish off with no change",await page.isDisabled("text=انشر على الموقع"));
 await page.fill("#s-offer\\.title","عرض تجريبي للصورة بس"); await page.fill("#s-offer\\.text","ده كلام وهمي عشان نشوف شكل العرض.");
 await page.fill("#s-plan1\\.price","111 جنيه في السنة\nأو 11 جنيه في الشهر"); await page.fill("#s-plan3\\.price","222 جنيه في السنة\nأو 22 جنيه في الشهر");
 await page.fill("#s-contact\\.call","0100"); ok("bad number explained",/11 رقم/.test(await page.innerText("body")));
 await page.fill("#s-contact\\.call","01011111111"); await page.fill("#s-contact\\.wa","٠١٠٢٢٢٢٢٢٢٢");
 await page.click("summary:has-text('أول الصفحة')"); await page.fill("#s-hero\\.text",`<img src=x onerror="window.__xss=1"><script>window.__xss=1</script> كلام تجربة`);
 await page.click("summary:has-text('المميزات')"); await page.fill("#s-sale\\.list","نقطة أولى\nنقطة تانية");
 await page.locator("#s-offer\\.title").scrollIntoViewIfNeeded(); await shot(page,"02-prices");
 await page.reload(); await page.waitForSelector(".site-bar"); ok("draft survives a reload",(await page.inputValue("#s-offer\\.title"))==="عرض تجريبي للصورة بس");
 const input=page.locator("input[type=file][accept*='video']").first();
 await input.setInputFiles("../admin/shots/hevc.mp4"); await page.waitForSelector(".toast.error"); ok("HEVC refused",/HEVC/.test(await page.innerText("#toast")),await page.innerText("#toast"));
 fs.writeFileSync("big.mp4",Buffer.alloc(31*1024*1024)); await input.setInputFiles("big.mp4"); await page.waitForTimeout(500); ok("31 MB refused",/30 ميجا/.test(await page.innerText("#toast")),await page.innerText("#toast"));
 if(full){
  await input.setInputFiles("../admin/shots/good.mp4"); await page.waitForSelector(".dialog",{timeout:30000}); await page.waitForTimeout(400); await shot(page,"03-pick");
  await page.locator("input[type=range]").evaluate(e=>{e.value="4";e.dispatchEvent(new Event("change"))}); await page.waitForTimeout(1200); await shot(page,"03-pick-frame");
  s.uploadFail=true; await page.click(".dialog .btn.primary"); await page.waitForSelector(".toast.error"); ok("net lost during upload explained",/النت قطع/.test(await page.innerText("#toast"))); s.uploadFail=false;
  await input.setInputFiles("../admin/shots/good.mp4"); await page.waitForSelector(".dialog"); await page.click(".dialog .btn.primary"); await page.waitForSelector("#site-upload"); await page.waitForTimeout(1500); await shot(page,"04-uploading");
  await page.waitForSelector(".toast.ok",{timeout:20000}); ok("video + poster stored",s.files.size===2,s.log); console.log(s.log.join("\n"));
  await page.locator(".site-poster").first().scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await shot(page,"05-uploaded");
 }
 await page.locator(".site-bar >> text=معاينة").click(); const fr=page.frameLocator(".site-frame"); await fr.locator(".offer").waitFor({timeout:20000}); await page.waitForTimeout(800); await shot(page,"06-preview-top");
 ok("preview shows the draft",/111 جنيه/.test(await fr.locator(".plans").innerText())); 
 await fr.locator(".offer").scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await shot(page,"07-preview-plans");
 await page.click("text=اقفل المعاينة"); ok("nothing published by a preview",s.versions.length===0);
 await page.click("text=انشر على الموقع"); await page.waitForSelector(".dialog"); await shot(page,"08-publish"); await page.click(".dialog .btn.primary"); await page.waitForSelector("#toast:has-text('اتنشر')");
 ok("one version, only the differences",s.versions.length===1&&Object.keys(s.versions[0].content.text).length===8,s.versions[0]?.content);
 const v=await ctx.newPage(); watch(v); await v.goto(SITE+"/"); await v.locator(".offer").waitFor();
 const seen=async()=>({plans:await v.innerText(".plans"),hero:await v.innerText(".hero-text"),tel:await v.getAttribute(".final-text a[href^='tel:']","href"),foot:await v.innerText("footer.site"),wa:await v.getAttribute("a.float","href"),list:await v.locator("#panel-sale .checks li").count(),imgs:await v.locator(".hero-text img, .hero-text script").count(),xss:await v.evaluate(()=>window.__xss)});
 const x=await seen(); ok("visitor sees it",/222 جنيه/.test(x.plans)&&x.tel==="tel:+201011111111"&&/01011111111/.test(x.foot)&&x.wa.startsWith("https://wa.me/201022222222?text=")&&x.list===2,x); ok("typed markup stays plain text",x.imgs===0&&x.xss===0&&x.hero.includes("<img src=x"),x);
 ok("soon badge kept",await v.locator(".plan .soon").count()===2);
 await v.locator(".offer").scrollIntoViewIfNeeded(); await v.waitForTimeout(400); await shot(v,"09-site-phone");
 await v.setViewportSize({width:1280,height:850}); await v.locator("#plans").scrollIntoViewIfNeeded(); await v.evaluate(()=>document.querySelector("#plans").scrollIntoView()); await v.waitForTimeout(400); await shot(v,"10-site-desktop");
 if(full){ ok("uploaded video plays",await v.evaluate(async()=>{const e=document.querySelector(".demo-video video");e.muted=true;await e.play();await new Promise(r=>setTimeout(r,1500));return e.currentTime>0.3&&e.currentSrc.includes("/public/site/tour-")})); await v.locator("#demo").scrollIntoViewIfNeeded(); await v.waitForTimeout(300); await shot(v,"11-site-video"); }
 ok("overflow none on 360",await (async()=>{await v.setViewportSize({width:360,height:800});return v.evaluate(()=>document.documentElement.scrollWidth<=360)})());
 s.down=true; const d=await ctx.newPage(); await d.goto(SITE+"/"); await d.waitForTimeout(1500); ok("database down → original page",/كلّمنا للسعر/.test(await d.innerText(".plans"))&&await d.locator(".offer").count()===0); s.down=false;
 await page.bringToFront(); await page.waitForTimeout(400); await page.locator("text=النسخ اللي اتنشرت").scrollIntoViewIfNeeded(); await shot(page,"12-versions");
 await page.locator(".item:has-text('الموقع الأصلي') >> text=ارجع لها").last().click(); await page.click(".dialog .btn.primary"); await page.waitForTimeout(1200); ok("back to the original = a new version",s.versions.length===2&&Object.keys(s.versions[0].content.text).length===0,s.versions[0]);
 await v.reload(); await v.waitForTimeout(1200); ok("the visitor is back on the original",/كلّمنا للسعر/.test(await v.innerText(".plans"))&&await v.locator(".offer").count()===0);
 ok("admin no sideways scroll",await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 ok("no console errors",!bad.filter(b=>!/Button failed|apply a stylesheet|ERR_FAILED|Failed to load resource|access control|Load failed|due to/.test(b)).length,bad); console.log("404:",[...new Set(s.log.filter(l=>l.startsWith("404")))].join(" ")); console.log("outside:",s.log.filter(l=>l.startsWith("OUT")).join(" "));
}
await Promise.all([["chrome",()=>chromium.launch({channel:"chrome"}),true],["webkit",()=>webkit.launch(),false]].map(async([n,l,f])=>{ let b; try{ b=await l(); await run(n,b,f);}catch(e){fail++;console.log("CRASH "+n+" "+String(e.stack||e).slice(0,1500)); const pg=b?.contexts()[0]?.pages()[0]; await pg?.screenshot({path:`${OUT}${n}-crash.png`}).catch(()=>0);} await b?.close(); }));
console.log(fail?`${fail} FAILED`:"ALL OK"); process.exit(0);

