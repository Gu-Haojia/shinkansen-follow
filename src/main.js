import { followAction, trainSelectionKey } from './follow.js';
import { journeyStatus, formatCountdown, stationTimelineFraction, filterTrainRows } from './journey.js';
import { LINES, normalizeName, queryStations } from './network.js';
import { MINUTE, LIVE_TTL, jstDate, estimate, randomId } from './core.js';
import { Provider } from './providers.js';
import { installGeolocation, positionForWeb } from './geolocation.js';

let session=null;
const pageWindow=typeof unsafeWindow==='undefined' ? window : unsafeWindow;
const realm={clone:typeof cloneInto==='function'?cloneInto:null,export:typeof exportFunction==='function'?exportFunction:null};
const resolvePosition=()=>session?.active ? estimate(session.trip) : {error:'跟随已暂停或尚未选择车次；真实定位已拦截'};
const resolveWebPosition=()=>positionForWeb(resolvePosition(),session?.accuracyMode);
const hook=installGeolocation(pageWindow,resolveWebPosition,realm);
const frameHooks=new WeakMap();
function guardFrames(root){
  for(const frame of root.querySelectorAll('iframe,frame')) {
    const attach=()=>{
      try {
        const w=frame.contentWindow;
        if(w && w.document && frameHooks.get(frame)?.document!==w.document) {
          const child=installGeolocation(w,resolveWebPosition,realm);
          frameHooks.set(frame,{document:w.document,child});
        }
      } catch { /* Cross-origin frames need their own userscript injection. */ }
    };
    attach();
    if(!frame.dataset.shinkansenFrameGuard){frame.dataset.shinkansenFrameGuard='1';frame.addEventListener('load',attach);}
  }
}
// Best effort for about:blank/srcdoc frames. Synchronous iframe creation can race this observer.
const frameObserver=new MutationObserver(()=>guardFrames(document));
frameObserver.observe(document,{childList:true,subtree:true});
guardFrames(document);

const GMAPI=typeof GM==='undefined'?{}:GM;
const storage={
  get:(k,d=null)=>typeof GM_getValue==='function'?Promise.resolve(GM_getValue(k,d)):GMAPI.getValue(k,d),
  set:(k,v)=>typeof GM_setValue==='function'?Promise.resolve(GM_setValue(k,v)):GMAPI.setValue(k,v),
};
const SESSION_KEY='shinkansen-session-v1';
const TAB_ID=randomId();
let storageOK=true;
async function readSession(){try{session=await storage.get(SESSION_KEY);draw();}catch(e){storageOK=false;session=null;console.error('Shinkansen storage unavailable',e);}}
void readSession();
const listen=typeof GM_addValueChangeListener==='function'?GM_addValueChangeListener:GMAPI.addValueChangeListener?.bind(GMAPI);
if(listen) listen(SESSION_KEY,(_k,_old,value)=>{session=value;draw();});
else setInterval(readSession,2000);

