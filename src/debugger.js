import { basicGeolocationCommand, desktopCommands, GEOLOCATION_FILTER, UNAVAILABLE } from './emulation.js';

// Owns the chrome.debugger sessions. `api` is chrome.debugger (promise style) or a test double.
// A tab stays attached while it has location override or mobile mode enabled; detaching
// restores every Chrome default at once.
export class TabEmulator {
  constructor(api, {protocol='1.3'}={}) { this.api=api; this.protocol=protocol; this.tabs=new Map(); this.inherited=new Map(); this.basicGeo=false; }

  state(tabId) { const t=this.tabs.get(tabId); return {geo:!!t?.geo,mobile:!!t?.mobile}; }
  snapshot() { return Object.fromEntries([...this.tabs].map(([id,t])=>[id,{geo:t.geo,mobile:t.mobile,...(t.filter?{filter:t.filter}:{})}])); }
  // A session that outlived the service worker still has its filter script registered.
  inherit(tabId,filter) { if (filter) this.inherited.set(tabId,filter); }
  geoTabs() { return [...this.tabs].filter(([,t])=>t.geo).map(([id])=>id); }
  forget(tabId) { return this.tabs.delete(tabId); }

  async #attach(tabId) {
    if (this.tabs.has(tabId)) return this.tabs.get(tabId);
    let filter=null;
    try { await this.api.attach({tabId},this.protocol); }
    catch (e) {
      // A restarted service worker may still own the session.
      if (!/already attached/i.test(e?.message||'')) throw new Error(explain(e));
      filter=this.inherited.get(tabId)||null;
    }
    this.inherited.delete(tabId);
    const entry={geo:false,mobile:false,lastGeo:null,filter};
    this.tabs.set(tabId,entry); return entry;
  }
  async #send(tabId,{method,params}) { return this.api.sendCommand({tabId},method,params); }
  async #release(tabId) {
    const entry=this.tabs.get(tabId);
    if (!entry || entry.geo || entry.mobile) return;
    this.tabs.delete(tabId);
    try { await this.api.detach({tabId}); } catch { /* Already gone. */ }
  }

  async setGeo(tabId,on,command=UNAVAILABLE) {
    if (!on) {
      const entry=this.tabs.get(tabId); if (!entry) return;
      entry.geo=false;entry.lastGeo=null;
      if (entry.mobile) {
        await this.#send(tabId,{method:'Emulation.clearGeolocationOverride',params:{}}).catch(()=>{});
        if (entry.filter) await this.#send(tabId,{method:'Page.removeScriptToEvaluateOnNewDocument',params:{identifier:entry.filter}}).catch(()=>{});
        entry.filter=null;
      }
      return this.#release(tabId);
    }
    const entry=await this.#attach(tabId);
    entry.geo=true;
    try { await this.#push(tabId,entry,command); await this.#filter(tabId,entry); }
    catch (e) { entry.geo=false; await this.#release(tabId); throw new Error(explain(e)); }
  }
  async setMobile(tabId,on,commands=[]) {
    if (!on) {
      const entry=this.tabs.get(tabId); if (!entry?.mobile) return;
      entry.mobile=false;
      if (entry.geo) for (const c of desktopCommands()) await this.#send(tabId,c).catch(()=>{});
      return this.#release(tabId);
    }
    const entry=await this.#attach(tabId);
    try { for (const c of commands) await this.#send(tabId,c); entry.mobile=true; }
    catch (e) {
      for (const c of desktopCommands()) await this.#send(tabId,c).catch(()=>{});
      await this.#release(tabId); throw new Error(explain(e));
    }
  }

  // Best effort: the override itself works without the page-side error filter.
  async #filter(tabId,entry) {
    if (entry.filter) return;
    try {
      await this.#send(tabId,{method:'Page.enable',params:{}});
      // runImmediately also covers the documents already open in the tab, exactly once each.
      entry.filter=(await this.#send(tabId,{method:'Page.addScriptToEvaluateOnNewDocument',params:{source:GEOLOCATION_FILTER,runImmediately:true}}))?.identifier ?? 'installed';
    } catch { /* Keep following without it. */ }
  }
  async #push(tabId,entry,command) {
    if (this.basicGeo) command=basicGeolocationCommand(command);
    const key=JSON.stringify(command.params);
    if (key===entry.lastGeo) return;
    try { await this.#send(tabId,command); }
    catch (e) {
      if (this.basicGeo || !/invalid param/i.test(e?.message||'')) throw e;
      this.basicGeo=true; return this.#push(tabId,entry,command);
    }
    entry.lastGeo=key;
  }
  // Returns the tabs whose session turned out to be gone.
  async broadcast(command) {
    const lost=[];
    await Promise.all([...this.tabs].map(async([tabId,entry])=>{
      if (!entry.geo) return;
      try { await this.#push(tabId,entry,command); }
      catch { if (this.tabs.get(tabId)===entry) { this.tabs.delete(tabId); lost.push(tabId); } }
    }));
    return lost;
  }
}

export function explain(error) {
  const message=error?.message||String(error);
  if (/cannot (access|attach)|chrome:\/\/|chrome-extension:\/\/|web store/i.test(message)) return '此页面不允许调试接管（浏览器内置页、扩展页或应用商店）';
  if (/no tab with/i.test(message)) return '标签页已关闭';
  return message;
}
