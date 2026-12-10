import { followAction, trainSelectionKey } from './follow.js';
import { journeyStatus, formatCountdown, stationTimelineFraction, filterTrainRows } from './journey.js';
import { LINES, queryStations } from './network.js';
import { LIVE_TTL, jstDate, estimate, speedCurve } from './core.js';
import { Provider } from './providers.js';
import { accuracyRange } from './emulation.js';
import { SESSION_KEY, TABS_KEY, storage, request, time } from './platform.js';

// Extension page shown as the toolbar popup or in the side panel. It selects trains and
// writes the session; the service worker (background.js) drives the debugger overrides.
const params=new URLSearchParams(location.search);
const sideView=params.get('view')==='side';
document.documentElement.classList.toggle('side',sideView);
const ui=document;
const send=message=>chrome.runtime.sendMessage(message);
const OFF={geo:false,mobile:false};
let basicGeo=false, session=null, storageOK=true, tabId=null, tabState=OFF, tabBusy=false;
const resolvePosition=()=>session?.active ? estimate(session.trip) : {error:'跟随已暂停或尚未选择车次；已接管的标签页返回定位不可用'};

async function readSession(){try{session=await storage.get(SESSION_KEY);if(session?.active)ui.querySelector('#picker').open=false;}catch(e){storageOK=false;session=null;console.error('Shinkansen storage unavailable',e);}draw();}
// The popup acts on the tab it was opened over; the side panel follows the active tab.
async function resolveTab(){
  try{
    if(params.has('tabId'))tabId=Number(params.get('tabId'));
    else tabId=(await chrome.tabs.query({active:true,currentWindow:true}))[0]?.id ?? null;
    tabState=tabId===null?OFF:(await send({type:'get-tab',tabId})).tab;
    basicGeo=!!(await chrome.storage.session.get('shinkansen-basic-geo-v1'))['shinkansen-basic-geo-v1'];
  }catch{tabState=OFF;}
  draw();
}
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local' && changes[SESSION_KEY]){session=changes[SESSION_KEY].newValue ?? null;draw();}
  if(area==='session' && changes['shinkansen-basic-geo-v1']){basicGeo=!!changes['shinkansen-basic-geo-v1'].newValue;draw();}
  if(area==='session' && changes[TABS_KEY]){tabState=changes[TABS_KEY].newValue?.[tabId] || OFF;draw();}
});
if(sideView)chrome.tabs.onActivated.addListener(()=>{void resolveTab();});
async function setTab(change){
  if(tabId===null)throw new Error('没有可接管的标签页');
  const result=await send({type:'set-tab',tabId,...change});
  if(result.tab)tabState=result.tab;
  if(!result.ok)throw new Error(result.error);
}
async function toggleTab(kind){
  if(tabBusy)return;
  tabBusy=true;draw();
  try{
    await setTab({[kind]:!tabState[kind]});
    setMessage(kind==='geo'?(tabState.geo?'已接管此标签页的定位':'此标签页已恢复浏览器原有定位'):(tabState.mobile?'移动模式已开启，页面已重新加载':'移动模式已关闭，页面已重新加载'));
  }catch(e){setMessage(e.message);}
  finally{tabBusy=false;draw();}
}

