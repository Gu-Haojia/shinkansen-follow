import { TRACK_DATA } from './track-data.js';
import { altitudeAt } from './elevation.js';
export const MINUTE = 60000;
export const JST = 9 * 60 * MINUTE;
export const LIVE_TTL = 150000;
export function randomId() {
  // randomUUID is secure-context-only; getRandomValues also works on ordinary HTTP pages.
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
}
export function jstDate(now = Date.now()) { return new Date(now + JST).toISOString().slice(0, 10); }
export function midnight(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('无效的运行日期');
  const ms = Date.parse(date + 'T00:00:00+09:00');
  if (!Number.isFinite(ms) || jstDate(ms) !== date) throw new Error('无效的运行日期');
  return ms;
}
export function hhmm(s) {
  if (s === null || s === undefined || s === '') return null;
  if (!/^\d{3,4}$/.test(String(s))) throw new Error(`无效时刻 ${s}`);
  const n = Number(s), h = Math.floor(n / 100), m = n % 100;
  if (h > 29 || m > 59) throw new Error(`无效时刻 ${s}`);
  return h * 60 + m;
}
export function datedStops(rows, date) {
  const base = midnight(date); let last = -1, offset = 0;
  return rows.map((s, i) => {
    const a = hhmm(s.arrivalTime), d = hhmm(s.departureTime);
    if (a === null && d === null) throw new Error('停站时刻缺失');
    function absolute(t) {
      if (t === null) return null;
      if (last >= 0 && t + offset < last) {
        // Only a late-night -> early-morning transition is a valid rollover.
        if (last % 1440 < 1200 || t >= 360) throw new Error('时刻表顺序异常');
        offset += 1440;
      }
      last = t + offset;
      return base + last * MINUTE;
    }
    const arrival = absolute(a), departure = absolute(d);
    if (i && arrival === null) throw new Error('途中站缺少到达时刻');
    if (i < rows.length - 1 && departure === null) throw new Error('途中站缺少发车时刻');
    return { name: s.stationName, code: s.stationCode, arrival: arrival ?? departure, departure: departure ?? arrival };
  });
}
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rad = n => n * Math.PI / 180;
export function distance(a, b) {
  const dlat = rad(b[1] - a[1]), dlon = rad(b[0] - a[0]);
  const h = Math.sin(dlat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dlon / 2) ** 2;
  return 6371008.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}
