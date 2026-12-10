// Extension plumbing shared by the service worker and the panel page.
export const SESSION_KEY='shinkansen-session-v1';
export const TABS_KEY='shinkansen-tabs-v1';
const HOSTS=['transit.yahoo.co.jp','traininfo.jr-central.co.jp'];

export const storage={
  get:async(key,fallback=null)=>(await chrome.storage.local.get(key))[key] ?? fallback,
  set:(key,value)=>chrome.storage.local.set({[key]:value}),
};

// Cross-origin reads rely on host_permissions in the manifest.
export async function request(url) {
  if (!HOSTS.includes(new URL(url).hostname)) throw new Error('数据源域名不在允许列表中');
  let response;
  try { response=await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(20000)}); }
  catch (e) { throw new Error(e?.name==='TimeoutError'?'数据源请求超时':'数据源请求失败，请检查联网与扩展的网站访问权限'); }
  if (response.status!==200) throw new Error(`数据源返回 HTTP ${response.status}`);
  if (!HOSTS.includes(new URL(response.url).hostname)) throw new Error('数据源跳转至未知域名');
  return response.text();
}

export const time=ms=>new Date(ms).toLocaleTimeString('zh-CN',{timeZone:'Asia/Tokyo',hour12:false});
