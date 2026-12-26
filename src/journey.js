import { tripMotion } from './core.js';
import { normalizeName } from './network.js';

export function filterTrainRows(rows,search='',bound='all') {
  const q=normalizeName(search).toLowerCase();
  return rows.filter(r=>(bound==='all'||String(r.bound)===bound)&&normalizeName(r.name+' '+(r.destination||'')).toLowerCase().includes(q));
}
// Where "now" falls in a day's departures: the index of the first train still to leave,
// 0 before the first one and rows.length after the last.
export function nowIndex(rows,minutes) {
  const index=rows.findIndex(r=>r.hour*60+r.minute>minutes);
  return index<0?rows.length:index;
}
export function formatCountdown(ms) {
  if(!Number.isFinite(ms)||ms<0)return '—';
  const seconds=Math.ceil(ms/1000),h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60;
  return (h?`${h}:`:'')+`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
}
export function journeyStatus(trip,position,localNow=Date.now()) {
  const unavailable={phase:'unavailable',title:'暂无法估计',remainingMs:null,targetTime:null,nextIndex:null};
  if(!trip)return unavailable;
  const stops=trip.stops,last=stops.length-1;
  if(position?.completed)return {phase:'arrived',title:`已抵达 ${stops[last].name}`,remainingMs:null,targetTime:null,nextIndex:last};
  if(position?.error || !position?.coords)return unavailable;
  const now=localNow+(trip.clockOffset||0),movement=position.timing||tripMotion(trip,now);
  if(movement.completed || movement.phase==='arrived')return {phase:'arrived',title:`已抵达 ${stops[last].name}`,remainingMs:null,targetTime:null,nextIndex:last,delayMinutes:movement.delayMinutes};
  if(movement.error)return unavailable;
  const dwell=movement.phase==='dwell',index=movement.nextIndex,stop=stops[index];
  if(!stop)return unavailable;
  const targetTime=(dwell?stop.departure:stop.arrival)+movement.delayMs-(trip.clockOffset||0);
  return {phase:movement.phase,title:dwell?`${stop.name} · 发车倒计时`:`预计抵达 ${stop.name}`,station:stop.name,remainingMs:Math.max(0,targetTime-localNow),targetTime,nextIndex:index,delayMinutes:movement.delayMinutes};
}
