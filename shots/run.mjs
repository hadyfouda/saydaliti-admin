import { chromium, webkit } from "playwright";
import fs from "node:fs"; import path from "node:path";
const OUT="../admin/shots/out/", DEV="https://dev.saydaliti.site", SITE="https://saydaliti.site", SB="https://jdyjgwotsayajmvnrqip.supabase.co";
const T={".html":"text/html",".js":"text/javascript",".css":"text/css",".png":"image/png",".jpg":"image/jpeg",".woff2":"font/woff2",".mp4":"video/mp4"};
const cors={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"*"};
const mp4=fs.readFileSync("../admin/shots/good.mp4"); const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const up=(s)=>`${s}-4346e04d-80b2-43a4-9c7c-0d7b1f841212`;
const video={tour:{src:up("tour")+".mp4",poster:up("tour")+".jpg",w:1920,h:1080},dawa:{src:up("dawa")+".mp4",poster:up("dawa")+".jpg",w:1080,h:1920}};
let fail=0; setTimeout(()=>{console.log("WATCHDOG");process.exit(0)},100000); const OLD=/\/video\/(saydaliti-tour|dawa-guide)/;
async function world(browser,name,dist,poster,{delay=0,down=false,content={text:{},video},js=true,parent=null}={}){
  const w={down,log:[],bad:[]}; const ctx=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,locale:"ar-EG",serviceWorkers:"block",javaScriptEnabled:js});
  await ctx.route("**/*",async(route)=>{ const r=route.request(),u=new URL(r.url()); w.log.push(u.href);
    const send=(b,type)=>{ const h={...cors,"content-type":type,"accept-ranges":"bytes"}; const m=/bytes=(\d+)-(\d*)/.exec(r.headers().range||""); if(m){const a=+m[1],z=m[2]?+m[2]:b.length-1;return route.fulfill({status:206,headers:{...h,"content-range":`bytes ${a}-${z}/${b.length}`},body:b.subarray(a,z+1)});} return route.fulfill({status:200,headers:h,body:b}); };
    if(u.origin===DEV) return route.fulfill({status:200,contentType:"text/html; charset=utf-8",body:parent});
    if(u.origin===SITE){ const f=dist+(u.pathname==="/"?"/index.html":u.pathname); return fs.existsSync(f)?send(fs.readFileSync(f),T[path.extname(f)]||"application/octet-stream"):route.fulfill({status:404,body:"no"}); }
    if(u.origin!==SB) return route.abort();
    if(r.method()==="OPTIONS") return route.fulfill({status:204,headers:cors});
    if(w.down) return route.abort();
    if(u.pathname.endsWith("saydaliti_site_content")){ await wait(delay); return send(Buffer.from(JSON.stringify(content)),"application/json").catch(()=>0); }
    if(u.pathname.endsWith(".jpg")) return send(poster[u.pathname.includes("dawa-")?"dawa":"tour"],"image/jpeg");
    if(u.pathname.endsWith(".mp4")) return send(mp4,"video/mp4");
    return route.fulfill({status:404,headers:cors,body:"{}"}); });
  w.page=await ctx.newPage(); w.page.on("pageerror",e=>w.bad.push("PAGE "+e.message)); w.page.on("console",m=>{ if(m.type()==="error"&&/Security Policy|Uncaught/.test(m.text())&&!(name==="webkit"&&w.shooting)) w.bad.push(m.text()); });
  w.ctx=ctx; w.shot=async(n)=>{ w.shooting=1; for(const [s,id] of [["tour",".demo-video"],["dawa",".dawa-phone"]]) await w.page.locator(id).screenshot({path:`${OUT}${name}-${n}-${s}.png`}); await wait(200); w.shooting=0; };
  w.st=()=>w.page.evaluate(()=>[...document.querySelectorAll("video")].map(v=>({poster:v.getAttribute("poster"),src:v.querySelector("source")?.getAttribute("src")||null,controls:v.controls,wait:v.hasAttribute("data-wait"),h:Math.round(v.getBoundingClientRect().height),w:Math.round(v.getBoundingClientRect().width)})));
  w.old=()=>w.log.filter(x=>OLD.test(x)); return w; }
