// The shared stylesheet for every Under Wraps r2 mockup page.
export const css = String.raw`
:root{
  --ground:#eef1f6;--surface:#fff;--sunk:#e2e6ee;
  --ink:#141a36;--ink-2:#485070;--line:#d6dbe7;
  --night:#131a3d;--night-2:#1e2857;
  --berry:#a3262d;--pine:#1f5a41;
  --on-cloth:#fff;
  --btn:#141a36;--btn-ink:#fff;
  --chip:#fff;--chip-ink:#141a36;
  --shadow:20 26 60;
  --display:"Kaisei Opti","Hiragino Mincho ProN",Georgia,serif;
  --body:"Albert Sans",system-ui,sans-serif;
  color-scheme:light;
}
@media (prefers-color-scheme:dark){:root{
  --ground:#0c1024;--surface:#161b38;--sunk:#0f1430;
  --ink:#eef1f9;--ink-2:#a9b1d0;--line:#2b3259;
  --night:#0a0e22;--night-2:#141a3c;
  --berry:#f08f92;--pine:#8fd0ad;
  --btn:#eef1f9;--btn-ink:#11162f;
  --chip:#eef1f9;--chip-ink:#11162f;
  --shadow:0 0 0;
  color-scheme:dark;
}}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;background:var(--ground)}
body{margin:0;color:var(--ink);font:400 16px/1.45 var(--body);-webkit-font-smoothing:antialiased;min-height:100vh}
h1,h2,h3,p,ul,ol,figure,blockquote{margin:0}ul,ol{list-style:none;padding:0}
a{color:inherit;text-decoration:none}
button,input,textarea{font:inherit;color:inherit}
button{cursor:pointer}
img{display:block;max-width:100%}
::selection{background:var(--berry);color:#fff}
:focus-visible{outline:3px solid var(--berry);outline-offset:3px;border-radius:6px}
.hero :focus-visible{outline-color:#fff}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.ic{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex:none}
.num{font-variant-numeric:tabular-nums}

/* ---------- cloth hero: the top of every page ---------- */
.hero{position:relative;color:var(--on-cloth);overflow:hidden;isolation:isolate;background:var(--dye,var(--night))}
.hero .weave{position:absolute;inset:0;width:34%;height:34%;transform:scale(3);transform-origin:0 0;z-index:-2}
.hero::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,color-mix(in srgb,var(--dye) 93%,#000),color-mix(in srgb,var(--dye) 80%,transparent) 55%,color-mix(in srgb,var(--dye) 86%,#000))}
.hero.sky{--dye:var(--night);background:linear-gradient(180deg,#0d1330,#1b2658 70%,#27356f)}
.hero.sky::before{background:none}
.hero-in{max-width:1200px;margin:0 auto;padding:0 18px 52px}
.bar{display:flex;align-items:center;gap:10px;height:60px}
.brand{display:flex;align-items:center;gap:9px;min-height:44px}
.brand .mark{width:28px;height:28px}
.brand b{font:700 19px/1 var(--display);letter-spacing:.005em}
.nav{display:none;gap:4px;margin-left:28px}
.nav a{padding:0 14px;height:40px;display:inline-flex;align-items:center;border-radius:9px;font-weight:500;font-size:15px;opacity:.86}
.nav a[aria-current]{background:rgba(255,255,255,.16);opacity:1;font-weight:600}
.bar .days{margin-left:auto;font-size:13.5px;font-weight:500;opacity:.92}
.bar .me{display:none;width:44px;height:44px;margin-left:14px;border-radius:50%;background:#eef1f6;padding:5px;box-shadow:0 1px 4px rgba(0,0,0,.25)}.bar .me .bundle{width:100%;height:100%;display:block}
.back{display:inline-flex;align-items:center;gap:2px;min-height:44px;margin:2px 0 0 -6px;font-size:15px;font-weight:500}
.back .ic{width:20px;height:20px}
.hero h1{font:700 clamp(34px,5vw,52px)/1.04 var(--display);letter-spacing:-.012em;margin-top:6px;text-wrap:balance}
.hero .sub{margin-top:9px;font-size:15.5px;font-weight:500;opacity:.95}
.hero-row{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;flex-wrap:wrap}
.hero .who{display:flex;align-items:center;gap:16px}
.hero .who .bundle{display:none;width:104px;height:104px;margin-bottom:-8px;filter:drop-shadow(0 6px 10px rgba(0,0,0,.3))}

/* snow: the winter layer */
.snow{position:absolute;inset:-200px 0 0;z-index:-1;pointer-events:none;
  background-image:radial-gradient(circle,#fff 0 1.5px,transparent 2px),radial-gradient(circle,rgba(255,255,255,.75) 0 1.1px,transparent 1.6px),radial-gradient(circle,rgba(255,255,255,.5) 0 2.3px,transparent 3px),radial-gradient(circle,rgba(255,255,255,.6) 0 .9px,transparent 1.4px),radial-gradient(circle,rgba(255,255,255,.85) 0 1.8px,transparent 2.4px),radial-gradient(circle,rgba(255,255,255,.4) 0 1.3px,transparent 1.8px);
  background-size:173px 200px,97px 100px,251px 200px,67px 100px,131px 200px,211px 100px;
  background-position:20px 30px,61px 77px,130px 12px,11px 51px,90px 140px,170px 66px;
  animation:snow 18s linear infinite}
@keyframes snow{to{transform:translateY(200px)}}
@media (prefers-reduced-motion:reduce){.snow{animation:none}}

/* ---------- page body ---------- */
.sheet{position:relative;margin-top:-28px;background:var(--ground);border-radius:26px 26px 0 0;padding:18px 18px 104px}
.sheet-in{max-width:1200px;margin:0 auto}
h2{font:700 21px/1.2 var(--display);letter-spacing:-.005em}
.muted{color:var(--ink-2)}

.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:0 18px;border-radius:11px;border:1.5px solid var(--btn);background:var(--btn);color:var(--btn-ink);font-weight:600;font-size:15.5px;white-space:nowrap;transition:transform .15s cubic-bezier(.2,.8,.2,1),background-color .15s}
.btn:hover{background:color-mix(in srgb,var(--btn) 86%,var(--berry))}
.btn:active{transform:scale(.98)}
.btn.quiet{background:transparent;color:var(--ink);border-color:var(--line)}
.btn.quiet:hover{background:var(--sunk)}
.btn.on-cloth{background:#fff;border-color:#fff;color:#141a36}
.btn .ic{width:19px;height:19px}
.btn.block{width:100%}

.seg{display:flex;gap:4px;background:var(--sunk);padding:4px;border-radius:12px;max-width:420px}
.seg button{flex:1;min-height:40px;border:0;background:none;border-radius:9px;font-size:14.5px;font-weight:500;color:var(--ink-2);white-space:nowrap;padding:0 10px}
.seg [aria-selected=true]{background:var(--surface);color:var(--ink);font-weight:700;box-shadow:0 1px 3px rgb(var(--shadow)/.16)}
.toolbar{display:flex;gap:14px 24px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.secret{display:flex;align-items:center;gap:7px;font-size:13.5px;color:var(--ink-2)}
.secret .ic{width:17px;height:17px}

/* ---------- the wish bundle ---------- */
.pile{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:36px 14px;margin-top:38px}
.wish{position:relative;min-width:0}
.wrap{position:relative;display:block;width:100%;padding:10px;border:0;border-radius:18px 18px 26px 26px;text-align:left;
  box-shadow:0 14px 22px -14px rgb(var(--shadow)/.6),inset 0 -16px 20px -10px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.16);
  transition:transform .25s cubic-bezier(.2,.8,.2,1)}
.wrap:hover{transform:translateY(-3px)}
.knot{position:absolute;width:84px;height:46px;left:50%;top:-26px;translate:-50% 0;z-index:3;filter:drop-shadow(0 3px 3px rgba(0,0,0,.34));transition:transform .45s cubic-bezier(.2,.8,.2,1),opacity .3s}
.knot,.bundle{overflow:visible}
.win{position:relative;display:block;aspect-ratio:1;border-radius:11px;overflow:hidden;box-shadow:0 0 0 1px rgba(0,0,0,.2),inset 0 2px 6px rgba(0,0,0,.3)}
.win>img{width:100%;height:100%;object-fit:cover}
.flaps{position:absolute;inset:0;filter:drop-shadow(0 4px 4px rgba(0,0,0,.42))}
.flap{position:absolute;top:0;width:50%;height:100%;transition:clip-path .5s cubic-bezier(.2,.8,.2,1)}
.flap.l{left:0;clip-path:polygon(0 0,100% 0,0 var(--fold,34%))}
.flap.r{right:0;clip-path:polygon(0 0,100% 0,100% var(--fold,34%))}
.is-claimed .flap{--fold:74%}
.win.closed{box-shadow:none;overflow:visible}
.win.closed .creases{position:absolute;inset:-10px;border-radius:18px 18px 26px 26px;background:linear-gradient(180deg,rgba(255,255,255,.07),transparent 45%,rgba(0,0,0,.22)),linear-gradient(121deg,transparent 49.5%,rgba(0,0,0,.24) 50%,transparent 54%),linear-gradient(239deg,transparent 49.5%,rgba(0,0,0,.24) 50%,transparent 54%)}
.win.closed .peek{position:absolute;right:4px;bottom:4px;width:38%;aspect-ratio:1;border-radius:9px;height:auto;border:2.5px solid #fff;box-shadow:0 4px 9px rgba(0,0,0,.4);object-fit:cover;rotate:4deg}
.lab{position:absolute;left:17px;bottom:17px;z-index:2;display:inline-flex;align-items:center;gap:5px;max-width:calc(100% - 34px);background:var(--chip);color:var(--chip-ink);font-size:12.5px;font-weight:600;line-height:1.2;padding:5px 9px;border-radius:7px;box-shadow:0 2px 7px rgba(0,0,0,.3)}
.lab .ic{width:14px;height:14px;stroke-width:2.4}
.lab.mine{background:#141a36;color:#fff;box-shadow:0 0 0 1.5px rgba(255,255,255,.75),0 2px 7px rgba(0,0,0,.3)}
.wish .wt{font:600 15px/1.3 var(--body);letter-spacing:0;margin-top:11px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.wish .meta{font-size:14.5px;color:var(--ink-2);margin-top:2px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.wish .price{color:var(--ink);font-weight:600}
.topwish{display:inline-flex;align-items:center;gap:3px;color:var(--berry);font-weight:600;font-size:13px}
.topwish .ic{width:13px;height:13px;fill:currentColor;stroke:none}

/* untie */
.wish.untying .knot{transform:translateY(-10px) scale(1.25);opacity:0}
.wish.untying .flap.l{clip-path:polygon(0 0,0 0,0 0,0 0)}
.wish.untying .flap.r{clip-path:polygon(100% 0,100% 0,100% 0,100% 0)}
.wish.untying .wrap{transform:scale(1.03)}

/* ---------- people ---------- */
.people{background:var(--surface);border-radius:18px;box-shadow:0 1px 2px rgb(var(--shadow)/.06);display:grid}
.person{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:4px 12px;padding:10px 12px 10px 10px;min-height:76px;border-bottom:1px solid var(--line)}
.person:last-child{border-bottom:0}
.person .bundlewrap{position:relative;width:56px;height:56px;grid-row:span 2}
.person .bundle{width:56px;height:56px}
.person b{font-weight:600;font-size:16px;align-self:end;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.person small{grid-column:2;font-size:14px;color:var(--ink-2);align-self:start}
.person .end{grid-column:3;grid-row:1/span 2;display:flex;align-items:center;gap:6px;color:var(--ink-2)}
.yours{display:inline-flex;align-items:center;gap:5px;background:var(--btn);color:var(--btn-ink);font-size:12.5px;font-weight:600;padding:4px 8px;border-radius:7px;white-space:nowrap}
.person:hover b{text-decoration:underline;text-underline-offset:3px}
.section{margin-top:30px}.rail{order:-1;margin-top:4px}.cols{display:flex;flex-direction:column}
.yours .long{display:none}
.section>h2{margin-bottom:12px;display:flex;align-items:baseline;gap:10px}
.section>h2 small{font:500 14px var(--body);color:var(--ink-2)}

.summary{background:var(--surface);border-radius:18px;padding:16px;display:grid;grid-template-columns:auto 1fr;gap:4px 14px;align-items:center;box-shadow:0 1px 2px rgb(var(--shadow)/.06)}
.summary .stack{position:relative;width:74px;height:62px;grid-row:span 2}
.summary .stack .bundle{position:absolute;width:44px;height:44px}
.summary .stack .bundle:nth-child(1){left:0;bottom:0}.summary .stack .bundle:nth-child(2){left:30px;bottom:0}.summary .stack .bundle:nth-child(3){left:15px;bottom:20px}
.summary b{font:700 19px/1.2 var(--display)}
.summary p{font-size:14.5px;color:var(--ink-2)}
.summary .btn{grid-column:1/-1;margin-top:12px}
.mine-row{display:grid;grid-template-columns:auto 1fr auto;gap:12px;align-items:center;background:var(--surface);border-radius:18px;padding:10px 12px 10px 10px;margin-top:12px;box-shadow:0 1px 2px rgb(var(--shadow)/.06)}
.mine-row .bundle{width:56px;height:56px}
.mine-row b{font-weight:600;display:block}.mine-row small{font-size:14px;color:var(--ink-2)}

/* ---------- phone tab bar ---------- */
.tabs{position:fixed;inset:auto 0 0 0;z-index:20;display:grid;grid-template-columns:repeat(4,1fr);height:76px;padding:8px 6px 16px;background:var(--surface);border-top:1px solid var(--line)}
.tabs a{display:grid;justify-items:center;align-content:center;gap:3px;font-size:12px;font-weight:500;color:var(--ink-2);border-radius:10px}
.tabs a[aria-current]{color:var(--berry);font-weight:700}

/* ---------- the opened wish ---------- */
.scrim{position:fixed;inset:0;z-index:40;background:rgba(8,10,26,.5);opacity:0;pointer-events:none;transition:opacity .3s}
.opened{position:fixed;z-index:41;inset:auto 0 0 0;max-height:92vh;overflow:auto;background:var(--surface);border-radius:26px 26px 0 0;transform:translateY(102%);transition:transform .45s cubic-bezier(.2,.8,.2,1);box-shadow:0 -20px 50px rgba(8,10,26,.35)}
body.open .scrim{opacity:1;pointer-events:auto}body.open .opened{transform:none}
.opened .cloth-edge{position:relative;padding:14px 14px 0}
.opened .cloth-edge .weave{position:absolute;inset:0 0 auto;height:150px;border-radius:26px 26px 0 0}
.opened figure{position:relative;border-radius:16px;overflow:hidden;aspect-ratio:4/3;box-shadow:0 10px 24px -8px rgba(0,0,0,.45)}
.opened figure img{width:100%;height:100%;object-fit:cover}
.opened .x{position:absolute;right:24px;top:24px;z-index:2;width:44px;height:44px;border-radius:50%;border:0;background:rgba(255,255,255,.94);color:#141a36;display:grid;place-items:center;box-shadow:0 2px 8px rgba(0,0,0,.3)}
.opened .body{padding:18px 20px 26px}
.opened h2{font-size:25px;line-height:1.15;text-wrap:balance}
.opened .priceline{display:flex;align-items:center;gap:12px;margin-top:8px;flex-wrap:wrap}
.opened .priceline b{font:700 22px var(--display)}
.opened .store{color:var(--ink-2);font-size:14.5px;text-decoration:underline;text-underline-offset:3px;display:inline-flex;gap:5px;align-items:center}
.opened .store .ic{width:15px;height:15px}
.note{margin-top:16px;padding:12px 14px;background:var(--ground);border-radius:12px;font-size:15px}
.note cite{display:block;font-style:normal;font-size:13px;font-weight:600;color:var(--ink-2);margin-bottom:2px}
.group{margin-top:18px}
.group h3{font-size:15px;font-weight:600;display:flex;align-items:center;gap:8px}
.group ul{display:flex;gap:14px;margin-top:10px;flex-wrap:wrap}
.group li{display:flex;align-items:center;gap:6px;font-size:14.5px;font-weight:500}
.group .bundle{width:34px;height:34px}
.actions{display:grid;gap:10px;margin-top:20px}
.fine{font-size:13.5px;color:var(--ink-2);margin-top:12px;display:flex;gap:7px;align-items:center}
.fine .ic{width:16px;height:16px}

/* ---------- owner extras ---------- */
.addtile{box-shadow:none;background:none;border:2px dashed var(--line);padding:8px}
.addtile .win{box-shadow:none;display:grid;place-content:center;justify-items:center;gap:4px;text-align:center;padding:10px;color:var(--ink)}
.addtile .ic{width:30px;height:30px;margin-bottom:4px}.addtile b{font-weight:600}.addtile small{font-size:13px;color:var(--ink-2);line-height:1.3}
.hero.slim .hero-in{padding-bottom:46px}.hero.slim h1{font-size:clamp(30px,4vw,40px)}

/* ---------- forms ---------- */
.formcols{display:grid;gap:34px}
.form{display:grid;gap:18px;max-width:560px}
.field{display:grid;gap:6px}
label{font-weight:600;font-size:15px}
.opt{font-weight:400;color:var(--ink-2);font-size:13.5px;margin-left:4px}
input[type=text],input[type=url],textarea{width:100%;min-height:48px;padding:11px 13px;border:1.5px solid var(--line);border-radius:11px;background:var(--surface);font-size:16px;caret-color:var(--berry)}
input:hover,textarea:hover{border-color:var(--ink-2)}
textarea{resize:vertical;line-height:1.45}
.paste{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}
.found{display:flex;gap:6px;align-items:center;font-size:14px;color:var(--pine);font-weight:500}
.found .ic{width:17px;height:17px;stroke-width:2.2}
.row2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:14px;align-items:end}
.check{display:flex;gap:11px;align-items:center;min-height:48px;padding:6px 13px;border:1.5px solid var(--line);border-radius:11px;background:var(--surface);cursor:pointer}
.check input{width:22px;height:22px;accent-color:var(--berry);flex:none}
.check b{display:block;font-size:15px;line-height:1.2}.check small{font-weight:400;font-size:13px;color:var(--ink-2)}
.formactions{display:flex;gap:10px;flex-wrap:wrap;margin-top:4px}.formactions .btn:first-child{flex:1 1 200px}
.link{text-decoration:underline;text-underline-offset:3px;font-weight:600;color:var(--ink)}
.preview h2{font:600 15px var(--body);color:var(--ink-2);letter-spacing:0}
.pile.one{grid-template-columns:minmax(0,230px);margin-top:48px}

/* ---------- sign in ---------- */
.door{min-height:100vh;display:grid}
.door-in{max-width:1120px;width:100%;margin:0 auto;padding:28px 22px 0;display:grid;gap:26px;align-content:space-between}
.brand.big .mark{width:36px;height:36px}.brand.big b{font-size:24px}
.pitch h1{font-size:clamp(30px,4.2vw,50px);line-height:1.08;margin-top:26px;max-width:15em}
.invite{display:flex;align-items:center;gap:10px;margin-top:22px;font-size:16.5px}
.invite .bundle{width:46px;height:46px;flex:none}
.btn.google{background:#fff;border-color:#fff;color:#1f1f1f;min-height:52px;margin-top:22px;width:100%;max-width:340px;font-size:16.5px}
.btn.google:hover{background:#eef1f6}
.small{font-size:14px;opacity:.85;margin-top:14px}
.heap{position:relative;height:250px;margin:0 -10px}
.heap span{position:absolute;aspect-ratio:1;translate:0 8%}.heap .bundle{width:100%;height:100%;filter:drop-shadow(0 8px 10px rgba(0,0,0,.35))}
.door::after{content:"";position:absolute;inset:auto 0 0;height:34px;background:radial-gradient(120% 100% at 50% 100%,#eef1f6 0 60%,transparent 61%);opacity:.96}

/* ---------- logo sheet ---------- */
.logosheet{max-width:1100px;margin:0 auto;padding:36px 28px 60px}
.logosheet h1{font:700 26px var(--display)}
.lgs{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:26px;margin-top:26px}
.lg{background:var(--surface);border-radius:18px;padding:22px}
.sizes{display:flex;align-items:flex-end;gap:16px}
.sizes img{border-radius:22%;box-shadow:0 6px 16px -6px rgb(var(--shadow)/.5)}
.s1{width:132px}.s2{width:60px}.s3{width:32px}.s4{width:16px;border-radius:3px!important}
.lg figcaption{margin-top:16px;font-size:14.5px;color:var(--ink-2)}.lg b{display:block;color:var(--ink);font-size:16px;margin-bottom:2px}
.lockups{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:26px;margin-top:26px}
.lock{border-radius:18px;padding:34px 22px;display:grid;place-items:center}
.lock.light{background:#fff;color:#141a36}.lock.dark{background:#131a3d;color:#fff}.lock.cloth{color:#fff;position:relative;isolation:isolate;overflow:hidden}
.lock.cloth::before{content:"";position:absolute;inset:0;background:rgba(163,38,45,.82);z-index:-1}

/* ---------- desktop ---------- */
@media (min-width:900px){
  .hero-in{padding:0 40px 64px}.bar{height:72px}
  .nav{display:flex}.bar .me{display:block}.tabs{display:none}
  .hero .who .bundle{display:block}
  .sheet{padding:28px 40px 80px;margin-top:-30px}
  .pile{grid-template-columns:repeat(auto-fill,minmax(212px,1fr));gap:48px 26px;margin-top:46px}
  .people{grid-template-columns:1fr 1fr;column-gap:0}
  .person{padding:12px 18px 12px 14px}
  .person:nth-child(odd){border-right:1px solid var(--line)}
  .person:nth-last-child(2):nth-child(odd){border-bottom:0}
  .yours .long{display:inline}.yours .short{display:none}.rail{order:0;margin-top:0}
  .cols{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:40px;align-items:start}
  .cols .section:first-child{margin-top:0}
  .rail{position:sticky;top:24px}
  .formcols{grid-template-columns:minmax(0,560px) minmax(0,1fr);gap:72px}
  .door-in{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-content:center;align-items:center;gap:40px;padding:40px}
  .heap{height:460px}.heap span{scale:1.5;transform-origin:50% 100%}
  .opened{inset:0 0 0 auto;width:460px;max-height:none;border-radius:26px 0 0 26px;transform:translateX(102%)}
  .opened .cloth-edge .weave{border-radius:26px 0 0 0}
}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{transition-duration:.01ms!important}}
`;
