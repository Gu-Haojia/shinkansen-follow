// End-to-end check in real Chromium: loads the built extension, follows a sample train from
// local fixtures, and reads the result back through the page's own Geolocation API.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { jstDate,midnight } from '../src/core.js';

const extension=fileURLToPath(new URL('../dist/extension',import.meta.url));
const results=fileURLToPath(new URL('../test-results/',import.meta.url));
const server=http.createServer((_req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Geolocation test</title></head><body style="background:#e9eff2;font-family:system-ui;padding:24px"><h1>定位验证页面</h1><p>此页面使用浏览器原有的 Geolocation 接口。</p></body></html>');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}/`;

// Branded Chrome no longer accepts --load-extension, so this runs in Playwright's Chromium.
// Branded Chrome ignores --load-extension, so with CHROME_PATH pointing at one the extension is
// installed through the DevTools protocol instead; Playwright's Chromium takes the flag.
const branded=/Google Chrome(?! for Testing)/.test(process.env.CHROME_PATH||'');
const context=await chromium.launchPersistentContext('',{
  ...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chromium'}),headless:!process.env.HEADED,viewport:null,
  ...(branded?{ignoreDefaultArgs:['--disable-extensions'],args:['--enable-unsafe-extension-debugging','--window-size=1100,900']}
    :{args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,'--window-size=1100,900']}),
});
if(branded)await (await context.browser().newBrowserCDPSession()).send('Extensions.loadUnpacked',{path:extension});
console.log('Browser',context.browser()?.version()||'');
const day=jstDate(),base=midnight(day),minute=Math.floor((Date.now()-base)/60000);
const hhmm=n=>String(Math.floor(n/60)*100+n%60).padStart(3,'0');
const coords={'東京':[139.767,35.681],'品川':[139.738,35.628],'新横浜':[139.617,35.507]};
const next=p=>`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({props:{pageProps:{serverTimer:Date.now(),...p}}})}</script>`;
function fixture(address){
  const u=new URL(address);
  if(u.pathname.includes('station/search')){
    const name=u.searchParams.get('q'),coordinate=coords[name];assert(coordinate,'unexpected station '+name);
    return next({lipData:{stationFeatures:[{Name:name,Geometry:[{Type:'point',Coordinates:coordinate}],TransitSearchInfo:{Detail:{StationId:{'東京':'1','品川':'2','新横浜':'3'}[name],StationInfo:{RailGroup:[{RailName:'ＪＲ東海道新幹線',RailId:'100',Direction:'新横浜'}]}}}}]}});
  }
  if(u.pathname==='/timetable/1/100')return next({timetableItem:{railName:'ＪＲ東海道新幹線',driveDayKind:'2',master:{destination:[{id:'1',name:'新横浜'}]},hourTimeTable:[{hour:String(Math.floor((minute-13)/60)),minTimeTable:[{minute:String((minute-13)%60),trainName:'のぞみ123号',trainId:'123',destinationId:'1'}]}]}});
  if(u.pathname==='/timetable/1/100/123')return next({timetableStationTrainResult:{timetable:{displayName:'新幹線 のぞみ123号',driveComment:'',stopStation:[{stationName:'東京',stationCode:'1',arrivalTime:null,departureTime:hhmm(minute-13)},{stationName:'品川',stationCode:'2',arrivalTime:hhmm(minute-6),departureTime:hhmm(minute-5)},{stationName:"新横浜",stationCode:'3',arrivalTime:hhmm(minute+6),departureTime:null}]}}});
  throw new Error('Unexpected network URL '+address);
}
await context.route(/transit\.yahoo\.co\.jp|traininfo\.jr-central\.co\.jp/,route=>{
  try{route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:fixture(route.request().url())});}
  catch(e){console.error(e.message);route.abort();}
});
await context.grantPermissions(['geolocation'],{origin:new URL(url).origin});

const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
const id=new URL(worker.url()).host;
const errors=[];
context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
const readPosition=p=>p.evaluate(()=>new Promise(resolve=>navigator.geolocation.getCurrentPosition(p=>resolve({coords:p.coords.toJSON()}),e=>resolve({error:e.code,message:e.message}),{maximumAge:0,timeout:5000})));
// Tabs the extension is emulating. Playwright's own CDP session makes getTargets() useless here.
const attached=()=>worker.evaluate(async()=>Object.keys((await chrome.storage.session.get('shinkansen-tabs-v1'))['shinkansen-tabs-v1']||{}).length);
const owns=tabId=>worker.evaluate(tabId=>chrome.debugger.sendCommand({tabId},'Runtime.evaluate',{expression:'1'}).then(()=>true,()=>false),tabId);
const until=async(fn,what)=>{for(let i=0;i<50;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100));}assert.fail('timed out: '+what);};
const checked=(panel,selector)=>panel.locator(selector).getAttribute('aria-checked');