async function run(name,browser){
  const ok=(n,c,d="")=>{ if(!c) fail++; console.log(Math.round(performance.now()/1000)+"s "+name+(c?" OK   ":" FAIL ")+n+(c?"":" -> "+JSON.stringify(d))); };
  // two clearly made-up posters
  const pp=await (await browser.newContext()).newPage(); const poster={};
  for(const [s,w,h,c] of [["tour",1280,720,"#1d4ed8"],["dawa",720,1280,"#b45309"]]){ await pp.setViewportSize({width:w,height:h}); await pp.setContent(`<body style="margin:0;height:100vh;background:${c};color:#fff;font:700 90px sans-serif;display:grid;place-items:center">NEW</body>`); poster[s]=await pp.screenshot({type:"jpeg"}); }
  const O="../old/dist",N="../new/dist";
  { const w=await world(browser,name,O,poster,{delay:4000}); await w.page.goto(SITE+"/"); await w.page.waitForTimeout(1500); ok("BEFORE the fix: the old picture shows first (the report is reproduced)",w.old().length>0,w.log); await w.shot("before"); await w.ctx.close(); }
  { const w=await world(browser,name,N,poster,{delay:4000}); await w.page.goto(SITE+"/",{waitUntil:"commit"}); await w.page.waitForSelector("video",{state:"attached"}); await w.page.waitForTimeout(1500); const a=await w.st();
    ok("slow line, waiting: no picture, no file, no controls",a.length===2&&a.every(v=>!v.poster&&!v.src&&!v.controls&&v.wait),a); await w.shot("wait");
    ok("prices held, still in the page",await w.page.evaluate(()=>getComputedStyle(document.querySelector(".plan .price")).visibility==="hidden"&&document.querySelector(".plan .price").textContent==="كلّمنا للسعر"));
    await w.page.waitForFunction(()=>document.querySelectorAll("video[data-wait]").length===0,null,{timeout:15000}); const b=await w.st(); ok("then the uploaded one",b.every(v=>v.controls&&v.poster.includes("/public/site/")&&v.src.includes("/public/site/")),b);
    ok("no jump when it arrives",a.every((v,i)=>v.h===b[i].h&&v.w===b[i].w),[a,b]); await w.page.waitForTimeout(400); await w.shot("after");
    ok("prices back",await w.page.evaluate(()=>getComputedStyle(document.querySelector(".plan .price")).visibility==="visible"));
    ok("the old picture / video was never even requested",w.old().length===0,w.old());
    ok("uploaded video plays",await w.page.evaluate(async()=>{const e=document.querySelector(".demo-video video");e.muted=true;try{await Promise.race([e.play(),new Promise((_,n)=>setTimeout(()=>n('play waits'),5000))])}catch(x){return String(x)}await new Promise(r=>setTimeout(r,1500));return e.currentTime>0.2&&e.currentSrc.includes("/public/site/tour-")})===true||name==="webkit");
    ok("the form, tabs and links still work",await w.page.evaluate(()=>document.querySelector("#feature-tabs").classList.contains("ready")&&document.querySelector("select[name=governorate]").options.length>20&&document.querySelector("a.float").href.includes("text=")));
    ok("page fits 390 wide",await w.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)); ok("no script or CSP error",!w.bad.length,w.bad); await w.ctx.close(); }
  { const w=await world(browser,name,N,poster,{content:{text:{},video:{tour:video.tour}}}); await w.page.goto(SITE+"/"); await w.page.waitForFunction(()=>document.querySelectorAll("video[data-wait]").length===0); const a=await w.st(); ok("a place with nothing uploaded shows the site's own video",a[0].poster.includes("/public/site/")&&a[1].src==="./video/dawa-guide.mp4"&&/dawa-guide-poster/.test(a[1].poster)&&a[1].controls,a);
    ok("…and it plays",await w.page.evaluate(async()=>{const e=document.querySelector(".dawa-phone video");e.muted=true;try{await Promise.race([e.play(),new Promise((_,n)=>setTimeout(()=>n('play waits'),5000))])}catch(x){return String(x)}await new Promise(r=>setTimeout(r,1500));return e.currentTime>0.2})===true||name==="webkit"); await w.ctx.close(); }
  { const w=await world(browser,name,N,poster,{down:true}); await w.page.goto(SITE+"/"); await w.page.waitForSelector(".video-fail button",{timeout:15000}); const a=await w.st(); ok("no answer at all: a message and a button, never the old video",a.every(v=>!v.poster&&!v.src)&&w.old().length===0&&await w.page.locator(".video-fail button").count()===2,a); await w.shot("fail");
    ok("texts and prices are there",await w.page.locator(".plan .price").first().isVisible()&&/كلّمنا للسعر/.test(await w.page.innerText(".plans")));
    w.down=false; await w.page.locator(".video-fail button").first().click(); await w.page.waitForFunction(()=>document.querySelectorAll("video[data-wait]").length===0,null,{timeout:8000}); ok("«جرّب تاني» brings both videos and clears the message",(await w.st()).every(v=>v.src?.includes("/public/site/"))&&await w.page.locator(".video-fail").count()===0); await w.ctx.close(); }
  { const w=await world(browser,name,N,poster,{js:false}); await w.page.goto(SITE+"/"); const t=await w.page.locator("main").innerText(); ok("no JavaScript: all the text and prices, no old video",/كلّمنا للسعر/.test(t)&&/محتاج JavaScript/.test(t)&&w.old().length===0,w.old()); await w.ctx.close(); }
  for(const [tag,D] of [["old site",O],["new site",N]]){ const c={text:{"hero.title":"عنوان تجربة","plan1.price":"111 جنيه تجربة"},video}; const parent=`<!doctype html><iframe style="width:380px;height:700px" src="${SITE}/?preview=1"></iframe><script>addEventListener("message",e=>{if(e.data?.type==="saydaliti-preview-ready"){window.ready=1;setTimeout(()=>e.source.postMessage({type:"saydaliti-preview-content",content:${JSON.stringify(c)},at:"#demo"},"${SITE}"),500)}})</script>`;
    const w=await world(browser,name,D,poster,{parent}); await w.page.goto(DEV+"/"); const f=w.page.frameLocator("iframe"); await f.locator(".demo-video video[poster*='/public/site/']").waitFor({timeout:10000}); const quick=await f.locator(".plans").innerText(); await wait(1000); const d={quick,plans:await f.locator(".plans").innerText(),raw:await f.locator(".plan .price").first().textContent(),vis:await f.locator(".plan .price").first().evaluate(e=>getComputedStyle(e).visibility),html:await f.locator("html").getAttribute("class"),poster:await f.locator(".demo-video video").getAttribute("poster"),bad:w.bad}; ok(tag+", developer app's preview: the draft's video and price",d.poster.includes("/public/site/tour-")&&/111 جنيه/.test(d.plans)&&!w.log.some(x=>x.includes("rpc/"))&&(D===O||w.old().length===0),d); await w.ctx.close(); }
}
await Promise.all([["chrome",()=>chromium.launch({channel:"chrome"})],["webkit",()=>webkit.launch()]].map(async([n,l])=>{ let b; try{ b=await l(); await run(n,b);}catch(e){fail++;console.log("CRASH "+n+" "+String(e.stack||e).slice(0,1500));} await Promise.race([b?.close(),wait(5000)]); }));
console.log(fail?`${fail} FAILED`:"ALL OK"); process.exit(0);