export function bearing(a, b) {
  const dl = rad(b[0] - a[0]);
  return (Math.atan2(Math.sin(dl) * Math.cos(rad(b[1])), Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(dl)) * 180 / Math.PI + 360) % 360;
}
export function makeRoute(points) {
  if (!Array.isArray(points) || points.length < 2) throw new Error('线路坐标不足');
  const cumulative = [0];
  points.forEach((p, i) => {
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) throw new Error('无效线路坐标');
    if (i) cumulative.push(cumulative[i - 1] + distance(points[i - 1], p));
  });
  if (cumulative.at(-1) <= 0) throw new Error('线路长度为零');
  return { points, cumulative, length: cumulative.at(-1) };
}
export function pointAt(route, meters) {
  const d = clamp(meters, 0, route.length);
  let lo=1,hi=route.cumulative.length-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(route.cumulative[mid]<d)lo=mid+1;else hi=mid;}
  const i=lo;
  const a = route.points[i - 1], b = route.points[i];
  const t = (d - route.cumulative[i - 1]) / (route.cumulative[i] - route.cumulative[i - 1] || 1);
  return { longitude: a[0] + (b[0] - a[0]) * t, latitude: a[1] + (b[1] - a[1]) * t, heading: bearing(a, b) };
}
// The saved track is a polyline with a vertex every 70–150 m, so its bearing jumps at each
// one. A train turns continuously: blend the line over a short window so position and
// heading both vary smoothly. The window closes at the ends so termini stay exact.
const BLEND=70;
function blended(route, meters) {
  const d=clamp(meters,0,route.length), w=Math.min(BLEND,d,route.length-d);
  if (w<=0) return pointAt(route,d);
  const a=pointAt(route,d-w), b=pointAt(route,d), c=pointAt(route,d+w);
  return { longitude:(a.longitude+2*b.longitude+c.longitude)/4, latitude:(a.latitude+2*b.latitude+c.latitude)/4, heading:b.heading };
}
export function trackPointAt(route, meters) {
  const d=clamp(meters,0,route.length), p=blended(route,d), step=Math.min(10,route.length/4);
  const from=blended(route,Math.max(0,d-step)), to=blended(route,Math.min(route.length,d+step));
  return { ...p, heading:bearing([from.longitude,from.latitude],[to.longitude,to.latitude]) };
}
// A normalized acceleration/cruise/deceleration profile; integral is exactly one.
export function motion(f, durationSeconds) {
  const r = Math.min(0.15, 40 / durationSeconds), c = 1 / (1 - r), t = clamp(f, 0, 1);
  if (t < r) return { progress: c * t * t / (2 * r), derivative: c * t / r };
  if (t > 1 - r) return { progress: 1 - c * (1 - t) ** 2 / (2 * r), derivative: c * (1 - t) / r };
  return { progress: c * (t - r / 2), derivative: c };
}
// Train-like speed profile for one stop-to-stop run. Traction is constant up to a
// base speed and power-limited above it (N700-class figures); braking is a steady
// service rate. The cruise speed is solved so the run covers exactly `meters` in
// `seconds`, which keeps every arrival on the timetable.
const TRACTION=0.72, BASE_SPEED=25, BRAKING=0.5, SPEED_CEILING=100;
const accelTime=v=>v<=BASE_SPEED?v/TRACTION:BASE_SPEED/TRACTION+(v*v-BASE_SPEED**2)/(2*TRACTION*BASE_SPEED);
const accelDistance=v=>v<=BASE_SPEED?v*v/(2*TRACTION):BASE_SPEED**2/(2*TRACTION)+(v**3-BASE_SPEED**3)/(3*TRACTION*BASE_SPEED);
const accelSpeedAt=t=>t<=BASE_SPEED/TRACTION?TRACTION*t:Math.sqrt(BASE_SPEED**2+2*TRACTION*BASE_SPEED*(t-BASE_SPEED/TRACTION));
function seeded(seed){
  let h=2166136261;for(const c of String(seed))h=Math.imul(h^c.charCodeAt(0),16777619);
  return ()=>{h=Math.imul(h^(h>>>15),2246822507);h=Math.imul(h^(h>>>13),3266489909);h^=h>>>16;return (h>>>0)/4294967296;};
}
// Cruise wander: gradients, curve limits and the driver chasing the ATC ceiling, then a
// faint fast ripple. Each wave completes whole cycles within the cruise, so it starts and
// ends at the solved speed and adds no distance.
const WAVES=[[240,.022],[95,.012],[41,.006],[11,.002]];
const profiles=new Map();
function sectionProfile(meters,seconds,seed){
  const key=meters+'|'+seconds+'|'+seed;
  if(profiles.has(key))return profiles.get(key);
  let profile=null;
  if(meters>0 && seconds>0){
    const covered=v=>accelDistance(v)+v*v/(2*BRAKING)+v*(seconds-accelTime(v)-v/BRAKING);
    let lo=0,hi=SPEED_CEILING;
    // Above this speed there is no time left to cruise.
    for(let n=0;n<50;n++){const mid=(lo+hi)/2;if(accelTime(mid)+mid/BRAKING<seconds)lo=mid;else hi=mid;}
    const limit=lo;
    if(covered(limit)>=meters){
      lo=0;hi=limit;
      for(let n=0;n<60;n++){const mid=(lo+hi)/2;if(covered(mid)<meters)lo=mid;else hi=mid;}
      const cruise=(lo+hi)/2,rise=accelTime(cruise),fall=cruise/BRAKING,hold=seconds-rise-fall,random=seeded(seed);
      const waves=WAVES.map(([period,amplitude])=>({cycles:Math.round(hold/(period*(.8+.4*random()))),amplitude:amplitude*(.6+.8*random())*(random()<.5?-1:1)})).filter(w=>w.cycles>0);
      profile={cruise,rise,fall,hold,riseMeters:accelDistance(cruise),waves};
    }
  }
  if(profiles.size>200)profiles.clear();
  profiles.set(key,profile);return profile;
}
// Same contract as motion(): progress and its derivative over the normalized run.
// Runs the timetable makes physically impossible fall back to the plain trapezoid.
export function sectionMotion(f,seconds,meters,seed=''){
  const p=sectionProfile(meters,seconds,seed);
  if(!p)return motion(f,seconds);
  const t=clamp(f,0,1)*seconds,scale=seconds/meters;
  if(t<p.rise){
    const v=accelSpeedAt(t);
    return {progress:accelDistance(v)/meters,derivative:v*scale};
  }
  if(t>seconds-p.fall){
    const left=seconds-t;
    return {progress:1-BRAKING*left*left/(2*meters),derivative:BRAKING*left*scale};
  }
  const u=p.hold>0?(t-p.rise)/p.hold:0;
  let wander=0,drift=0;
  for(const w of p.waves){const angle=2*Math.PI*w.cycles*u;wander+=w.amplitude*Math.sin(angle);drift+=w.amplitude*(1-Math.cos(angle))/(2*Math.PI*w.cycles);}
  return {progress:(p.riseMeters+p.cruise*p.hold*(u+drift))/meters,derivative:p.cruise*(1+wander)*scale};
}
const sectionSeed=(trip,a,b)=>`${trip.name||''}|${a.name}|${b.name}`;
export function schedulePosition(trip, now) {
  const stops = trip.stops, first = stops[0], last = stops.at(-1);
  // Followed ahead of time, the passenger is already on the platform of the first station.
  if (now < first.departure) return { meters:first.meters, speed:0, section:`${first.name} 待发车`, phase:'dwell', currentIndex:0, nextIndex:0 };
  if (now > last.arrival) return null;
  for (let i = 0; i < stops.length; i++) {
    const a = stops[i], b = stops[i + 1];
    if (now >= a.arrival && now < a.departure) return { meters:a.meters, speed:0, section:`${a.name} 停站`, phase:'dwell', currentIndex:i, nextIndex:i };
    if (b && now >= a.departure && now < b.arrival) {
      const sec = (b.arrival - a.departure) / 1000;
      const m = sectionMotion((now - a.departure) / (sec * 1000), sec, b.meters - a.meters, sectionSeed(trip, a, b));
      return { meters:a.meters+(b.meters-a.meters)*m.progress, speed:(b.meters-a.meters)/sec*m.derivative, section:`${a.name} → ${b.name}`, phase:'running', currentIndex:null, nextIndex:i+1 };
    }
  }
  return { meters:last.meters, speed:0, section:`${last.name} 到站`, phase:'arrived', currentIndex:stops.length-1, nextIndex:stops.length-1 };
}
// Convert a point on the saved route back to its timetable time, using the
// inverse of the same speed profile used by schedulePosition.
function scheduleTimeAt(trip,meters,boundary){
  const stop=trip.stops.find(s=>Math.abs(s.meters-meters)<.001);
  if(stop)return boundary==='departure'?stop.departure:stop.arrival;
  for(let i=1;i<trip.stops.length;i++){
    const a=trip.stops[i-1],b=trip.stops[i];
    if(meters>a.meters && meters<b.meters){
      const duration=b.arrival-a.departure,target=(meters-a.meters)/(b.meters-a.meters);
      let lo=0,hi=1;
      for(let n=0;n<40;n++){const mid=(lo+hi)/2;if(sectionMotion(mid,duration/1000,b.meters-a.meters,sectionSeed(trip,a,b)).progress<target)lo=mid;else hi=mid;}
      return a.departure+(lo+hi)/2*duration;
    }
  }
  return meters<=0?trip.stops[0].departure:trip.stops.at(-1).arrival;
}
export function tripMotion(trip,now){
  const stops=trip.stops,first=stops[0],last=stops.at(-1),live=trip.live;
  const delayMinutes=trip.mode==='live'?(live?.delay||0):(trip.manualDelay||0);
  let delayMs=delayMinutes*MINUTE;
  if(trip.mode==='live'){
    if(!live || !Number.isFinite(live.observedAt) || now<live.observedAt-MINUTE)return {error:'实时数据时间异常，请刷新'};
    if(live.missing)return {error:'官方列表中已无此列车；定位已拦截'};
    const a=trip.waypoints.find(w=>w.name===live.from),b=trip.waypoints.find(w=>w.name===live.to);
    if(!a || !b)return {error:'官方区间不在本次路径中；定位已拦截'};
    if(live.atStation){
      const index=stops.findIndex(s=>s.name===live.from),stop=stops[index];
      if(stop){
        if(index===stops.length-1)return {error:'列车已到达终点；定位已拦截',completed:true};
        // A late station report anchors departure at the report time. The
        // same report then advances normally instead of holding forever.
        delayMs=Math.max(delayMs,live.observedAt-stop.departure);
        if(now<stop.departure+delayMs)return {meters:a.meters,speed:0,section:`${stop.name} 停站`,phase:'dwell',currentIndex:index,nextIndex:index,delayMs,delayMinutes};
      }else delayMs=live.observedAt-scheduleTimeAt(trip,a.meters,'departure');
    }else{
      const atReport=schedulePosition(trip,clamp(live.observedAt-delayMs,first.departure,last.arrival));
      const lo=Math.min(a.meters,b.meters),hi=Math.max(a.meters,b.meters);
      const anchored=clamp(atReport.meters,lo,hi);
      const departed=atReport.phase==='dwell' && stops[atReport.currentIndex]?.name===live.from;
      if(departed || Math.abs(anchored-atReport.meters)>.001)delayMs=live.observedAt-scheduleTimeAt(trip,anchored,anchored<atReport.meters?'arrival':'departure');
    }
  }
  // Official information corrects the timetable at its observation time.
  // Between reports, arrivals, dwell and departures all advance on that clock.
  const p=schedulePosition(trip,now-delayMs);
  if(!p)return {error:'列车已到达终点；定位已拦截',completed:true};
  return {...p,delayMs,delayMinutes};
}
export function estimate(trip, localNow = Date.now()) {
  if (!trip || !trip.route || !trip.stops || trip.stops.length < 2) return { error: '尚未选择车次；定位已拦截' };
  if (trip.geometrySource !== TRACK_DATA.meta.id) return { error: '轨道数据已更新，请重新读取车次；旧直线路径已拦截' };
  const now = localNow + (trip.clockOffset || 0);
  // A day's timetable stays good until its own train has run, however early it was picked.
  const expires = Math.max(trip.loadedAt + 12 * 60 * MINUTE, trip.mode === 'live' ? 0 : trip.stops.at(-1).arrival + 3 * 60 * MINUTE);
  if (now > expires || now < trip.loadedAt - MINUTE) return { error: '时刻表已过期，请重新选择车次' };
  const p=tripMotion(trip,now);if(p.error)return p;
  const {meters,speed,section}=p;
  let accuracy=10000;
  if(trip.mode==='live'){
    const live=trip.live,a=trip.waypoints.find(w=>w.name===live.from),b=trip.waypoints.find(w=>w.name===live.to);
    accuracy=live.atStation && p.phase==='dwell' && trip.stops[p.currentIndex]?.name===live.from?1000:Math.max(10000,Math.abs(b.meters-a.meters));
  }
  // Heading is the track bearing even at a platform: the train still faces down the line.
  const coords = { ...trackPointAt(trip.route, meters), accuracy, speed, altitude: altitudeAt(trip.waypoints, meters), altitudeAccuracy: null };
  return { coords, timestamp: localNow, section, meters, progress: meters / trip.route.length, mode: trip.mode, timing:p };
}