try{
  const page=context.pages()[0]||await context.newPage();
  await page.goto(url);await page.bringToFront();
  const tabId=await worker.evaluate(async()=>(await chrome.tabs.query({active:true,lastFocusedWindow:true}))[0].id);
  const desktopUA=await page.evaluate(()=>navigator.userAgent),desktopWidth=await page.evaluate(()=>innerWidth);
  const panel=await context.newPage();
  await panel.goto(`chrome-extension://${id}/panel.html?view=side&tabId=${tabId}`);
  await panel.locator('#guard').filter({hasText:'此标签页未接管'}).waitFor();
  assert.equal(await attached(),0);assert.equal(await owns(tabId),false);
  console.log('PASS panel opens for the target tab; nothing is attached before the user acts');

  await panel.locator('[data-source="schedule"]').click();
  await panel.locator('#directions').click();
  await panel.waitForFunction(()=>document.querySelector('#direction').value==='100');
  await panel.locator('#load').click();
  await panel.locator('#trains [data-key="1/100/123"]').click();
  assert.equal(await panel.locator('#trains [aria-selected="true"]').count(),1);
  await mkdir(results,{recursive:true});
  await panel.setViewportSize({width:380,height:900});
  await panel.screenshot({path:results+'picker.png',fullPage:true});
  await panel.locator('#start:not([disabled])').click();
  await panel.locator('#active').filter({hasText:'のぞみ123号'}).waitFor();
  await until(async()=>await checked(panel,'#geo')==='true','location switch on');
  assert.equal(await attached(),1);assert.equal(await owns(tabId),true);
  assert.equal(await panel.locator('#picker').getAttribute('open'),null);
  assert.match(await panel.locator('#speed-line').getAttribute('d'),/^M0\.0 55\.0L/);
  assert.match(await panel.locator('#speed-peak').textContent(),/^最高 \d+ km\/h$/);
  const first=await readPosition(page);
  assert(first.coords,'expected coordinates, got '+JSON.stringify(first));
  assert(first.coords.latitude>35.4 && first.coords.latitude<35.7 && first.coords.longitude>139.5 && first.coords.longitude<139.8);
  assert(first.coords.accuracy>=8 && first.coords.accuracy<=25,'accuracy '+first.coords.accuracy);
  for(const key of ['heading','speed','altitude','altitudeAccuracy'])assert(Number.isFinite(first.coords[key]),key+' missing: '+JSON.stringify(first.coords));
  console.log('PASS one click follows the train and the debugger override reaches the page');

  const watch=await page.evaluate(()=>new Promise(resolve=>{
    const seen=[],errors=[];const id=navigator.geolocation.watchPosition(p=>{
      seen.push(p.coords.longitude);if(seen.length===4){navigator.geolocation.clearWatch(id);setTimeout(()=>resolve({seen,errors}),600);}
    },e=>errors.push(e.code));
  }));
  assert(new Set(watch.seen).size>2,'watchPosition should move: '+watch.seen);
  assert.deepEqual(watch.errors,[],'override updates must not surface as watch errors');
  const polled=await page.evaluate(async()=>{
    const id=navigator.geolocation.watchPosition(()=>{},()=>{}),results=[];
    for(let i=0;i<8;i++){
      results.push(await new Promise(resolve=>navigator.geolocation.getCurrentPosition(p=>resolve(p.coords.longitude),e=>resolve('error '+e.code),{maximumAge:0,timeout:4000})));
      await new Promise(r=>setTimeout(r,650));
    }
    navigator.geolocation.clearWatch(id);return results;
  });
  assert(polled.every(Number.isFinite),'one-shot requests beside a watch: '+polled);assert(new Set(polled).size>4);
  console.log('PASS watchPosition receives moving coordinates without spurious errors');
  console.log('PASS fresh one-shot requests keep succeeding while the override updates');
  const looks=await page.evaluate(()=>{
    const source=Function.prototype.toString,proto=Geolocation.prototype,frame=document.body.appendChild(document.createElement('iframe'));
    const report={symbols:Object.getOwnPropertySymbols(proto).map(String),keys:Object.getOwnPropertyNames(proto).sort().join(),
      toString:[source.call(source),source.toString(),String(source.name),source.length].join('|'),
      toStringAttributes:JSON.stringify({...Object.getOwnPropertyDescriptor(Function.prototype,'toString'),value:0}),
      // A fresh frame's untouched toString is the page's best lie detector.
      viaFrame:frame.contentWindow.Function.prototype.toString.call(proto.watchPosition)};
    for(const name of ['getCurrentPosition','watchPosition','clearWatch']){
      const fn=proto[name],d=Object.getOwnPropertyDescriptor(proto,name);
      report[name]=[source.call(fn),fn.toString(),String(fn),fn.name,fn.length,d.writable,d.enumerable,d.configurable,typeof fn,'prototype' in fn].join('|');
    }
    try{proto.watchPosition.call({},()=>{});report.illegal='no throw';}catch(e){report.illegal=e.constructor.name+': '+e.message;}
    try{navigator.geolocation.watchPosition();report.missing='no throw';}catch(e){report.missing=e.constructor.name+': '+e.message;}
    frame.remove();return report;
  });
  for(const name of ['getCurrentPosition','watchPosition','clearWatch']){
    const native=`function ${name}() { [native code] }`;
    assert.equal(looks[name],[native,native,native,name,1,true,true,true,'function',false].join('|'));
  }
  assert.deepEqual(looks.symbols,['Symbol(Symbol.toStringTag)']);assert.equal(looks.keys,'clearWatch,constructor,getCurrentPosition,watchPosition');
  assert.equal(looks.toString,'function toString() { [native code] }|function toString() { [native code] }|toString|0');
  assert.equal(looks.toStringAttributes,'{"value":0,"writable":true,"enumerable":false,"configurable":true}');
  assert.match(looks.illegal,/^TypeError: Illegal invocation/);assert.match(looks.missing,/^TypeError: .*1 argument required/);
  assert.equal(looks.viaFrame,'function watchPosition() { [native code] }');
  console.log('PASS geolocation methods still look and fail like the native ones, also from another frame');

  await page.reload();assert((await readPosition(page)).coords);
  console.log('PASS override survives a reload');

  if(process.env.DOCS_SCREENSHOTS_DIR){
    await mkdir(process.env.DOCS_SCREENSHOTS_DIR,{recursive:true});
    await panel.setViewportSize({width:380,height:900});
    await panel.locator('main').screenshot({path:process.env.DOCS_SCREENSHOTS_DIR+'/following.png'});
  }
  await panel.screenshot({path:results+'panel.png',fullPage:true});

  await panel.locator('#mobile').click();
  await until(async()=>await checked(panel,'#mobile')==='true','mobile switch on');
  await until(()=>page.evaluate(()=>navigator.userAgent.includes('Android')).catch(()=>false),'mobile user agent after reload');
  const mobile=await page.evaluate(()=>({width:innerWidth,touch:navigator.maxTouchPoints,hints:navigator.userAgentData?.mobile,coarse:matchMedia('(pointer:coarse)').matches}));
  assert.deepEqual(mobile,{width:412,touch:5,hints:true,coarse:true});
  assert((await readPosition(page)).coords);assert.equal(await attached(),1);
  await page.screenshot({path:results+'mobile-mode.png'});
  console.log('PASS mobile mode switches UA, client hints, viewport and touch while location keeps following');

  await panel.locator('#start').click();
  await panel.locator('#start[aria-checked="false"]:not([disabled])').waitFor();
  await until(async()=>(await readPosition(page)).error===2,'paused tab reports unavailable');
  console.log('PASS pause reports position unavailable instead of the real location');
  await panel.locator('#start').click();
  await panel.locator('#start[aria-checked="true"]:not([disabled])').waitFor();
  await until(async()=>!!(await readPosition(page)).coords,'resumed coordinates');
  console.log('PASS the same switch resumes the saved train');

  await panel.locator('#mobile').click();
  await until(async()=>await checked(panel,'#mobile')==='false','mobile switch off');
  await until(()=>page.evaluate(ua=>navigator.userAgent===ua,desktopUA).catch(()=>false),'desktop user agent restored');
  assert.equal(await page.evaluate(()=>innerWidth),desktopWidth);assert.equal(await attached(),1);
  console.log('PASS leaving mobile mode restores the desktop identity and keeps the session');

  await panel.locator('#geo').click();
  await until(async()=>await checked(panel,'#geo')==='false','location switch off');
  await until(async()=>await attached()===0 && !(await owns(tabId)),'debugger detached');
  await panel.locator('#guard').filter({hasText:'此标签页未接管'}).waitFor();
  console.log('PASS switching everything off detaches the debugger');

  await panel.locator('#geo').click();
  await until(async()=>await attached()===1,'re-attached');
  await page.close();
  await until(async()=>await checked(panel,'#geo')==='false','closed tab forgotten');
  console.log('PASS closing the tab clears its state');
  assert.deepEqual(errors,[]);console.log('PASS no page exceptions');
}finally{await context.close();server.close();}
