import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Provider} from '../src/providers.js';
import {LINES,stationPath} from '../src/network.js';
import {makeRoute,pointAt,distance,estimate,midnight} from '../src/core.js';
const geojson=JSON.parse(await readFile(new URL('../data/shinkansen-tracks.geojson',import.meta.url),'utf8'));
const source=JSON.parse(await readFile(new URL('../data/source/N02-25_RailroadSection.geojson',import.meta.url),'utf8')).features;
const origin=midnight('2026-09-05')+12*60*60000;
function nearest(p,lines){let best=Infinity;const cos=Math.cos(p[1]*Math.PI/180);for(const points of lines)for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],x=(b[0]-a[0])*cos,y=b[1]-a[1],d=x*x+y*y;const t=Math.max(0,Math.min(1,d?((p[0]-a[0])*cos*x+(p[1]-a[1])*y)/d:0));best=Math.min(best,distance(p,[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]));}return best;}
function provider(){const p=new Provider(()=>assert.fail('track building must not fetch geocoding'),{get:async()=>null,set:async()=>{}});p.station=async name=>{const f=geojson.features.find(f=>f.properties.from===name||f.properties.to===name);assert(f,name);return {name,coordinate:f.properties.from===name?f.geometry.coordinates[0]:f.geometry.coordinates.at(-1)};};return p;}
const stops=names=>names.map((name,i)=>({name,arrival:origin+i*600000,departure:origin+i*600000}));
test('recorded Maps locations demonstrate the old straight-line deviation',()=>{
 const lines=source.filter(f=>f.properties.N02_003==='東海道新幹線').map(f=>f.geometry.coordinates);
 for(const p of [[138.2422433,34.8925369],[138.0909284,34.8108071]])assert(nearest(p,lines)>4000);
});
test('real Provider trip output stays on the curved Shizuoka–Kakegawa track',async()=>{
 const trip=await provider().makeTrip('回归测试',stops(['静岡','掛川']),origin,'test');trip.clockOffset=0;
 const lines=source.filter(f=>f.properties.N02_003==='東海道新幹線').map(f=>f.geometry.coordinates);
 for(const f of [.2,.4,.5,.6,.8]){const p=estimate(trip,origin+f*600000);assert(p.coords,p.error);const off=nearest([p.coords.longitude,p.coords.latitude],lines);assert(off<.25,`off track by ${off.toFixed(1)}m at ${f}`);}
});
test('every station interval is retained and trips connect through railway junctions',async()=>{
 const p=provider();
 for(const l of LINES){for(const names of [l.stations,[...l.stations].reverse()]){const trip=await p.makeTrip('test',stops(names),origin,'test');assert(trip.route.points.length>names.length*5,l.id);assert.equal(trip.waypoints.length,names.length);for(let i=1;i<trip.waypoints.length;i++)assert(trip.waypoints[i].meters>trip.waypoints[i-1].meters);}}
 for(const [a,b]of [['東京','博多'],['東京','新函館北斗'],['東京','敦賀'],['東京','新庄'],['東京','秋田'],['新大阪','鹿児島中央'],['東京','ガーラ湯沢']]){const trip=await p.makeTrip('test',stops([a,b]),origin,'test');assert.equal(trip.waypoints.length,stationPath(a,b).length);assert(trip.route.points.length>20);}
});
test('track construction uses bundled geometry without station network requests',async()=>{
 const p=new Provider(()=>assert.fail('unexpected network request'),{get:async()=>null,set:async()=>{}});
 p.station=()=>assert.fail('must not geocode any station for geometry');
 const trip=await p.makeTrip('test',stops(['静岡','掛川']),origin,'test');assert(trip.route.points.length>50);
});
test('old straight-line sessions are rejected after the geometry upgrade',()=>{
 const route=makeRoute([[138.4,35],[138,34.8]]);
 const trip={version:1,mode:'schedule',loadedAt:origin,clockOffset:0,route,stops:stops(['静岡','掛川']).map((s,i)=>({...s,meters:i*route.length}))};
 assert.match(estimate(trip,origin+300000).error,/轨道|重新/);
});

test('all 117 decoded intervals follow the original source railway geometry',async()=>{
 const {buildTrackRoute}=await import('../src/tracks.js');
 const mapping={tokaido:['東海道新幹線'],sanyo:['山陽新幹線'],kyushu:['九州新幹線'],nishi:['西九州新幹線'],tohoku:['東北新幹線'],hokkaido:['北海道新幹線'],joetsu:['上越新幹線'],hokuriku:['北陸新幹線'],yamagata:['奥羽線'],akita:['田沢湖線','奥羽線'],gala:['上越新幹線','上越線']};
 assert.equal(geojson.features.length,117);
 for(const f of geojson.features){const {from,to,line}=f.properties;const {route}=buildTrackRoute([from,to]);const lines=source.filter(s=>mapping[line].includes(s.properties.N02_003)).map(s=>s.geometry.coordinates);
   for(const fraction of [0,.17,.53,.87,1]){const p=pointAt(route,route.length*fraction);assert(nearest([p.longitude,p.latitude],lines)<.25,`${from} → ${to} / ${fraction}`);}
 }
 assert.throws(()=>buildTrackRoute(['東京','長崎']),/缺少/);
});
