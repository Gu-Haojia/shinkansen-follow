import { TRACK_DATA } from './track-data.js';
import { makeRoute } from './core.js';
import { normalizeName } from './network.js';
const trackIndex=new Map(TRACK_DATA.segments.map(s=>[s[1]+'|'+s[2],s]));
const decodedTracks=new Map();
function decodeTrack(row){
  const key=row[1]+'|'+row[2];if(decodedTracks.has(key))return decodedTracks.get(key);
  const points=[];let x=0,y=0;
  for(let i=0;i<row[3].length;i+=2){x+=row[3][i];y+=row[3][i+1];points.push([x/1e6,y/1e6]);}
  decodedTracks.set(key,points);return points;
}
export function buildTrackRoute(stationNames){
  const names=stationNames.map(normalizeName),points=[],indices=[0];
  if(names.length<2)throw new Error('轨道路径至少需要两个车站');
  for(let i=1;i<names.length;i++){
    let row=trackIndex.get(names[i-1]+'|'+names[i]),reverse=false;
    if(!row){row=trackIndex.get(names[i]+'|'+names[i-1]);reverse=true;}
    if(!row)throw new Error(`缺少 ${names[i-1]} → ${names[i]} 的已保存轨道；已停止推算`);
    const segment=reverse?[...decodeTrack(row)].reverse():decodeTrack(row);
    if(points.length && (points.at(-1)[0]!==segment[0][0] || points.at(-1)[1]!==segment[0][1]))throw new Error('已保存轨道在车站处不连通；已停止推算');
    for(const p of segment){const last=points.at(-1);if(!last||last[0]!==p[0]||last[1]!==p[1])points.push(p);}
    indices.push(points.length-1);
  }
  const route=makeRoute(points);
  return {route,waypoints:names.map((name,i)=>({name,meters:route.cumulative[indices[i]]})),geometrySource:TRACK_DATA.meta.id};
}
