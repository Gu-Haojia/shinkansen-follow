import { TRACK_DATA } from '../src/track-data.js';
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { readFile,mkdir } from 'node:fs/promises';
import http from 'node:http';
import { jstDate,midnight,makeRoute } from '../src/core.js';
const source=await readFile(new URL('../dist/shinkansen-follow.user.js',import.meta.url),'utf8');
const browserPath=process.env.CHROME_PATH||(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined);
const browser=process.env.BROWSER_ENGINE==='webkit'
  ?await webkit.launch({headless:true})
  :await chromium.launch({executablePath:browserPath,headless:true});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Geolocation test</title></head><body style="background:#e9eff2;font-family:system-ui;padding:36px"><h1>定位验证页面</h1><p>此页面使用浏览器原有的 Geolocation 调用方式。</p>'+(req.url==='/frame'?'':'<iframe src="/frame" hidden></iframe>')+'</body></html>');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}`;
const context=await browser.newContext({viewport:{width:1100,height:920},colorScheme:process.env.COLOR_SCHEME||'light',...(process.env.BROWSER_ENGINE==='webkit'?{isMobile:true,hasTouch:true}:{})});
context.setDefaultTimeout(8000);
const store=new Map();
// Pages and fixtures run at noon in Japan: a sample train that left minutes ago cannot be
// expressed just after midnight, so the real time of day must not matter.
const shift=midnight(jstDate())+12*3600000-Date.now(),clock=()=>Date.now()+shift;
const day=jstDate(clock()),base=midnight(day),minute=Math.floor((clock()-base)/60000);
const hhmm=n=>String(Math.floor(n/60)*100+n%60).padStart(3,'0');
const coords={'東京':[139.767,35.681],'品川':[139.738,35.628],'新横浜':[139.617,35.507]};
const json=p=>`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({props:{pageProps:{serverTimer:clock(),...p}}})}</script>`;
await context.exposeBinding('__gmGet',(_s,key,fallback)=>store.has(key)?store.get(key):fallback);
await context.exposeBinding('__gmSet',async(_s,key,value)=>{
  const old=store.get(key);store.set(key,value);
  for(const page of context.pages())for(const frame of page.frames())await frame.evaluate(({key,old,value})=>{for(const cb of window.__listeners?.[key]||[])cb(key,old,value,true);},{key,old,value}).catch(()=>{});
});
await context.exposeBinding('__request',async(_s,address)=>{
  const u=new URL(address);
  if(u.pathname.includes('station/search')){
    const name=u.searchParams.get('q'),coordinate=coords[name];assert(coordinate,'unexpected station '+name);
    return json({lipData:{stationFeatures:[{Name:name,Geometry:[{Type:'point',Coordinates:coordinate}],TransitSearchInfo:{Detail:{StationId:{'東京':'1','品川':'2','新横浜':'3'}[name],StationInfo:{RailGroup:[{RailName:'ＪＲ東海道新幹線',RailId:'100',Direction:'新横浜'}]}}}}]}});
  }
  if(u.pathname==='/timetable/1/100')return json({timetableItem:{railName:'ＪＲ東海道新幹線',driveDayKind:'2',master:{destination:[{id:'1',name:'新横浜'}]},hourTimeTable:[{hour:String(Math.floor((minute-13)/60)),minTimeTable:[{minute:String((minute-13)%60),trainName:'のぞみ123号',trainId:'123',destinationId:'1'}]},{hour:String(Math.floor((minute+90)/60)),minTimeTable:[{minute:String((minute+90)%60),trainName:'のぞみ125号',trainId:'125',destinationId:'1'}]}]}});
  if(u.pathname==='/timetable/1/100/123')return json({timetableStationTrainResult:{timetable:{displayName:'新幹線 のぞみ123号',driveComment:'',stopStation:[{stationName:'東京',stationCode:'1',arrivalTime:null,departureTime:hhmm(minute-13)},{stationName:'品川',stationCode:'2',arrivalTime:hhmm(minute-6),departureTime:hhmm(minute-5)},{stationName:"新横浜",stationCode:'3',arrivalTime:hhmm(minute+6),departureTime:null}]}}});
  if(u.pathname==='/timetable/1/100/125')return json({timetableStationTrainResult:{timetable:{displayName:'新幹線 のぞみ125号',driveComment:'',stopStation:[{stationName:'東京',stationCode:'1',arrivalTime:null,departureTime:hhmm(minute+90)},{stationName:'品川',stationCode:'2',arrivalTime:hhmm(minute+97),departureTime:hhmm(minute+98)},{stationName:"新横浜",stationCode:'3',arrivalTime:hhmm(minute+109),departureTime:null}]}}});
  if(u.pathname.endsWith('train_location_info.json'))return JSON.stringify({trainLocationInfo:{datetime:clock()/1000,atStation:{bounds:{1:[],2:[]}},betweenStation:{bounds:{1:[],2:[{station:'2',trains:[{train:'6',trainNumber:'123',delay:0}]}]}}}});
  throw new Error('Unexpected network URL '+address);
});
await context.addInitScript({content:`
  if(!Date.shifted){const Real=Date;Date=class extends Real{constructor(...a){if(a.length)super(...a);else super(Real.now()+${shift});}static now(){return Real.now()+${shift};}};Date.shifted=true;}
  window.__listeners={};window.__nativeCalls=0;window.unsafeWindow=window;
  window.GM_getValue=(k,d)=>window.__gmGet(k,d);window.GM_setValue=(k,v)=>window.__gmSet(k,v);
  window.GM_addValueChangeListener=(k,fn)=>(window.__listeners[k]??=[]).push(fn);
  window.GM_registerMenuCommand=()=>{};
  window.GM_xmlhttpRequest=o=>window.__request(o.url).then(responseText=>o.onload({status:200,responseText,finalUrl:o.url}),o.onerror);
  const attach=Element.prototype.attachShadow;Element.prototype.attachShadow=function(o){this.id='shinkansen-follow-panel';return attach.call(this,{...o,mode:'open'});};
  // The script may ask the native methods to reject a bad call, but a call that could start a
  // location request must never reach them.
  for(const name of ['getCurrentPosition','watchPosition']){
    const native=Object.getOwnPropertyDescriptor(Geolocation.prototype,name);
    if(window.__guarded)break;
    Object.defineProperty(Geolocation.prototype,name,{...native,value:new Proxy(native.value,{apply(target,self,args){
      const options=args[2],valid=self instanceof Geolocation && typeof args[0]==='function' && (args[1]==null||typeof args[1]==='function') && (options==null||typeof options==='object');
      if(valid){window.__nativeCalls++;throw new Error('REAL LOCATION WAS REQUESTED');}
      return Reflect.apply(target,self,args);
    }})});
  }
  window.__guarded=true;
  ${source}
`});
const errors=[];
context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
const page=await context.newPage();
const readPosition=p=>p.evaluate(()=>new Promise(resolve=>navigator.geolocation.getCurrentPosition(p=>resolve({coords:p.coords.toJSON()}),e=>resolve({error:e.code,message:e.message}))));
try{
  await page.goto(url);
  await page.locator('#guard').waitFor({state:'attached'});
  assert.equal(await page.locator('article').isVisible(),false);
  assert.equal(await page.locator('#toggle').getAttribute('aria-expanded'),'false');
  await page.locator('#toggle').click();
  assert.equal(await page.locator('article').isVisible(),true);
  console.log('PASS new pages start collapsed and can expand');
  assert.equal((await readPosition(page)).error,2);
  console.log('PASS initial state blocks native location');
  await page.locator('[data-source="schedule"]').click();
  await page.locator('#direction [data-group="100"][aria-pressed="true"]').waitFor();
  await page.locator('#trains [data-key="1/100/123"]').click();
  assert.equal(await page.locator('#trains [aria-selected="true"]').count(),1);
  assert.deepEqual(await page.locator('#trains').evaluate(list=>[...list.children].map(n=>n.className)),['train','now-line','train']);
  await page.waitForFunction(()=>!document.querySelector('#shinkansen-follow-panel').shadowRoot.querySelector('#start').disabled);
  await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
  await page.locator('article').screenshot({path:new URL('../test-results/picker.png',import.meta.url).pathname});
  await page.locator('#start').click();
  await page.waitForFunction(()=>document.querySelector('#shinkansen-follow-panel').shadowRoot.querySelector('#active').textContent==='のぞみ123号');
  const permission=()=>page.evaluate(()=>navigator.permissions?.query({name:'geolocation'}).then(s=>s.state,()=>null)??null);
  const asked=Date.now(),first=await readPosition(page),took=Date.now()-asked;assert(first.coords.latitude>35 && first.coords.latitude<36);
  assert(took>900 && took<4000,'first fix took '+took);assert(first.coords.accuracy>25 && first.coords.accuracy<80,'first accuracy '+first.coords.accuracy);
  assert([null,'granted'].includes(await permission()));
  console.log('PASS the first fix takes a moment, starts coarse and leaves permission granted');
  console.log('PASS one click fetches timetable, builds route and starts following');
  const watcher=await page.evaluate(()=>new Promise(resolve=>{
    let count=0;const samples=[];const id=navigator.geolocation.watchPosition(p=>{
      samples.push(p.coords.longitude);if(++count===2){navigator.geolocation.clearWatch(id);setTimeout(()=>resolve({count,samples}),1200);}
    },e=>resolve({error:e.message}));
  }));
  assert.equal(watcher.count,2);assert.notEqual(watcher.samples[0],watcher.samples[1]);console.log('PASS watchPosition moves and clearWatch stops callbacks');
  const proto=await page.evaluate(()=>new Promise(resolve=>Geolocation.prototype.getCurrentPosition.call(navigator.geolocation,p=>resolve(p.coords.latitude))));assert(proto>35);
  assert.equal((await page.evaluate(()=>new Promise(resolve=>navigator.geolocation.getCurrentPosition(()=>resolve(0),e=>resolve(e.code),{timeout:0})))),3);
  console.log('PASS prototype invocation and timeout semantics');
  // Everything a page can see of the interface must match an untouched browser.
  const shape=()=>(async()=>{
    const out={},g=navigator.geolocation,G=Geolocation.prototype,source=f=>Function.prototype.toString.call(f);
    const attempt=f=>{try{f();return 'no throw';}catch(e){return e.constructor.name+': '+e.message;}};
    for(const name of ['getCurrentPosition','watchPosition','clearWatch']){const d=Object.getOwnPropertyDescriptor(G,name);out[name]=[source(g[name]),String(g[name]),g[name].name,g[name].length,d.writable,d.enumerable,d.configurable,'prototype' in g[name],Object.hasOwn(g,name)];}
    out.toString=[source(Function.prototype.toString),Function.prototype.toString.name,Function.prototype.toString.length];
    out.throws=[()=>g.getCurrentPosition(),()=>g.getCurrentPosition(5),()=>g.getCurrentPosition(()=>{},5),()=>g.watchPosition(()=>{},null,5),()=>g.clearWatch(),()=>G.getCurrentPosition.call({},()=>{}),()=>G.watchPosition.call(null,()=>{}),()=>G.clearWatch.call({},1)].map(attempt);
    const p=await new Promise((r,j)=>g.getCurrentPosition(r,j)),e=await new Promise(r=>g.getCurrentPosition(()=>r({}),r,{timeout:0,maximumAge:0}));
    const kind=o=>[Object.prototype.toString.call(o),Object.keys(o),Reflect.ownKeys(o).length,o.constructor.name];
    out.position=[kind(p),kind(p.coords),p instanceof GeolocationPosition,p.coords instanceof GeolocationCoordinates];
    out.json=JSON.stringify(p,(k,v)=>typeof v==='number'||v===null?0:v);
    out.error=[kind(e),e instanceof GeolocationPositionError,e.code,e.message,e.TIMEOUT];
    const before=p.coords.latitude;try{p.coords.latitude=1;}catch{/* strict mode */}out.readOnly=p.coords.latitude===before;
    out.getters=[[GeolocationPosition,'coords'],[GeolocationCoordinates,'latitude'],[GeolocationPositionError,'code']].map(([C,k])=>{const get=Object.getOwnPropertyDescriptor(C.prototype,k).get;return [source(get),get.name,attempt(()=>get.call({}))];});
    const id=g.watchPosition(()=>{});g.clearWatch(id);out.smallId=Number.isInteger(id)&&id>0&&id<50;
    if(navigator.permissions){const q=navigator.permissions.query;out.query=[source(q),q.name,q.length,Object.hasOwn(navigator.permissions,'query')];const s=await q.call(navigator.permissions,{name:'geolocation'});out.status=[s.state,Reflect.ownKeys(s).length,source(Object.getOwnPropertyDescriptor(PermissionStatus.prototype,'state').get)];}
    out.frames=[...document.querySelectorAll('iframe')].map(f=>f.getAttributeNames().filter(n=>/shinkansen/i.test(n)));
    return out;
  })();
  const plain=await browser.newContext({permissions:['geolocation'],geolocation:{latitude:35,longitude:139,accuracy:6}}),untouched=await plain.newPage();await untouched.goto(url);
  const [ours,theirs]=await Promise.all([page.evaluate(shape),untouched.evaluate(shape)]);await plain.close();
  assert.deepEqual(ours,theirs);
  console.log('PASS the interface is indistinguishable in shape from an untouched browser');
  const frame=page.frames().find(f=>f!==page.mainFrame());assert((await readPosition(frame)).coords);console.log('PASS iframe gets simulated coordinates');
  const second=await context.newPage();await second.goto(url);assert((await readPosition(second)).coords);
  if(process.env.DOCS_SCREENSHOTS_DIR){
    const previewDir=process.env.DOCS_SCREENSHOTS_DIR;
    await mkdir(previewDir,{recursive:true});
    await page.setViewportSize({width:1100,height:1400});
    await page.waitForTimeout(400);await page.locator('article').screenshot({path:previewDir+'/following.png'});
    await page.locator('#close').click();await page.locator('#toggle').screenshot({path:previewDir+'/following-toggle.png'});await page.locator('#toggle').click();
    await page.setViewportSize({width:1100,height:920});
  }
  await page.reload();assert((await readPosition(page)).coords);
  assert.equal(await page.locator('article').isVisible(),false);
  await page.locator('#toggle').click();
  assert.equal(await page.locator('#journey').isVisible(),true,'a following page opens on the journey');assert.equal(await page.locator('#picker').isVisible(),false);
  console.log('PASS new tab and reload retain trip and start with panel collapsed');
  await page.locator('#change').click();await page.locator('#picker').waitFor();
  assert.equal((await readPosition(page)).error,2);assert.equal((await readPosition(second)).error,2);
  await page.locator('#back').click();await page.locator('#journey').waitFor();
  assert((await readPosition(page)).coords);assert((await readPosition(second)).coords);
  console.log('PASS changing trains cancels the follow everywhere; returning restores it');
  await page.locator('#open-settings').click();assert.equal(await page.locator('#settings').isVisible(),true);
  assert.deepEqual([await page.locator('#range-low').inputValue(),await page.locator('#range-high').inputValue()],['5','8']);assert.equal(await page.locator('#range-reset').isDisabled(),true);
  await page.locator('#range-high').fill('60');await page.locator('#range-high').blur();await page.locator('#range-low').fill('20');await page.locator('#range-low').blur();
  await page.waitForFunction(()=>/20–60/.test(document.querySelector('#shinkansen-follow-panel').shadowRoot.querySelector('#message').textContent));
  const wide=(await readPosition(second)).coords.accuracy;assert(wide>20 && wide<60,'accuracy '+wide);
  await page.locator('#range-reset').click();await page.waitForFunction(()=>{const root=document.querySelector('#shinkansen-follow-panel').shadowRoot;return /5–8/.test(root.querySelector('#message').textContent) && root.querySelector('#range-high').value==='8';});
  let back;for(let i=0;i<24 && !(back<8);i++){back=(await readPosition(second)).coords.accuracy;if(!(back<8))await second.waitForTimeout(500);}
  assert(back>5 && back<8,'accuracy '+back);
  console.log('PASS accuracy range applies to every page and can be reset');
  await page.locator('#back').click();assert.equal(await page.locator('#journey').isVisible(),true);
  console.log('PASS train list and settings open and return');
  await mkdir(new URL('../test-results/',import.meta.url),{recursive:true});
  await page.screenshot({path:new URL('../test-results/desktop.png',import.meta.url).pathname});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:new URL('../test-results/mobile.png',import.meta.url).pathname});
  await page.locator('#start').click();
  await page.waitForFunction(()=>{
    const button=document.querySelector('#shinkansen-follow-panel').shadowRoot.querySelector('#start');
    return button.getAttribute('aria-checked')==='false' && !button.disabled;
  });
  assert.equal((await readPosition(page)).error,2);assert.equal((await readPosition(second)).error,2);console.log('PASS switch pauses across tabs and continues blocking');
  assert.equal(await page.locator('#start').getAttribute('aria-checked'),'false');
  await page.waitForTimeout(400);await page.locator('article').screenshot({path:new URL('../test-results/paused.png',import.meta.url).pathname});
  if(process.env.DOCS_SCREENSHOTS_DIR){await page.locator('#close').click();await page.locator('#toggle').screenshot({path:process.env.DOCS_SCREENSHOTS_DIR+'/paused-toggle.png'});await page.locator('#toggle').click();}
  await page.locator('#start').click();
  await page.waitForFunction(()=>{
    const button=document.querySelector('#shinkansen-follow-panel').shadowRoot.querySelector('#start');
    return button.getAttribute('aria-checked')==='true' && !button.disabled;
  });
  assert((await readPosition(page)).coords);assert((await readPosition(second)).coords);
  assert.equal(await page.locator('#start').getAttribute('aria-checked'),'true');
  assert.equal(await page.locator('#from').textContent()+await page.locator('#to').textContent(),'東京新横浜');
  console.log('PASS same switch resumes saved train and shows journey endpoints');
  await page.locator('#change').click();await page.locator('[data-source="schedule"]').click();await page.locator('#trains [data-key="1/100/125"]').waitFor();
  assert.equal(await page.locator('#start').isDisabled(),true);
  await page.locator('#trains [data-key="1/100/125"]').click();await page.locator('#start').click();await page.locator('#journey').waitFor();
  const early=await readPosition(page);assert(Math.abs(early.coords.latitude-35.681)<.002 && Math.abs(early.coords.longitude-139.767)<.003 && early.coords.speed<.2,JSON.stringify(early));
  assert.match(await page.locator('#eta-title').textContent(),/^東京 待发车/);assert.match(await page.locator('#countdown').textContent(),/^剩余 1:(29|30):/);
  console.log('PASS a train can be followed before it leaves and waits at its first station');
  // An older official report now continues along the saved timetable.
  const route=makeRoute([[139,35],[140,35]]),now=clock();
  const stale={active:true,trip:{geometrySource:TRACK_DATA.meta.id,id:'stale',name:'test',mode:'live',clockOffset:0,loadedAt:now,route,waypoints:[{name:'A',meters:0},{name:'B',meters:route.length}],stops:[{name:'A',arrival:now-600000,departure:now-600000,meters:0},{name:'B',arrival:now+600000,departure:now+600000,meters:route.length}],live:{from:'A',to:'B',atStation:false,observedAt:now-200000,delay:0}}};
  await page.evaluate(s=>GM_setValue('shinkansen-session-v1',s),stale);assert((await readPosition(page)).coords);console.log('PASS older live report continues timetable projection');
  await page.evaluate(s=>GM_setValue('shinkansen-session-v1',{...s,trip:{...s.trip,live:{missing:true,observedAt:Date.now()}}}),stale);
  assert.equal((await readPosition(page)).error,2);console.log('PASS missing train blocks location');
  for(const p of context.pages())for(const f of p.frames())assert.equal(await f.evaluate(()=>window.__nativeCalls),0);
  assert.deepEqual(errors,[]);console.log('PASS zero native geolocation calls; no browser exceptions');

  // Safari's visible viewport can be smaller than its layout viewport.
  const mobile=await context.newPage();
  await mobile.setViewportSize({width:390,height:844});
  await mobile.addInitScript(()=>{
    const viewport=new EventTarget();
    Object.assign(viewport,{width:390,height:510,offsetTop:85,offsetLeft:0});
    Object.defineProperty(window,'visualViewport',{value:viewport});
  });
  await mobile.goto(url);
  assert.equal(await mobile.locator('article').isVisible(),false);
  await mobile.locator('#toggle').click();
  const fits=()=>mobile.evaluate(()=>{
    const root=document.querySelector('#shinkansen-follow-panel').shadowRoot;
    const v=window.visualViewport;
    return ['article'].every(selector=>{
      const b=root.querySelector(selector).getBoundingClientRect();
      return b.top>=v.offsetTop && b.left>=v.offsetLeft && b.bottom<=v.offsetTop+v.height+.5 && b.right<=v.offsetLeft+v.width+.5;
    });
  });
  assert(await fits(),'panel must fit Safari visible viewport');
  await mobile.evaluate(()=>{
    Object.assign(window.visualViewport,{width:320,height:280,offsetTop:180,offsetLeft:30});
    window.visualViewport.dispatchEvent(new Event('resize'));
    window.visualViewport.dispatchEvent(new Event('scroll'));
  });
  await mobile.waitForFunction(()=>{
    const a=document.querySelector('#shinkansen-follow-panel').shadowRoot.querySelector('article').getBoundingClientRect();
    return a.height<280 && a.top>=180;
  });
  assert(await fits(),'panel must refit after keyboard, zoom or toolbar changes');
  assert(await mobile.locator('#face').evaluate(a=>a.scrollHeight>a.clientHeight),'overflow must scroll inside panel');
  assert.equal(await mobile.locator('#toggle').isVisible(),false);await mobile.locator('#close').click();
  assert.equal(await mobile.locator('article').isVisible(),false);
  assert.equal(await mobile.locator('#toggle').isVisible(),true);
  assert(await mobile.evaluate(()=>document.elementFromPoint(60,240)!==document.getElementById('shinkansen-follow-panel')),'collapsed overlay must not intercept webpage input');
  await mobile.screenshot({path:new URL('../test-results/mobile-collapsed.png',import.meta.url).pathname});
  console.log('PASS visible viewport resize, offset, inner scrolling and collapsed toggle');
}finally{await browser.close();server.close();}
