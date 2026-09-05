// Build offline Shinkansen geometry from MLIT N02. No inferred gap edges.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {LINES,normalizeName} from '../src/network.js';
import {distance,makeRoute,pointAt} from '../src/core.js';
const root=new URL('../',import.meta.url);
const read=async file=>JSON.parse(await readFile(new URL(file,root),'utf8'));
const railInput=await read('data/source/N02-25_RailroadSection.geojson');
const stationInput=await read('data/source/N02-25_Station.geojson');
const railNames={tokaido:['東海道新幹線'],sanyo:['山陽新幹線'],kyushu:['九州新幹線'],nishi:['西九州新幹線'],tohoku:['東北新幹線'],hokkaido:['北海道新幹線'],joetsu:['上越新幹線'],hokuriku:['北陸新幹線'],yamagata:['奥羽線'],akita:['田沢湖線','奥羽線'],gala:['上越新幹線','上越線']};
const specs=[...LINES,{id:'gala',name:'GALA支线',stations:['越後湯沢','ガーラ湯沢']}];
const wantedLines=new Set(Object.values(railNames).flat());
const wantedStations=new Map();
for(const line of specs)for(const name of line.stations){if(!wantedStations.has(name))wantedStations.set(name,new Set());for(const n of railNames[line.id])wantedStations.get(name).add(n);}
const rails=railInput.features.filter(f=>wantedLines.has(f.properties.N02_003));
const stations=stationInput.features.filter(f=>wantedLines.has(f.properties.N02_003)&&wantedStations.has(normalizeName(f.properties.N02_005)));
const nodes=new Map(),edges=new Map();
const key=p=>p.join(',');
const ekey=(a,b)=>a<b?a+'|'+b:b+'|'+a;
function addEdge(a,b,lines){const ak=key(a),bk=key(b);if(ak===bk)return;nodes.set(ak,a);nodes.set(bk,b);const k=ekey(ak,bk);let edge=edges.get(k);if(!edge){edge={a:ak,b:bk,length:distance(a,b),lines:new Set()};edges.set(k,edge);}for(const line of lines)edge.lines.add(line);}
for(const f of rails){if(f.geometry.type!=='LineString')throw Error('Unexpected rail geometry');const c=f.geometry.coordinates;for(let i=1;i<c.length;i++)addEdge(c[i-1],c[i],[f.properties.N02_003]);}
function project(p,a,b){const cos=Math.cos(p[1]*Math.PI/180),x=(b[0]-a[0])*cos,y=b[1]-a[1],den=x*x+y*y;const t=Math.max(0,Math.min(1,den?((p[0]-a[0])*cos*x+(p[1]-a[1])*y)/den:0));const q=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];return {point:q,distance:distance(p,q),t};}
const anchors={},anchorAudit=[];
for(const [name,allowed] of wantedStations){
 const features=stations.filter(f=>normalizeName(f.properties.N02_005)===name&&allowed.has(f.properties.N02_003));
 if(!features.length)throw Error('Missing station '+name);
 // Prefer the platform geometry shared by through-running railway lines.
 const groups=new Map();for(const f of features){const c=f.geometry.coordinates,forward=JSON.stringify(c),reverse=JSON.stringify([...c].reverse()),k=forward<reverse?forward:reverse;const g=groups.get(k)||{coordinates:JSON.parse(k),lines:new Set(),shinkansen:false};g.lines.add(f.properties.N02_003);g.shinkansen ||=f.properties.N02_002==='1';groups.set(k,g);}
 const ranked=[...groups.values()].sort((a,b)=>b.lines.size-a.lines.size||Number(b.shinkansen)-Number(a.shinkansen)||JSON.stringify(a.coordinates).localeCompare(JSON.stringify(b.coordinates)));
 const platform=ranked[0],r=makeRoute(platform.coordinates),mid=pointAt(r,r.length/2),p=[mid.longitude,mid.latitude];
 let best=null;
 for(const [id,e]of edges){if(![...e.lines].some(l=>platform.lines.has(l)))continue;const hit=project(p,nodes.get(e.a),nodes.get(e.b));if(!best||hit.distance<best.distance)best={...hit,id,e};}
 if(!best||best.distance>1)throw Error(`Station ${name} not on source track (${best?.distance}m)`);
 let anchor;if(best.t<1e-10)anchor=nodes.get(best.e.a);else if(best.t>1-1e-10)anchor=nodes.get(best.e.b);else{anchor=best.point;edges.delete(best.id);addEdge(nodes.get(best.e.a),anchor,best.e.lines);addEdge(anchor,nodes.get(best.e.b),best.e.lines);}
 anchors[name]=key(anchor);anchorAudit.push({name,coordinate:anchor,sourcePlatformLines:[...platform.lines],projectionMeters:best.distance});
}
const adj=new Map();for(const [id,e]of edges){for(const [a,b]of [[e.a,e.b],[e.b,e.a]]){if(!adj.has(a))adj.set(a,[]);adj.get(a).push({to:b,e,id});}}
function path(start,end,allowed){
 const dist=new Map([[start,0]]),prev=new Map(),done=new Set(),heap=[];
 function push(item){heap.push(item);let i=heap.length-1;while(i){const p=(i-1)>>1;if(heap[p][0]<=item[0])break;heap[i]=heap[p];i=p;}heap[i]=item;}
 function pop(){const top=heap[0],last=heap.pop();if(heap.length){let i=0;while(i*2+1<heap.length){let c=i*2+1;if(c+1<heap.length&&heap[c+1][0]<heap[c][0])c++;if(heap[c][0]>=last[0])break;heap[i]=heap[c];i=c;}heap[i]=last;}return top;}
 push([0,start]);while(heap.length){const [d,u]=pop();if(done.has(u))continue;done.add(u);if(u===end)break;for(const {to,e}of adj.get(u)||[]){if(![...e.lines].some(l=>allowed.includes(l)))continue;const nd=d+e.length;if(nd<(dist.get(to)??Infinity)){dist.set(to,nd);prev.set(to,u);push([nd,to]);}}}
 if(!done.has(end))throw Error('Disconnected source railway: '+start+' → '+end+' / '+allowed.join(','));
 const ids=[end];while(ids[0]!==start)ids.unshift(prev.get(ids[0]));return ids.map(id=>nodes.get(id));
}
const segments=[],coverage=[];
for(const line of specs){let total=0,vertices=0;for(let i=1;i<line.stations.length;i++){
 const from=line.stations[i-1],to=line.stations[i];let allowed=railNames[line.id];if(line.id==='akita')allowed=to==='秋田'?['奥羽線']:['田沢湖線'];
 const points=path(anchors[from],anchors[to],allowed),r=makeRoute(points),direct=distance(points[0],points.at(-1));
 if(r.length<direct*.999||r.length>direct*3.5)throw Error(`Suspicious detour ${from} → ${to}`);
 total+=r.length;vertices+=points.length;
 segments.push({line:line.id,from,to,points,length:r.length});
 }coverage.push({line:line.id,name:line.name,stations:line.stations.length,segments:line.stations.length-1,vertices,lengthKm:Number((total/1000).toFixed(3))});}