function request(url){
  const host=new URL(url).hostname;
  if(!['transit.yahoo.co.jp','traininfo.jr-central.co.jp'].includes(host))return Promise.reject(new Error('数据源域名不在允许列表中'));
  return new Promise((resolve,reject)=>{
    const fn=typeof GM_xmlhttpRequest==='function'?GM_xmlhttpRequest:GMAPI.xmlHttpRequest?.bind(GMAPI);
    if(!fn){reject(new Error('此脚本管理器缺少 GM_xmlhttpRequest 跨域能力'));return;}
    fn({method:'GET',url,anonymous:true,timeout:20000,
      onload:r=>{
        if(r.status!==200){reject(new Error(`数据源返回 HTTP ${r.status}`));return;}
        if(r.finalUrl && !['transit.yahoo.co.jp','traininfo.jr-central.co.jp'].includes(new URL(r.finalUrl).hostname)){reject(new Error('数据源跳转至未知域名'));return;}
        resolve(r.responseText);
      },onerror:()=>reject(new Error('数据源请求失败，请检查联网与脚本跨域权限')),
      ontimeout:()=>reject(new Error('数据源请求超时')),
    });
  });
}
const provider=new Provider(request,storage);
let sourceRows=[], selectedStation=null, selectedGroup=null, revision=0, selectionRevision=0, busy=false, ui;
let journeyKey=null, lastTimelineInteraction=0;
let lastRefreshError='',followBusy=false,refreshingLive=false,manualRefreshStatus='';
function selectedTrain(){
  const key=ui?.querySelector('#trains').value;
  return sourceRows.find(row=>(row.id||row.name)===key);
}
function drawFollowButton(){
  if(!ui)return;
  const button=ui.querySelector('#start'),action=followAction(session,selectedTrain()),active=!!session?.active;
  button.textContent=followBusy?'处理中…':action==='pause'?'暂停跟随':action==='resume'?'继续跟随':'跟随所选车次';
  button.dataset.active=String(action==='pause');button.setAttribute('aria-checked',String(active));
  button.disabled=followBusy || action==='none' || (action!=='pause' && (!hook.status().installed || !storageOK));
}
async function toggleFollow(){
  if(followBusy)return;
  const row=selectedTrain(),action=followAction(session,row);
  if(action==='none')return;
  followBusy=true;drawFollowButton();
  const pausing=action==='pause';
  try{
    if(pausing){
      revision++;selectionRevision++;
      await saveSession({...session,active:false});
      setMessage('已暂停');
    }else{
      if(!hook.status().installed || !storageOK)throw new Error('定位覆盖不可用');
      const current=revision,selection=selectionRevision,previousId=session?.trip?.id,previousActive=session?.active;
      let trip=action==='load'?await prepareTrip(row):session?.trip;
      if(!trip)throw new Error('请先选择车次');
      if(trip.mode==='live'){
        setMessage('正在更新车次…');
        const live=await provider.live();
        trip={...trip,live:live.rows.find(r=>r.name===trip.name)||{missing:true,observedAt:live.observedAt}};
      }
      if(current!==revision || selection!==selectionRevision)throw new Error('车次选择已变更，请重新跟随');
      const position=estimate(trip);if(position.error)throw new Error(position.error);
      const latest=await storage.get(SESSION_KEY);
      if(latest?.trip?.id!==previousId || latest?.active!==previousActive)throw new Error('跟随状态已变更，请重新操作');
      if(current!==revision || selection!==selectionRevision)throw new Error('车次选择已变更，请重新跟随');
      await saveSession({active:true,accuracyMode:latest?.accuracyMode||'marker',trip,controller:TAB_ID,heartbeat:Date.now()});
      lastRefreshError='';manualRefreshStatus='';setMessage(trip.serviceComment?'运行日备注：'+trip.serviceComment:'');
      ui.querySelector('#start').blur();ui.querySelector('article').scrollTop=0;
    }
  }catch(e){
    if(pausing)session={...session,active:false};
    setMessage(pausing?'本页已暂停，同步失败：'+e.message:e.message);
  }finally{followBusy=false;draw();}
}
const time=ms=>new Date(ms).toLocaleTimeString('zh-CN',{timeZone:'Asia/Tokyo',hour12:false});
const setMessage=s=>{if(ui)ui.querySelector('#message').textContent=s;};
async function saveSession(next){
  await storage.set(SESSION_KEY,next);session=next;
}
async function refreshLive({force=false}={}){
  if(refreshingLive)return;
  refreshingLive=true;
  if(force)manualRefreshStatus='';
  draw();
  try {
    const original=await storage.get(SESSION_KEY);
    if(original?.trip?.mode!=='live' || (!force && !original.active))return;
    if(!force && original.controller!==TAB_ID && Date.now()-(original.heartbeat||0)<75000)return;
    const live=await provider.live({force});
    const row=live.rows.find(r=>r.name===original.trip.name);
    const latest=await storage.get(SESSION_KEY);
    if(latest?.trip?.id!==original.trip.id)return;
    if(latest.trip.live?.observedAt>live.observedAt){
      if(force)manualRefreshStatus='已是最新 · '+time(latest.trip.live.observedAt);
      return;
    }
    const updated={...latest,controller:TAB_ID,heartbeat:Date.now(),trip:{...latest.trip,live:row || {missing:true,observedAt:live.observedAt}}};
    await saveSession(updated);lastRefreshError='';
    if(force)manualRefreshStatus=(live.observedAt>(original.trip.live?.observedAt||0)?'已更新 · ':'已是最新 · ')+time(live.observedAt);
  }catch(e){lastRefreshError=e.message;if(force)manualRefreshStatus='刷新失败，请重试';}
  finally{refreshingLive=false;draw();}
}
// Any open top-level tab can take over if the previous controller has closed.
if(window.top===window.self){setInterval(refreshLive,30000);void refreshLive();}

