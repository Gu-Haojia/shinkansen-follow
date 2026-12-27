import { followAction, trainSelectionKey } from './follow.js';
import { journeyStatus, formatCountdown, filterTrainRows, nowIndex } from './journey.js';
import { LINES, queryStations } from './network.js';
import { LIVE_TTL, jstDate, estimate, randomId } from './core.js';
import { Provider } from './providers.js';
import { installGeolocation } from './geolocation.js';
import { accuracyRange, observe, seedOf, DEFAULT_RANGE } from './sensor.js';
import { PANEL_HTML } from './view.js';

let session=null;
const pageWindow=typeof unsafeWindow==='undefined' ? window : unsafeWindow;
const realm={clone:typeof cloneInto==='function'?cloneInto:null,export:typeof exportFunction==='function'?exportFunction:null};
const resolvePosition=()=>session?.active ? estimate(session.trip) : {error:'跟随已暂停或尚未选择车次；真实定位已拦截'};
const resolveWebPosition=()=>observe(resolvePosition(),{mode:session?.accuracyMode,range:session?.accuracyRange,seed:seedOf(session?.trip?.id)});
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
async function readSession(){try{session=await storage.get(SESSION_KEY);hook.refresh();draw();}catch(e){storageOK=false;session=null;console.error('Shinkansen storage unavailable',e);}}
void readSession();
const listen=typeof GM_addValueChangeListener==='function'?GM_addValueChangeListener:GMAPI.addValueChangeListener?.bind(GMAPI);
if(listen) listen(SESSION_KEY,(_k,_old,value)=>{session=value;hook.refresh();draw();});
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
let sourceRows=[], selectedStation=null, selectedGroup=null, revision=0, selectionRevision=0, ui;
// view: null until the panel is first opened, then 'journey', 'board' or 'settings'.
let view=null, sourceMode='live', bound='all', selectedKey=null, loading=false, boardError='', stampKind=null, stopsKey=null;
// The session put aside by 换车, so that 返回 can bring it back.
let dropped=null;
const rowKey=row=>row.id||row.name;
const $=selector=>ui.querySelector(selector);
// Ticket type: runs of digits are set apart so they can print larger, like the real thing.
const typeset=text=>text.split(/([0-9][0-9:.]*)/).filter(Boolean).map(part=>{
  if(!/^[0-9]/.test(part))return part;
  const digits=document.createElement('i');digits.textContent=part;return digits;
});
const print=(selector,text)=>{const node=$(selector);if(node.textContent!==text)node.replaceChildren(...typeset(text));};
const setText=(selector,text)=>{const node=$(selector);if(node.textContent!==text)node.textContent=text;};
let lastRefreshError='',followBusy=false,refreshingLive=false,manualRefreshStatus='';
function selectedTrain(){
  return sourceRows.find(row=>rowKey(row)===selectedKey);
}
// The board acts on the row picked there; everywhere else the button is about the current trip.
const pickedTrain=()=>view==='board'?selectedTrain():undefined;
function drawFollowButton(){
  if(!ui)return;
  const button=$('#start'),row=pickedTrain(),action=view==='board'&&!row?'none':followAction(session,row),active=!!session?.active;
  button.textContent=followBusy?'处理中…':action==='pause'?'暂停跟随':action==='resume'?'继续跟随':row?`跟随 ${row.name}`:'请选择车次';
  button.dataset.active=String(action==='pause');button.setAttribute('aria-checked',String(active));
  button.disabled=followBusy || action==='none' || (action!=='pause' && (!hook.status().installed || !storageOK));
}
async function toggleFollow(){
  if(followBusy)return;
  const row=pickedTrain(),action=view==='board'&&!row?'none':followAction(session,row);
  if(action==='none')return;
  followBusy=true;drawFollowButton();
  const pausing=action==='pause';
  try{
    if(pausing){
      revision++;selectionRevision++;
      await saveSession({...session,active:false});
      setMessage('');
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
      await saveSession({active:true,accuracyMode:latest?.accuracyMode||'marker',accuracyRange:latest?.accuracyRange,trip,controller:TAB_ID,heartbeat:Date.now()});
      dropped=null;lastRefreshError='';manualRefreshStatus='';setMessage(trip.serviceComment?'运行日备注：'+trip.serviceComment:'');
      $('#start').blur();show('journey');
    }
  }catch(e){
    if(pausing){session={...session,active:false};hook.refresh();}
    setMessage(pausing?'本页已暂停，同步失败：'+e.message:e.message);
  }finally{followBusy=false;draw();}
}
const time=ms=>new Date(ms).toLocaleTimeString('zh-CN',{timeZone:'Asia/Tokyo',hour12:false});
const setMessage=s=>{if(ui)ui.querySelector('#message').textContent=s||'';};
async function saveSession(next){
  await storage.set(SESSION_KEY,next);session=next;hook.refresh();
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

function elementOptions(select,items){select.replaceChildren(...items.map(([value,label])=>new Option(label,value)));}
function show(next){
  view=next;
  for(const [name,selector] of [['journey','#journey'],['board','#picker'],['settings','#settings']])$(selector).hidden=name!==view;
  $('#change').hidden=view!=='journey';$('#start').hidden=view==='settings';$('#load').hidden=view!=='board';$('#open-settings').hidden=view==='settings';
  $('#back').hidden=view==='journey'||(view==='board'&&!session?.trip&&!dropped);
  $('#face').scrollTop=0;
  if(view==='board' && !sourceRows.length)void loadBoard();
  draw();
}
// Changing trains ends the current follow at once: pages get no position until another
// train is picked, or 返回 restores this one exactly as it was.
async function changeTrain(){
  if(followBusy || !session?.trip)return;
  const previous=session;
  try{await saveSession({...previous,active:false,trip:null});}
  catch(e){setMessage('取消跟随失败：'+e.message);return;}
  dropped=previous;revision++;selectionRevision++;selectedKey=null;sourceRows=[];manualRefreshStatus='';
  show('board');setMessage(`已取消跟随 ${previous.trip.name}，点「返回」可恢复`);
}
async function goBack(){
  if(view==='board' && dropped && !session?.trip){
    try{await saveSession({...session,active:dropped.active,trip:dropped.trip});}
    catch(e){setMessage('恢复失败：'+e.message);return;}
    dropped=null;
  }
  setMessage('');home();
}
const home=()=>show(session?.trip?'journey':'board');

// ---- Departure board. Any change of source, line, station or direction reloads by itself;
// `revision` makes the latest request win.
async function loadBoard(){
  const current=++revision,live=sourceMode==='live';
  loading=true;boardError='';sourceRows=[];renderRows();setMessage('');
  try{
    if(live){
      const data=await provider.live();
      if(current!==revision)return;
      if(Math.abs(Date.now()-data.observedAt)>LIVE_TTL)throw new Error('JR 数据时间已过期或设备时钟不准确，请稍后重试');
      sourceRows=[...data.rows].sort((a,b)=>a.name.localeCompare(b.name,'ja',{numeric:true}));
    }else{
      const line=LINES.find(l=>l.id===$('#line').value);
      if(!selectedStation){
        const station=await provider.station($('#station').value);
        if(current!==revision)return;
        const groups=station.groups.filter(g=>g.name.replace(/^ＪＲ|^JR/,'')===line.jp);
        if(!groups.length)throw new Error('该站未提供此线路的时刻表，请换一个车站');
        selectedStation={...station,groups};selectedGroup=groups[0];drawDirections();
      }
      const board=await provider.board(selectedStation,selectedGroup);
      if(current!==revision)return;
      sourceRows=board.rows;
    }
  }catch(e){if(current===revision)boardError=e.message;}
  finally{if(current===revision){loading=false;renderRows(true);}}
}
function drawDirections(){
  $('#direction').replaceChildren(...(selectedStation?.groups||[]).map(group=>{
    const chip=document.createElement('button');chip.dataset.group=group.id;chip.textContent=group.direction;chip.setAttribute('aria-pressed',String(group===selectedGroup));
    chip.onclick=()=>{selectedGroup=group;selectionRevision++;drawDirections();void loadBoard();};
    return chip;
  }));
}
function changeStation(){selectionRevision++;selectedStation=selectedGroup=null;drawDirections();void loadBoard();}
function changeLine(){elementOptions($('#station'),queryStations(LINES.find(l=>l.id===$('#line').value)).map(s=>[s,s]));changeStation();}
function changeSource(mode){
  if(mode===sourceMode)return;
  sourceMode=mode;selectionRevision++;const live=mode==='live';
  for(const b of ui.querySelectorAll('[data-source]'))b.setAttribute('aria-pressed',String(b.dataset.source===mode));
  $('#national').hidden=live;$('#live-direction').hidden=!live;$('#direction').hidden=live;
  void loadBoard();
}
function renderRows(jump=false){
  const live=sourceMode==='live',rows=filterTrainRows(sourceRows,$('#search').value,live?bound:'all'),list=$('#trains');
  if(!rows.some(r=>rowKey(r)===selectedKey))selectedKey=null;
  const cell=(className,text)=>{const span=document.createElement('span');span.className=className;span.append(...typeset(text));return span;};
  const now=Date.now()+9*3600000,minuteNow=Math.floor(now/60000)%1440,items=[];
  let line=null;
  if(!live && rows.length){line=document.createElement('div');line.className='now-line';line.append(...typeset(`现在 ${time(Date.now()).slice(0,5)}`));}
  const at=line?nowIndex(rows,minuteNow):-1;
  for(const [i,r] of rows.entries()){
    if(i===at)items.push(line);
    // Provider text only ever enters through textContent.
    const item=document.createElement('button'),key=rowKey(r);
    item.className='train';item.dataset.key=key;item.setAttribute('role','option');item.setAttribute('aria-selected',String(key===selectedKey));
    if(r.observedAt)item.append(cell('name',r.name),cell('where',r.atStation?`${r.from} 停车中`:`${r.from} → ${r.to}`),cell(r.delay?'tag late':'tag',r.delay?`晚 ${r.delay} 分`:'正点'));
    else{
      item.append(cell('name',r.name),cell('where',r.destination),cell('tag time',`${String(r.hour).padStart(2,'0')}:${String(r.minute).padStart(2,'0')}`));
    }
    item.onclick=()=>{
      selectedKey=key;selectionRevision++;
      for(const other of list.querySelectorAll('.train'))other.setAttribute('aria-selected',String(other===item));
      setMessage('');drawFollowButton();
    };
    items.push(item);
  }
  if(at===rows.length && line)items.push(line);
  if(!items.length){const empty=document.createElement('div');empty.id='trains-empty';empty.textContent=loading?'正在查询…':boardError||(sourceRows.length?'没有符合条件的车次':'暂无车次');items.push(empty);}
  list.replaceChildren(...items);
  // A day's timetable opens at the present, with the last departures still in sight.
  if(jump)list.scrollTop=line?Math.max(0,line.offsetTop-90):0;
  $('#load').disabled=loading;
  print('#trains-label',sourceRows.length?`${rows.length} 列${sourceRows[0].observedAt?` · ${time(sourceRows[0].observedAt).slice(0,5)} 更新`:''}`:'');
  drawFollowButton();
}
async function prepareTrip(row){
  const delay=Number($('#delay').value);
  if(!Number.isFinite(delay)||delay<0||delay>180)throw new Error('晚点分钟数应在 0–180 之间');
  setMessage(`正在读取 ${row.name}…`);
  const trip=row.observedAt?await provider.liveTrip(row,setMessage):await provider.trip(row,setMessage);
  return {...trip,manualDelay:delay,selectionKey:trainSelectionKey(row)};
}

// ---- Journey
function drawStops(trip,position,model){
  const list=$('#stops'),middle=trip.stops.length>2?trip.stops.slice(1,-1):trip.stops;
  const meters=position.completed?trip.route.length:position.coords?position.meters:null,percent=meters===null?null:meters/trip.route.length*100;
  if(stopsKey!==trip.id){
    stopsKey=trip.id;
    list.replaceChildren(...middle.flatMap((stop,i)=>{const node=document.createElement('span');node.textContent=stop.name;return i?['・',node]:[node];}));
  }
  [...list.children].forEach((node,i)=>{
    const next=middle[i]===trip.stops[model.nextIndex],name=next?'next-stop':meters!==null&&middle[i].meters<meters-1?'passed':'';
    if(node.className!==name)node.className=name;
  });
  list.setAttribute('aria-valuenow',(percent??0).toFixed(1));list.setAttribute('aria-valuetext',percent===null?'位置不可用':`全程 ${percent.toFixed(1)}%，${model.title}`);
}
function drawJourney(trip,tracking){
  // While paused the ticket still shows where the train would be; only the page is told nothing.
  const position=estimate(trip),model=journeyStatus(trip,position),from=trip.stops[0],to=trip.stops.at(-1),clock=ms=>time(ms).slice(0,5);
  for(const [id,stop] of [['#from',from],['#to',to]])if($(id).textContent!==stop.name){
    // One box per character: names are spread across the full width of their half.
    $(id).replaceChildren(...[...stop.name].map(c=>{const span=document.createElement('span');span.textContent=c;return span;}));
    $(id).className=stop.name.length>6?'longer':stop.name.length>4?'long':stop.name.length<3?'short':'';
  }
  const stamped=ms=>{const [year,month,day]=jstDate(ms).split('-').map(Number);return {year,month,day};},day=stamped(from.departure);
  print('#departs',`(${clock(from.departure)}発)`);print('#arrives',`(${clock(to.arrival)}着)`);print('#active',trip.name);print('#run-date',`${day.month}月${day.day}日`);
  print('#speed',position.coords?`時速 ${(position.coords.speed*3.6).toFixed(0)}km`:'');
  const next=trip.stops[model.nextIndex]?.name,at=model.targetTime?clock(model.targetTime+(trip.clockOffset||0)):'';
  print('#eta-title',model.phase==='dwell'?`${next} ${model.nextIndex===0?'待发车':'停车中'} ${at}発`:model.phase==='running'?`下一站 ${next} ${at}着`:model.phase==='arrived'?model.title:'位置暂不可用');
  print('#countdown',model.remainingMs===null?'':`剩余 ${formatCountdown(model.remainingMs)}`);
  const delay=model.delayMinutes??(trip.mode==='live'?trip.live?.delay:trip.manualDelay)??0,fix=tracking?resolveWebPosition().coords:null;
  print('#coords',fix?`北纬 ${fix.latitude.toFixed(5)}  东经 ${fix.longitude.toFixed(5)}${fix.altitude===null?'':`  海拔 ${fix.altitude.toFixed(0)}米`}`:'网页收到「定位不可用」');
  print('#quality-text',position.error||`${day.year}.${day.month}.${day.day} ${trip.live?`官方信息 ${time(trip.live.observedAt)}`:'按时刻表推算'}`);
  print('#late',`${delay?`晚点 ${delay}分`:''}${lastRefreshError?' 更新失败':''}`);
  print('#serial',String(seedOf(trip.id)%100000).padStart(5,'0')+'-'+String(trip.stops.length).padStart(2,'0'));
  $('#refresh-live').hidden=trip.mode!=='live';$('#refresh-live').disabled=refreshingLive;setText('#refresh-live',refreshingLive?'刷新中…':'刷新');print('#refresh-status',trip.mode==='live'?manualRefreshStatus:'');
  // The gate line records when this trip was picked up; the box stamp carries the last station passed.
  const entry=stamped(trip.loadedAt);setText('#gate',`${entry.month}.${String(entry.day).padStart(2,'-')} ${clock(trip.loadedAt)}  ${from.name}  入場`);
  const passed=position.coords?trip.stops.filter(stop=>stop.meters<=position.meters+1).at(-1)||from:null;
  const marks=!session.active?['box','暂停',passed?`${passed.name}駅`:'—']:model.phase==='arrived'?['round',`${to.name}駅`,`${day.month}.${String(day.day).padStart(2,'-')}`,'使用済']:tracking?null:['box','停止','无位置'];
  const kind=marks?marks.join('|'):'',stamp=$('#stamp');
  if(kind!==stampKind){
    stampKind=kind;stamp.hidden=!marks;
    if(marks){stamp.dataset.kind=marks[0];stamp.replaceChildren(...marks.slice(1).map(text=>{const span=document.createElement('span');span.textContent=text;return span;}));}
  }
  drawStops(trip,position,model);
}

function draw(){
  if(!ui)return;
  const status=hook.status(),healthy=status.installed&&storageOK,value=resolvePosition(),trip=session?.trip,tracking=!!(session?.active&&value.coords&&healthy);
  if(view==='journey' && !trip){home();return;}
  drawFollowButton();
  setText('#guard',!storageOK?'存储不可用':status.installed?'本页定位已覆盖':'定位覆盖失败');$('#guard').className=healthy?'':'bad';
  const toggle=$('#toggle');toggle.dataset.state=tracking?'active':session?.active?'error':'paused';
  print('#toggle-text',trip?trip.name:'新干线随行');print('#toggle-speed',tracking?`時速 ${(value.coords.speed*3.6).toFixed(0)}km`:session?.active?'位置不可用':trip?'已暂停':'');
  const summary=tracking?`正在跟随 ${trip.name}`:session?.active?'跟随已开启，位置暂不可用':trip?`${trip.name} 已暂停`:'尚未跟随列车';
  toggle.title=summary;toggle.setAttribute('aria-label',`随行：${summary}；展开车票`);
  if($('article').hidden)return;
  if(view!=='journey')$('#refresh-live').hidden=true;
  if(view==='journey')drawJourney(trip,tracking);
  if(view==='settings'){
    const estimated=session?.accuracyMode==='estimated',[low,high]=accuracyRange(session?.accuracyRange);
    $('#accuracy').value=estimated?'estimated':'marker';$('#range').hidden=estimated;
    for(const [id,v] of [['#range-low',low],['#range-high',high]])if(ui.activeElement!==$(id))$(id).value=v;
    $('#range-reset').disabled=low===DEFAULT_RANGE[0]&&high===DEFAULT_RANGE[1];
    setText('#precision',value.coords?`当前 ${resolveWebPosition().coords.accuracy.toFixed(1)} 米 · 推算范围 ${(value.coords.accuracy/1000).toFixed(1)} 公里`:'');
    setText('#count',`本页定位请求 ${status.gets} 次 · 订阅 ${status.watchCalls} 次（活动 ${status.activeWatches}）· 成功 ${status.successes} · 失败 ${status.failures}`);
  }
}

function mount(){
  const host=document.createElement('div');
  host.id='shinkansen-follow-panel';
  host.style.cssText='position:fixed;left:0;top:0;z-index:2147483647;display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-end;box-sizing:border-box;pointer-events:none;gap:10px;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));width:100%;height:100%;height:100dvh;';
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
  ui.innerHTML=PANEL_HTML;
  document.documentElement.append(host);
  elementOptions($('#line'),LINES.map(l=>[l.id,l.name.replace('新干线','')]));elementOptions($('#station'),queryStations(LINES[0]).map(s=>[s,s]));
  const setOpen=open=>{$('article').hidden=!open;$('#toggle').hidden=open;$('#toggle').setAttribute('aria-expanded',String(open));if(open&&view===null)home();else draw();$(open?'#close':'#toggle').focus({preventScroll:true});};
  $('#toggle').onclick=()=>setOpen(true);$('#close').onclick=()=>setOpen(false);
  $('#open-settings').onclick=()=>show('settings');
  $('#change').onclick=changeTrain;$('#back').onclick=goBack;
  for(const b of ui.querySelectorAll('[data-source]'))b.onclick=()=>changeSource(b.dataset.source);
  for(const b of ui.querySelectorAll('[data-bound]'))b.onclick=()=>{
    bound=b.dataset.bound;selectionRevision++;for(const other of ui.querySelectorAll('[data-bound]'))other.setAttribute('aria-pressed',String(other===b));renderRows(true);
  };
  $('#line').onchange=changeLine;$('#station').onchange=changeStation;$('#load').onclick=()=>void loadBoard();
  $('#search').oninput=()=>{selectionRevision++;renderRows();};
  $('#delay').onchange=()=>{selectionRevision++;const delay=Number($('#delay').value);setMessage(!Number.isFinite(delay)||delay<0||delay>180?'晚点分钟数应在 0–180 之间':'');};
  // Shown at once and saved in order, so finishing one field never undoes what is being
  // typed in the other; draw() leaves the focused field alone.
  let saving=Promise.resolve();
  const saveAccuracy=(range=[$('#range-low').value,$('#range-high').value])=>{
    const change={accuracyMode:$('#accuracy').value,accuracyRange:accuracyRange(range)};
    session={...session,...change};draw();
    saving=saving.then(async()=>{
      await saveSession({...await storage.get(SESSION_KEY),...change});
      setMessage(change.accuracyMode==='estimated'?'网页将收到列车推算范围':`网页精度在 ${change.accuracyRange.join('–')} 米之间波动`);draw();
    }).catch(e=>setMessage('精度设置保存失败：'+e.message));
  };
  for(const id of ['#accuracy','#range-low','#range-high'])$(id).onchange=()=>saveAccuracy();
  $('#range-reset').onclick=()=>saveAccuracy(DEFAULT_RANGE);
  $('#start').onclick=toggleFollow;
  $('#refresh-live').onclick=()=>refreshLive({force:true});
  draw();setInterval(draw,1000);
  const menu=typeof GM_registerMenuCommand==='function'?GM_registerMenuCommand:GMAPI.registerMenuCommand?.bind(GMAPI);
  if(menu)menu('显示新干线随行面板',()=>setOpen(true));
}
if(window.top===window.self){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
}
