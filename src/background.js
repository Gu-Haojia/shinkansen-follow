import { estimate } from './core.js';
import { Provider } from './providers.js';
import { TabEmulator, explain } from './debugger.js';
import { chromeMajor, geolocationCommand, mobileCommands, seedOf } from './emulation.js';
const BASIC_KEY='shinkansen-basic-geo-v1';
import { SESSION_KEY, TABS_KEY, storage, request, time } from './platform.js';

const emulator=new TabEmulator(chrome.debugger);
const provider=new Provider(request,storage);
let session=null, ticker=null, refreshing=null, basicReported=false;

const currentCommand=()=>geolocationCommand(session?.active?estimate(session.trip):{error:'paused'},{mode:session?.accuracyMode,range:session?.accuracyRange,seed:seedOf(session?.trip?.id)});

async function persist() {
  await chrome.storage.session.set({[TABS_KEY]:emulator.snapshot()});
  const active=emulator.tabs.size>0;
  if (active && !ticker) ticker=setInterval(tick,1000);
  if (!active && ticker) { clearInterval(ticker); ticker=null; }
}
function badge(tabId) {
  const {geo,mobile}=emulator.state(tabId);
  chrome.action.setBadgeBackgroundColor({tabId,color:'#2f9e77'}).catch(()=>{});
  chrome.action.setBadgeText({tabId,text:geo&&mobile?'GM':geo?'G':mobile?'M':''}).catch(()=>{});
}
async function tick() {
  const lost=await emulator.broadcast(currentCommand());
  // This Chrome only accepts latitude, longitude and accuracy: let the panel say so.
  if (emulator.basicGeo && !basicReported) { basicReported=true; await chrome.storage.session.set({[BASIC_KEY]:true}); }
  if (lost.length) { lost.forEach(badge); await persist(); }
}

// Runs on every service worker start: reload state and re-claim tabs that were being emulated.
const ready=(async()=>{
  session=await storage.get(SESSION_KEY);
  const saved=(await chrome.storage.session.get(TABS_KEY))[TABS_KEY]||{};
  for (const [id,want] of Object.entries(saved)) {
    const tabId=Number(id);
    emulator.inherit(tabId,want.filter);
    try {
      if (want.mobile) await emulator.setMobile(tabId,true,mobileSpec());
      if (want.geo) await emulator.setGeo(tabId,true,currentCommand());
    } catch { /* Tab is gone or no longer debuggable. */ }
    badge(tabId);
  }
  await persist();
  chrome.alarms.create('refresh',{periodInMinutes:0.5});
})();

function mobileSpec() {
  return mobileCommands({major:chromeMajor(navigator.userAgent),brands:navigator.userAgentData?.brands});
}
async function setTab({tabId,geo,mobile}) {
  try {
    if (typeof mobile==='boolean' && mobile!==emulator.state(tabId).mobile) {
      await emulator.setMobile(tabId,mobile,mobileSpec());
      // Sites choose their layout from the request headers, so reload under the new identity.
      await chrome.tabs.reload(tabId).catch(()=>{});
    }
    if (typeof geo==='boolean' && geo!==emulator.state(tabId).geo) await emulator.setGeo(tabId,geo,currentCommand());
    return {ok:true,tab:emulator.state(tabId)};
  } catch (e) {
    return {ok:false,error:explain(e),tab:emulator.state(tabId)};
  } finally { badge(tabId); await persist(); }
}

async function refreshLive({force=false}={}) {
  if (refreshing) return refreshing;
  refreshing=(async()=>{
    try {
      const original=await storage.get(SESSION_KEY);
      if (original?.trip?.mode!=='live' || (!force && !original.active)) return {};
      const live=await provider.live({force});
      const row=live.rows.find(r=>r.name===original.trip.name);
      const latest=await storage.get(SESSION_KEY);
      if (latest?.trip?.id!==original.trip.id) return {};
      if (latest.trip.live?.observedAt>live.observedAt) return {status:'已是最新 · '+time(latest.trip.live.observedAt)};
      await storage.set(SESSION_KEY,{...latest,refreshError:'',trip:{...latest.trip,live:row || {missing:true,observedAt:live.observedAt}}});
      return {status:(live.observedAt>(original.trip.live?.observedAt||0)?'已更新 · ':'已是最新 · ')+time(live.observedAt)};
    } catch (e) {
      const latest=await storage.get(SESSION_KEY).catch(()=>null);
      if (latest?.trip) await storage.set(SESSION_KEY,{...latest,refreshError:e.message}).catch(()=>{});
      return {status:'刷新失败，请重试',error:e.message};
    } finally { refreshing=null; }
  })();
  return refreshing;
}

chrome.storage.onChanged.addListener((changes,area)=>{
  if (area!=='local' || !changes[SESSION_KEY]) return;
  session=changes[SESSION_KEY].newValue ?? null;
  void ready.then(tick);
});
chrome.runtime.onMessage.addListener((message,_sender,respond)=>{
  const handler={
    'get-tab':async()=>({ok:true,tab:emulator.state(message.tabId)}),
    'set-tab':()=>setTab(message),
    'refresh-live':()=>refreshLive({force:!!message.force}),
  }[message?.type];
  if (!handler) return false;
  ready.then(handler).then(respond,e=>respond({ok:false,error:e.message}));
  return true;
});
// Fired when the user dismisses Chrome's debugging infobar or the tab goes away.
chrome.debugger.onDetach.addListener(async({tabId})=>{
  await ready;
  if (tabId!==undefined && emulator.forget(tabId)) { badge(tabId); await persist(); }
});
chrome.tabs.onRemoved.addListener(async tabId=>{ await ready; if (emulator.forget(tabId)) await persist(); });
chrome.tabs.onUpdated.addListener((tabId,info)=>{ if (info.status==='loading') void ready.then(()=>badge(tabId)); });
chrome.alarms.onAlarm.addListener(()=>{ void ready.then(()=>refreshLive()); });