function elementOptions(select,items,placeholder){
  select.replaceChildren();
  if(placeholder)select.append(new Option(placeholder,''));
  for(const [value,label]of items)select.append(new Option(label,value));
}
async function task(fn){
  if(busy)return;
  busy=true;for(const b of ui.querySelectorAll('[data-load]'))b.disabled=true;
  try{await fn();}catch(e){setMessage(e.message);}
  finally{busy=false;for(const b of ui.querySelectorAll('[data-load]'))b.disabled=false;}
}
function updateMode(){
  const live=ui.querySelector('#source').value==='live';
  ui.querySelector('#national').hidden=live;
  ui.querySelector('#live-filters').hidden=!live;
  ui.querySelector('#trains-label').textContent=live?'实时车次':'车次 · 查询站发车时间';
  revision++;sourceRows=[];
  elementOptions(ui.querySelector('#trains'),[],'先查询车次');
  drawFollowButton();
}
function updateLine(){
  const line=LINES.find(l=>l.id===ui.querySelector('#line').value);
  elementOptions(ui.querySelector('#station'),queryStations(line).map(s=>[s,s]));
  resetBoard();
}
function resetBoard(){
  revision++;sourceRows=[];selectedStation=null;
  elementOptions(ui.querySelector('#direction'),[],'先加载方向');
  elementOptions(ui.querySelector('#trains'),[],'先查询车次');
  drawFollowButton();
}
async function loadDirections(){
  const current=++revision;
  setMessage('正在查询车站与方向…');
  const line=LINES.find(l=>l.id===ui.querySelector('#line').value);
  const station=await provider.station(ui.querySelector('#station').value);
  if(current!==revision)return;
  const groups=station.groups.filter(g=>g.name.replace(/^ＪＲ|^JR/,'')===line.jp);
  if(!groups.length)throw new Error('该站未提供此线路时刻表，请选择线路上的其他车站');
  selectedStation=station;
  elementOptions(ui.querySelector('#direction'),groups.map(g=>[g.id,g.direction]));
  selectedGroup=groups[0];setMessage('方向已加载，可以查询今天的车次。');
}
function renderRows(){
  const search=ui.querySelector('#search').value;
  const bound=ui.querySelector('#source').value==='live'?ui.querySelector('#live-direction').value:'all';
  const rows=filterTrainRows(sourceRows,search,bound);
  elementOptions(ui.querySelector('#trains'),rows.map(r=>[r.id||r.name,r.observedAt ? `${r.name} · ${r.from}${r.atStation?' 停站':' → '+r.to} · 晚点 ${r.delay} 分` : `${String(r.hour).padStart(2,'0')}:${String(r.minute).padStart(2,'0')} ${r.name} → ${r.destination}`]),`选择车次 · ${rows.length} 列`);
  drawFollowButton();
}
async function loadTrains(){
  const current=++revision;drawFollowButton();setMessage('正在获取车次…');
  if(ui.querySelector('#source').value==='live'){
    const live=await provider.live();
    if(current!==revision)return;
    if(Math.abs(Date.now()-live.observedAt)>LIVE_TTL)throw new Error('JR 数据时间已过期或设备时钟不准确，请稍后重试');
    sourceRows=live.rows.sort((a,b)=>a.name.localeCompare(b.name,'ja',{numeric:true}));
    setMessage(`JR 更新 ${time(live.observedAt)} JST · ${sourceRows.length} 列`);
  }else{
    if(!selectedStation)throw new Error('请先加载方向');
    selectedGroup=selectedStation.groups.find(g=>g.id===ui.querySelector('#direction').value);
    const board=await provider.board(selectedStation,selectedGroup);
    if(current!==revision)return;
    sourceRows=board.rows;
    setMessage(`${jstDate()} JST · 当天时刻表 ${sourceRows.length} 列`);
  }
  renderRows();
}
async function prepareTrip(row){
  const delay=Number(ui.querySelector('#delay').value);
  if(!Number.isFinite(delay)||delay<0||delay>180)throw new Error('晚点分钟数应在 0–180 之间');
  setMessage(`正在读取 ${row.name}…`);
  const trip=row.observedAt?await provider.liveTrip(row,setMessage):await provider.trip(row,setMessage);
  return {...trip,manualDelay:delay,selectionKey:trainSelectionKey(row)};
}
function drawJourney(trip,position){
  const section=ui.querySelector('#journey');section.hidden=!trip;
  if(!trip){journeyKey=null;return;}
  const model=journeyStatus(trip,position),valid=!!position.coords&&!position.error,completed=!!position.completed;
  ui.querySelector('#eta-title').textContent=model.title;
  ui.querySelector('#countdown').textContent=model.remainingMs!==null?formatCountdown(model.remainingMs):model.phase==='arrived'?'已到达':'—';
  const delay=model.delayMinutes?` · 已计入晚点 ${model.delayMinutes} 分`:'';
  ui.querySelector('#eta-note').textContent=model.targetTime?`${model.phase==='dwell'?'停站中':'行驶中'} · 预计 ${time(model.targetTime+(trip.clockOffset||0))} JST${delay}`:model.phase==='arrived'?'本次行程已结束':position.error||'';
  ui.querySelector('#eta').dataset.phase=model.phase;
  const key=trip.id+'/'+trip.stops.length;
  const nodes=ui.querySelector('#station-nodes'),viewport=ui.querySelector('#route-scroll'),canvas=ui.querySelector('#route-canvas');
  if(key!==journeyKey){
    journeyKey=key;nodes.replaceChildren();canvas.style.width=Math.max(300,(trip.stops.length-1)*100+96)+'px';
    trip.stops.forEach((stop,i)=>{
      const node=document.createElement('span');node.className='route-stop';node.style.left=(i/(trip.stops.length-1)*100)+'%';
      const dot=document.createElement('span');dot.className='stop-dot';
      const name=document.createElement('span');name.className='stop-name';name.textContent=stop.name;
      const hint=document.createElement('span');hint.className='stop-hint';
      node.append(dot,name,hint);nodes.append(node);
    });
  }
  const progress=valid?position.progress:completed?1:null,meters=progress===null?null:progress*trip.route.length;
  const percent=progress===null?null:Math.round(progress*1000)/10;
  ui.querySelector('#progress-label').textContent=percent===null?'位置不可用':`全程 ${percent.toFixed(1)}%`;
  viewport.setAttribute('aria-valuenow',String(percent??0));viewport.setAttribute('aria-valuetext',percent===null?'位置不可用':`全程 ${percent.toFixed(1)}%，${model.title}`);
  const fraction=progress===null?0:stationTimelineFraction(trip,progress);
  ui.querySelector('#route-fill').style.width=(fraction*100)+'%';
  const marker=ui.querySelector('#train-marker');marker.hidden=!valid;marker.style.left=(fraction*100)+'%';
  [...nodes.children].forEach((node,i)=>{
    const selected=(valid||completed) && i===model.nextIndex,passed=(valid||completed) && trip.stops[i].meters<meters-1;
    node.classList.toggle('passed',passed);node.classList.toggle('next',selected);
    node.querySelector('.stop-hint').textContent=selected?(model.phase==='dwell'?'停站中':model.phase==='arrived'?'终点':'下一停'):passed?'已过':'';
  });
  if((valid||completed) && Date.now()-lastTimelineInteraction>6000){
    const x=48+ui.querySelector('#station-track').clientWidth*fraction;
    if(x<viewport.scrollLeft+55 || x>viewport.scrollLeft+viewport.clientWidth-70)viewport.scrollLeft=Math.max(0,x-viewport.clientWidth*.4);
  }
}