const provider=new Provider(request,storage);
let sourceRows=[], selectedStation=null, selectedGroup=null, revision=0, selectionRevision=0, busy=false;
let journeyKey=null, lastTimelineInteraction=0, sourceMode='live', selectedKey=null, chartKey=null, chartPeak=1;
const rowKey=row=>row.id||row.name;
let followBusy=false,refreshingLive=false,manualRefreshStatus='';
function selectedTrain(){
  return sourceRows.find(row=>rowKey(row)===selectedKey);
}
function drawFollowButton(){
  const button=ui.querySelector('#start'),action=followAction(session,selectedTrain()),active=!!session?.active;
  button.textContent=followBusy?'处理中…':action==='pause'?'暂停跟随':action==='resume'?'继续跟随':'跟随所选车次';
  button.dataset.active=String(action==='pause');button.setAttribute('aria-checked',String(active));
  button.disabled=followBusy || action==='none' || (action!=='pause' && !storageOK);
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
      if(!storageOK)throw new Error('扩展存储不可用');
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
      await saveSession({active:true,accuracyMode:latest?.accuracyMode||'range',accuracyRange:latest?.accuracyRange,trip});
      manualRefreshStatus='';setMessage(trip.serviceComment?'运行日备注：'+trip.serviceComment:'');
      ui.querySelector('#start').blur();ui.querySelector('#picker').open=false;window.scrollTo(0,0);
      // One click also takes over the tab in front, so the page sees the train right away.
      if(!tabState.geo)try{await setTab({geo:true});}catch(e){setMessage('已开始跟随，但此标签页未接管定位：'+e.message);}
    }
  }catch(e){
    if(pausing)session={...session,active:false};
    setMessage(pausing?'本页已暂停，同步失败：'+e.message:e.message);
  }finally{followBusy=false;draw();}
}
const setMessage=s=>{ui.querySelector('#message').textContent=s||'';};
async function saveSession(next){
  await storage.set(SESSION_KEY,next);session=next;
}
// Periodic refresh lives in the service worker; this is the manual button.
async function refreshLive(){
  if(refreshingLive)return;
  refreshingLive=true;manualRefreshStatus='';draw();
  try{manualRefreshStatus=(await send({type:'refresh-live',force:true})).status||'';}
  catch{manualRefreshStatus='刷新失败，请重试';}
  finally{refreshingLive=false;draw();}
}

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
  const live=sourceMode==='live';
  for(const b of ui.querySelectorAll('[data-source]'))b.setAttribute('aria-pressed',String(b.dataset.source===sourceMode));
  ui.querySelector('#national').hidden=live;
  ui.querySelector('#live-filters').hidden=!live;
  revision++;sourceRows=[];
  renderRows();
}
function updateLine(){
  const line=LINES.find(l=>l.id===ui.querySelector('#line').value);
  elementOptions(ui.querySelector('#station'),queryStations(line).map(s=>[s,s]));
  resetBoard();
}
function resetBoard(){
  revision++;sourceRows=[];selectedStation=null;
  elementOptions(ui.querySelector('#direction'),[],'先加载方向');
  renderRows();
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
  const live=sourceMode==='live',bound=live?ui.querySelector('#live-direction').value:'all';
  const rows=filterTrainRows(sourceRows,search,bound);
  if(!rows.some(r=>rowKey(r)===selectedKey))selectedKey=null;
  const cell=(className,text)=>{const span=document.createElement('span');span.className=className;span.textContent=text;return span;};
  const list=ui.querySelector('#trains');
  list.replaceChildren(...rows.map(r=>{
    const item=document.createElement('button'),key=rowKey(r);
    item.type='button';item.className='train';item.dataset.key=key;item.setAttribute('role','option');item.setAttribute('aria-selected',String(key===selectedKey));
    // Provider text only ever enters through textContent.
    if(r.observedAt)item.append(cell('name',r.name),cell('where',r.atStation?`${r.from} 停站中`:`${r.from} → ${r.to}`),cell(r.delay?'tag late':'tag',r.delay?`晚 ${r.delay} 分`:'正点'));
    else item.append(cell('name',`${String(r.hour).padStart(2,'0')}:${String(r.minute).padStart(2,'0')}`),cell('where',r.name),cell('tag','→ '+r.destination));
    item.onclick=()=>{
      selectedKey=key;selectionRevision++;
      for(const other of list.children)other.setAttribute('aria-selected',String(other===item));
      drawFollowButton();
    };
    return item;
  }));
  if(!rows.length){
    const empty=document.createElement('div');empty.id='trains-empty';
    empty.textContent=sourceRows.length?'没有符合筛选条件的车次':'先查询车次';list.append(empty);
  }
  ui.querySelector('#trains-label').textContent=(live?'实时车次':'车次 · 查询站发车时间')+(sourceRows.length?` · ${rows.length} 列`:'');
  drawFollowButton();
}
async function loadTrains(){
  const current=++revision;drawFollowButton();setMessage('正在获取车次…');
  if(sourceMode==='live'){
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
// The planned speed for the current run, with the part already covered highlighted.
function drawSpeedChart(trip,position,model){
  const panel=ui.querySelector('#speed-panel'),timing=position.timing;
  const runEnd=model.phase==='dwell'?model.nextIndex+1:model.phase==='running'?model.nextIndex:null;
  const from=trip.stops[runEnd-1],to=trip.stops[runEnd];
  panel.hidden=!from||!to||!timing;
  if(panel.hidden){chartKey=null;return;}
  const X=300,Y=56,TOP=6,y=speed=>Y-1-speed/chartPeak*(Y-1-TOP),key=trip.id+'/'+runEnd;
  const curve=speedCurve(trip,runEnd,120);
  const path=points=>points.map((p,i)=>`${i?'L':'M'}${(p.fraction*X).toFixed(1)} ${y(p.speed).toFixed(1)}`).join('');
  if(key!==chartKey){
    chartKey=key;chartPeak=Math.max(1,...curve.map(p=>p.speed));
    ui.querySelector('#speed-line').setAttribute('d',path(curve));
    ui.querySelector('#speed-area').setAttribute('d',path(curve)+`L${X} ${Y}L0 ${Y}Z`);
    ui.querySelector('#speed-title').textContent=`${from.name} → ${to.name} 速度曲线`;
    ui.querySelector('#speed-peak').textContent=`最高 ${(chartPeak*3.6).toFixed(0)} km/h`;
  }
  const now=Date.now()+(trip.clockOffset||0)-timing.delayMs;
  const fraction=model.phase==='dwell'?0:Math.min(1,Math.max(0,(now-from.departure)/(to.arrival-from.departure)));
  const done=curve.filter(p=>p.fraction<fraction),speed=model.phase==='dwell'?0:position.coords.speed;
  done.push({fraction,speed});
  ui.querySelector('#speed-done').setAttribute('d',path(done));
  const dot=ui.querySelector('#speed-dot');dot.setAttribute('cx',(fraction*X).toFixed(1));dot.setAttribute('cy',y(speed).toFixed(1));
}
function drawJourney(trip,position){
  const section=ui.querySelector('#journey');section.hidden=!trip;
  if(!trip){journeyKey=null;chartKey=null;return;}
  const model=journeyStatus(trip,position),valid=!!position.coords&&!position.error,completed=!!position.completed;
  ui.querySelector('#eta-title').textContent=model.title;
  ui.querySelector('#countdown').textContent=model.remainingMs!==null?formatCountdown(model.remainingMs):model.phase==='arrived'?'已到达':'—';
  const delay=model.delayMinutes?` · 已计入晚点 ${model.delayMinutes} 分`:'';
  ui.querySelector('#eta-note').textContent=model.targetTime?`${model.phase==='dwell'?'停站中':'行驶中'} · 预计 ${time(model.targetTime+(trip.clockOffset||0))} JST${delay}`:model.phase==='arrived'?'本次行程已结束':position.error||'';
  ui.querySelector('#eta').dataset.phase=model.phase;
  if(valid)drawSpeedChart(trip,position,model);else{ui.querySelector('#speed-panel').hidden=true;chartKey=null;}
  const key=trip.id+'/'+trip.stops.length;
  const nodes=ui.querySelector('#station-nodes'),viewport=ui.querySelector('#route-scroll'),canvas=ui.querySelector('#route-canvas');
  if(key!==journeyKey){
    journeyKey=key;nodes.replaceChildren();canvas.style.width=trip.stops.length>4?((trip.stops.length-1)*92+96)+'px':'';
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

function drawSwitch(id,on,disabled){
  const button=ui.querySelector(id);
  button.setAttribute('aria-checked',String(on));button.disabled=disabled;
}
function draw(){
  const value=resolvePosition(),trip=session?.trip,noTab=tabId===null;
  drawFollowButton();
  drawSwitch('#geo',tabState.geo,tabBusy||noTab);drawSwitch('#mobile',tabState.mobile,tabBusy||noTab);
  const refresh=ui.querySelector('#refresh-live');
  refresh.hidden=trip?.mode!=='live';refresh.disabled=refreshingLive;
  refresh.textContent=refreshingLive?'刷新中…':'刷新';
  ui.querySelector('#refresh-status').textContent=trip?.mode==='live'?manualRefreshStatus:'';
  const guard=ui.querySelector('#guard');
  guard.textContent=!storageOK?'存储不可用':noTab?'无可用标签页':tabState.geo?(session?.active&&value.coords?'此标签页跟随中':'此标签页定位已拦截'):'此标签页未接管';
  guard.className=storageOK&&tabState.geo?'pill':storageOK&&!noTab?'pill idle':'pill bad';
  ui.querySelector('#clock').textContent=time(Date.now())+' JST';
  ui.querySelector('#empty').hidden=!!trip;ui.querySelector('#trip').hidden=!trip;
  ui.querySelector('#picker-title').textContent=trip?'更换车次':'选择车次';
  ui.querySelector('#active').textContent=trip?trip.name:'';
  ui.querySelector('#state').textContent=trip?`${trip.stops[0].name} → ${trip.stops.at(-1).name}`:'';
  ui.querySelector('#coords').textContent=value.coords?`${value.coords.latitude.toFixed(5)}, ${value.coords.longitude.toFixed(5)}`:'';
  ui.querySelector('#speed').textContent=value.coords?(value.coords.speed*3.6).toFixed(0):'—';
  drawJourney(session?.active?session.trip:null,value);
  ui.querySelector('#quality-text').textContent=!trip?'':session?.active?(value.error||`时刻表推算${trip.live?' · 同步 '+time(trip.live.observedAt):''}${session.refreshError?' · 更新失败：'+session.refreshError:''}`):'已暂停';
  const estimated=session?.accuracyMode==='estimated',[low,high]=accuracyRange(session?.accuracyRange);
  ui.querySelector('#accuracy').value=estimated?'estimated':'range';
  ui.querySelector('#accuracy-range').hidden=estimated;
  for(const [id,v] of [['#acc-min',low],['#acc-max',high]]){const input=ui.querySelector(id);if(ui.activeElement!==input)input.value=v;}
  ui.querySelector('#precision').textContent=(estimated?'按推算范围上报':`在 ${low}–${high} 米内波动`)+(value.coords?` · 列车推算范围 ${(value.coords.accuracy/1000).toFixed(1)} 公里`:'')+(basicGeo?' · 此 Chrome 版本不接受方向、速度和海拔，请升级':'');
}

function mount(){
  elementOptions(ui.querySelector('#line'),LINES.map(l=>[l.id,l.name]));updateLine();
  ui.querySelector('#geo').onclick=()=>toggleTab('geo');
  ui.querySelector('#mobile').onclick=()=>toggleTab('mobile');
  const side=ui.querySelector('#open-side');
  side.hidden=sideView || !chrome.sidePanel?.open;
  side.onclick=async()=>{
    try{await chrome.sidePanel.open({windowId:(await chrome.windows.getCurrent()).id});window.close();}
    catch(e){setMessage('无法打开侧边栏：'+e.message);}
  };
  for(const b of ui.querySelectorAll('[data-source]'))b.onclick=()=>{if(b.dataset.source!==sourceMode){sourceMode=b.dataset.source;updateMode();}};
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
  ui.querySelector('#delay').onchange=()=>{
    const delay=Number(ui.querySelector('#delay').value);
    if(!Number.isFinite(delay)||delay<0||delay>180){setMessage('晚点分钟数应在 0–180 之间');return;}
    selectionRevision++;
  };
  const saveAccuracy=async()=>{
    const mode=ui.querySelector('#accuracy').value,range=accuracyRange([ui.querySelector('#acc-min').value,ui.querySelector('#acc-max').value]);
    try {const latest=await storage.get(SESSION_KEY);await saveSession({...latest,accuracyMode:mode,accuracyRange:range});setMessage(mode==='estimated'?'精度改为列车推算范围':`精度将在 ${range[0]}–${range[1]} 米内波动`);draw();}
    catch(e){setMessage('精度设置保存失败：'+e.message);}
  };
  for(const id of ['#accuracy','#acc-min','#acc-max'])ui.querySelector(id).onchange=saveAccuracy;
  ui.querySelector('#start').onclick=toggleFollow;
  ui.querySelector('#refresh-live').onclick=refreshLive;
  draw();setInterval(draw,1000);
  void readSession();void resolveTab();
}
mount();