const sourceUrl='https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html';
const archive=await readFile(new URL('data/source/N02-25_GML.zip',root));
const meta={id:'mlit-n02-2025-v1',title:'国土数値情報（鉄道データ）2025年度',publisher:'国土交通省',asOf:'2025-12-31',retrieved:'2026-09-05',url:sourceUrl,license:'CC BY 4.0',licenseUrl:'https://creativecommons.org/licenses/by/4.0/',crs:'JGD2011 geographic longitude/latitude; used as WGS84 approximation, not survey precision',archiveSha256:createHash('sha256').update(archive).digest('hex'),processing:'Selected railway graph edges; station platform midpoints projected onto source edges; shortest paths constrained by named railway. No gap filling or polyline simplification. Runtime coordinates quantized to 1e-6 degree.'};
const geojson={type:'FeatureCollection',metadata:meta,features:segments.map(s=>({type:'Feature',properties:{line:s.line,from:s.from,to:s.to,length:s.length},geometry:{type:'LineString',coordinates:s.points}}))};
await mkdir(new URL('data/',root),{recursive:true});
await writeFile(new URL('data/shinkansen-tracks.geojson',root),JSON.stringify(geojson));
// Delta encoding preserves all route vertices with <0.1m coordinate rounding.
function encode(points){let x=0,y=0;return points.flatMap(p=>{const a=Math.round(p[0]*1e6),b=Math.round(p[1]*1e6),d=[a-x,b-y];x=a;y=b;return d;});}
const packed={meta,segments:segments.map(s=>[s.line,s.from,s.to,encode(s.points)])};
await writeFile(new URL('src/track-data.js',root),'// Generated by scripts/build-tracks.mjs. MLIT N02 2025; CC BY 4.0; processed.\nexport const TRACK_DATA = '+JSON.stringify(packed)+';\n');
await writeFile(new URL('data/track-coverage.json',root),JSON.stringify({meta,coverage,stations:anchorAudit,totalSegments:segments.length,totalVertices:segments.reduce((n,s)=>n+s.points.length,0)},null,2));
console.log(JSON.stringify(coverage,null,2));
console.log('Built',segments.length,'segments, source edges',edges.size);