function draw(){
  if(!ui)return;
  const status=hook.status(),value=resolvePosition(),trip=session?.trip;
  drawFollowButton();
  const refresh=ui.querySelector('#refresh-live');
  refresh.hidden=trip?.mode!=='live';refresh.disabled=refreshingLive;
  refresh.textContent=refreshingLive?'刷新中…':'刷新';
  ui.querySelector('#refresh-status').textContent=trip?.mode==='live'?manualRefreshStatus:'';
  ui.querySelector('#guard').textContent=!storageOK?'存储不可用':status.installed?'本页定位接口已覆盖':'定位覆盖失败';
  ui.querySelector('#guard').className=status.installed && storageOK?'pill':'pill bad';
  ui.querySelector('#clock').textContent=time(Date.now())+' JST';
  ui.querySelector('#active').textContent=trip?trip.name:'未跟随';
  ui.querySelector('#state').textContent=trip?`${trip.stops[0].name} → ${trip.stops.at(-1).name}`:'选择一趟列车';
  ui.querySelector('#coords').textContent=value.coords?`${value.coords.latitude.toFixed(5)}, ${value.coords.longitude.toFixed(5)}`:'—, —';
  ui.querySelector('#speed').textContent=value.coords?`${(value.coords.speed*3.6).toFixed(0)} km/h`:'— km/h';
  drawJourney(session?.active?session.trip:null,status.installed&&storageOK?value:{error:'定位覆盖不可用'});
  const toggle=ui.querySelector('#toggle'),tracking=!!(session?.active && value.coords && status.installed && storageOK);
  toggle.dataset.state=tracking?'active':session?.active?'error':'paused';
  const toggleStatus=tracking?`正在跟踪 ${session.trip.name}`:session?.active?'跟踪已开启，位置暂不可用':'跟踪已暂停';
  toggle.title=toggleStatus;toggle.setAttribute('aria-label',`随行：${toggleStatus}；展开或收起面板`);
  ui.querySelector('#quality').textContent=session?.active?(value.error||`时刻表推算${trip.live?' · 同步 '+time(trip.live.observedAt):''}${lastRefreshError?' · 更新失败：'+lastRefreshError:''}`):'已暂停';
  ui.querySelector('#accuracy').value=session?.accuracyMode || 'marker';
  ui.querySelector('#precision').textContent=value.coords ? `模拟标记 ${positionForWeb(value,session?.accuracyMode).coords.accuracy.toFixed(0)} 米 · 推算范围 ${(value.coords.accuracy/1000).toFixed(1)} 公里` : '';
  ui.querySelector('#count').textContent=`定位请求 ${status.gets} 次 · 订阅 ${status.watchCalls} 次 · 活动 ${status.activeWatches} · 成功 ${status.successes} / 失败 ${status.failures}${status.lastResult?.accuracy ? " · 返回精度 " + Math.round(status.lastResult.accuracy) + " 米" : ""}`;
}

function mount(){
  const host=document.createElement('div');
  host.id='shinkansen-follow-panel';
  host.style.cssText='position:fixed;left:0;top:0;z-index:2147483647;color-scheme:dark;display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-end;box-sizing:border-box;pointer-events:none;gap:8px;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));width:100%;height:100%;height:100dvh;';
  const fitViewport=()=>{
    const viewport=window.visualViewport;
    host.style.width=(viewport?.width||window.innerWidth)+'px';
    host.style.height=(viewport?.height||window.innerHeight)+'px';
    host.style.left=(viewport?.offsetLeft||0)+'px';
    host.style.top=(viewport?.offsetTop||0)+'px';
  };
  let viewportFrame=0;
  const scheduleViewport=()=>{
    if(!viewportFrame)viewportFrame=requestAnimationFrame(()=>{viewportFrame=0;fitViewport();});
  };
  window.addEventListener('resize',scheduleViewport,{passive:true});
  window.visualViewport?.addEventListener('resize',scheduleViewport,{passive:true});
  window.visualViewport?.addEventListener('scroll',scheduleViewport,{passive:true});
  fitViewport();
  ui=host.attachShadow({mode:'closed'});
  // Static trusted template. Data from providers is always assigned through textContent / Option.
  ui.innerHTML=`<style>
    :host{all:initial;font-family:system-ui,-apple-system,"Noto Sans SC",sans-serif;font-size:13px;color:#e8f0f6;color-scheme:dark}*{box-sizing:border-box}button,input,select{font:inherit}button{cursor:pointer;border:1px solid #365363;background:#173345;color:#eaf4fa;border-radius:9px;padding:9px 12px}button:hover{background:#244959}button:disabled{opacity:.4;cursor:default}#toggle{float:right;background:#122936;box-shadow:0 6px 28px #0005}article{clear:both;margin-bottom:9px;width:374px;max-width:calc(100vw - 32px);max-height:82vh;overflow:auto;background:#0d1b25;border:1px solid #2b4555;border-radius:18px;box-shadow:0 16px 64px #0006;padding:20px}header{display:flex;align-items:center;justify-content:space-between}h1{font-size:18px;margin:0}small,.muted{color:#96abba;font-size:11px}.pill{color:#74e4c1;background:#153b36;padding:5px 8px;border-radius:20px;font-size:10px}.bad{color:#ffa292;background:#482a2a}.row{display:flex;gap:8px;align-items:center;margin:10px 0}.row>*{flex:1;min-width:0}label{display:block;margin:12px 0 5px;font-size:11px;color:#a8bdca}select,input{width:100%;border:1px solid #314a5a;background:#122733;color:#eff6fa;padding:9px;border-radius:8px;min-width:0}#active{font-size:24px;font-weight:650;margin-top:19px}#state{font-size:12px;margin:7px 0;color:#9fe5d1}#coords{font-variant-numeric:tabular-nums;color:#c4d7e3}#speed{font-size:19px;text-align:right}.station-picker{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end}.station-picker button,.station-picker select{height:40px;margin:0}.station-picker button{white-space:nowrap}#journey{margin:14px 0}#eta{padding:12px;border:1px solid #294b57;border-radius:12px;background:#102832}.eta-main{display:flex;align-items:center;justify-content:space-between;gap:10px}#eta-title{font-size:13px;line-height:1.5;color:#b9e3d9}#countdown{font-size:24px;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap;color:#7ce9c4}#eta-note{margin-top:5px;color:#92aeb9;font-size:10px;line-height:1.5}#eta[data-phase="dwell"]{border-color:#56ba99}#eta[data-phase="unavailable"]{border-color:#795d37}.route-heading{display:flex;justify-content:space-between;gap:8px;margin-top:14px;font-size:10px;color:#9bb8c6}#progress-label{color:#9ce5ce;font-variant-numeric:tabular-nums}#route-scroll{overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;scrollbar-color:#436070 transparent;overscroll-behavior:contain}#route-canvas{position:relative;min-width:100%;height:100px}#station-track{position:absolute;top:14px;left:48px;right:48px;height:76px}.route-line,#route-fill{position:absolute;top:14px;height:3px;border-radius:2px}.route-line{width:100%;background:#36505e}#route-fill{background:#6ce1b8}.route-stop{position:absolute;top:10px;width:88px;transform:translateX(-50%);text-align:center;font-size:11px;color:#8ba5b3}.stop-dot{display:block;width:10px;height:10px;border:2px solid #6a8797;border-radius:50%;margin:0 auto;background:#0d1b25}.stop-name{display:block;line-height:1.4;margin-top:8px;overflow-wrap:anywhere}.stop-hint{display:block;min-height:14px;font-size:9px;line-height:1.6;color:#668590}.route-stop.passed{color:#8ed0ba}.route-stop.passed .stop-dot{background:#66dab1;border-color:#66dab1}.route-stop.next{color:#e6fff4;font-weight:600}.route-stop.next .stop-dot{border-color:#b0ffdb}.route-stop.next .stop-hint{color:#91efc9}#train-marker{position:absolute;top:15.5px;transform:translate(-50%,-50%);width:13px;height:13px;background:#b5ffe1;border:3px solid #0d1b25;border-radius:50%;box-shadow:0 0 0 2px #69dcb3;z-index:1}#toggle{display:flex;align-items:center;gap:7px;transition:border-color .2s,background .2s}#toggle-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#6a7c86}#toggle[data-state="active"]{background:#123d31;border-color:#55dca8}#toggle[data-state="active"] #toggle-dot{background:#6bffb4;box-shadow:0 0 7px #6bffb480}#toggle[data-state="error"]{border-color:#c9964e}#toggle[data-state="error"] #toggle-dot{background:#efb660}.quality-row{display:flex;align-items:center;justify-content:space-between;gap:12px}#refresh-live{flex-shrink:0;padding:5px 10px;font-size:11px}#refresh-status{font-size:10px;color:#96abba;margin-top:4px}#refresh-status:empty{display:none}#quality{font-size:10px;color:#98aebb;line-height:1.6}.divider{height:1px;background:#29404e;margin:18px 0}#message{white-space:pre-wrap;font-size:12px;line-height:1.6;color:#cfdae1;margin:12px 0;max-height:112px;overflow:auto}#start{width:100%;background:#67dfb8;border-color:#67dfb8;color:#07241a;font-weight:650;margin-bottom:14px}#start[data-active="true"]{background:#193a35;border-color:#478778;color:#b3f0da}.foot{font-size:11px;color:#9cb0bd;line-height:1.65}a{color:#8ed8ff}[hidden]{display:none!important}details{margin:12px 0}summary{cursor:pointer;font-size:11px;color:#a9c2d3}#count{margin-top:10px;color:#829da9;font-size:10px}
    article{pointer-events:auto;flex:0 1 auto;min-height:0;width:374px;max-width:100%;max-height:100%;margin:0;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
    #toggle{pointer-events:auto;float:none;flex:0 0 auto;min-height:36px;touch-action:manipulation}
    header,.eta-main{flex-wrap:wrap;gap:8px}#coords{overflow-wrap:anywhere}
    @media(pointer:coarse){article{padding:16px}button,select,input{font-size:16px;min-height:44px}#toggle{min-height:44px}label{font-size:12px}.station-picker button,.station-picker select{height:44px}}
    </style><article hidden><header><h1>新干线随行</h1><span id="guard" class="pill">检查中</span></header><small id="clock"></small>
    <div id="active">未跟随</div><div id="state"></div><div class="row"><span id="coords">—, —</span><strong id="speed">— km/h</strong></div><section id="journey" hidden><div id="eta"><div class="eta-main"><span id="eta-title"></span><strong id="countdown">—</strong></div><div id="eta-note"></div></div><div class="route-heading"><span>停靠站</span><strong id="progress-label"></strong></div><div id="route-scroll" role="progressbar" aria-label="列车行程进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div id="route-canvas"><div id="station-track"><div class="route-line"></div><div id="route-fill"></div><div id="station-nodes"></div><span id="train-marker" aria-hidden="true"></span></div></div></div></section><div class="quality-row"><div id="quality"></div><button id="refresh-live" hidden>刷新</button></div><div id="refresh-status" role="status" aria-live="polite"></div>
    <div class="divider"></div><label for="source">选择数据来源</label><select id="source"><option value="live">JR 官方实时列表 · 东海道／山阳</option><option value="schedule">全国新干线 · 当天时刻表推算</option></select>
    <section id="national" hidden><label for="line">线路</label><select id="line"></select><label for="station">查询车站</label><div class="station-picker"><select id="station"></select><button id="directions" data-load>加载方向</button></div><label for="direction">行驶方向</label><select id="direction"><option>先加载方向</option></select></section>
    <section id="live-filters"><label for="live-direction">实时车次方向</label><select id="live-direction"><option value="all">全部方向</option><option value="1">上行 · 东京方向</option><option value="2">下行 · 博多方向</option></select></section>
    <div class="row"><button id="load" data-load>查询车次</button><input id="search" aria-label="筛选车次" placeholder="筛选车次／终点" /></div><label id="trains-label" for="trains">实时车次</label><select id="trains"><option value="">先查询车次</option></select>
    <div id="message" role="status" aria-live="polite">选择车次后点击跟随</div><button id="start" role="switch" aria-checked="false" data-active="false" disabled>跟随所选车次</button>
    <details><summary>设置与来源</summary><label for="accuracy">网页定位显示</label><select id="accuracy"><option value="marker">模拟标记 · 30 米</option><option value="estimated">列车推算范围</option></select><div id="precision" class="foot"></div><label for="delay">手动晚点 · 0–180 分钟</label><input id="delay" type="number" min="0" max="180" value="0"/><p class="foot">沿内置铁路曲线推算，使用日本时间。倒计时结束后按时刻表继续，官方更新后同步位置与晚点。</p><a href="https://traininfo.jr-central.co.jp/shinkansen/sp/ja/ti08.html" target="_blank" rel="noopener noreferrer">JR 运行信息</a> · <a href="https://transit.yahoo.co.jp/" target="_blank" rel="noopener noreferrer">Yahoo! 时刻表</a><div id="count"></div></details>
    <div class="foot">轨道：<a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html" target="_blank" rel="noopener noreferrer">国土交通省 N02 2025</a> · CC BY 4.0 · 已处理</div></article><button id="toggle" data-state="paused" aria-expanded="false"><span id="toggle-dot" aria-hidden="true"></span>随行</button>`;
  document.documentElement.append(host);
  elementOptions(ui.querySelector('#line'),LINES.map(l=>[l.id,l.name]));updateLine();
  ui.querySelector('#toggle').onclick=()=>{const a=ui.querySelector('article');a.hidden=!a.hidden;ui.querySelector('#toggle').setAttribute('aria-expanded',String(!a.hidden));};
  ui.querySelector('#source').onchange=updateMode;
  ui.querySelector('#line').onchange=updateLine;
  ui.querySelector('#station').onchange=resetBoard;
  ui.querySelector('#direction').onchange=()=>{revision++;sourceRows=[];renderRows();drawFollowButton();};
  ui.querySelector('#directions').onclick=()=>task(loadDirections);
  ui.querySelector('#load').onclick=()=>task(loadTrains);
  const filterChanged=()=>{selectionRevision++;drawFollowButton();renderRows();};
  ui.querySelector('#search').oninput=filterChanged;
  ui.querySelector('#live-direction').onchange=filterChanged;
  ui.querySelector('#route-scroll').addEventListener('pointerdown',()=>{lastTimelineInteraction=Date.now();});
  ui.querySelector('#route-scroll').addEventListener('wheel',()=>{lastTimelineInteraction=Date.now();},{passive:true});
  ui.querySelector('#trains').onchange=()=>{selectionRevision++;drawFollowButton();};
  ui.querySelector('#delay').onchange=()=>{
    const delay=Number(ui.querySelector('#delay').value);
    if(!Number.isFinite(delay)||delay<0||delay>180){setMessage('晚点分钟数应在 0–180 之间');return;}
    selectionRevision++;
  };
  ui.querySelector('#accuracy').onchange=async()=>{
    const mode=ui.querySelector('#accuracy').value;
    try {const latest=await storage.get(SESSION_KEY);await saveSession({...latest,accuracyMode:mode});setMessage('显示模式已同步');draw();}
    catch(e){setMessage('显示模式保存失败：'+e.message);}
  };
  ui.querySelector('#start').onclick=toggleFollow;
  ui.querySelector('#refresh-live').onclick=()=>refreshLive({force:true});
  draw();setInterval(draw,1000);
  const menu=typeof GM_registerMenuCommand==='function'?GM_registerMenuCommand:GMAPI.registerMenuCommand?.bind(GMAPI);
  if(menu)menu('显示新干线随行面板',()=>{ui.querySelector('article').hidden=false;ui.querySelector('#toggle').setAttribute('aria-expanded','true');});
}
if(window.top===window.self){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
}
