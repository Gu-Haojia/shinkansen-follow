import { TRACK_DATA } from '../src/track-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { jstDate,midnight,hhmm,datedStops,makeRoute,motion,estimate,distance,LIVE_TTL } from '../src/core.js';
import { stationPath,LINES } from '../src/network.js';
import { parseLive,parseNext,parseBoard,parseStation } from '../src/providers.js';

const base=midnight('2026-09-05');
function fixture(mode='schedule'){
  const route=makeRoute([[139,35],[139.5,35],[140,35]]);
  return {geometrySource:TRACK_DATA.meta.id,id:'test',name:'试验1号',mode,clockOffset:0,loadedAt:base,route,
    waypoints:[{name:'A',meters:0},{name:'B',meters:route.length/2},{name:'C',meters:route.length}],
    stops:[{name:'A',arrival:base,departure:base,meters:0},{name:'B',arrival:base+600000,departure:base+720000,meters:route.length/2},{name:'C',arrival:base+1320000,departure:base+1320000,meters:route.length}]};
}
test('JST service day is independent of host timezone',()=>{
  assert.equal(jstDate(Date.parse('2026-09-04T15:00:00Z')),'2026-09-05');
  assert.equal(jstDate(base-1),'2026-09-04');
  assert.throws(()=>midnight('2026-02-30'));
});
test('HHMM is distinct from JR minutes since midnight',()=>{
  assert.equal(hhmm('732'),452);assert.equal(hhmm('2502'),1502);assert.equal(hhmm(null),null);
  for(const t of ['1267','3000','xx','']){if(t==='')assert.equal(hhmm(t),null);else assert.throws(()=>hhmm(t));}
});
test('arrival, dwell, midnight rollover and invalid non-night ordering',()=>{
  const s=datedStops([{stationName:'A',arrivalTime:null,departureTime:'2350'},{stationName:'B',arrivalTime:'010',departureTime:'012'},{stationName:'C',arrivalTime:'030',departureTime:null}],'2026-09-05');
  assert.equal(s[1].arrival,base+(24*60+10)*60000);assert.equal(s[1].departure-s[1].arrival,120000);
  assert.throws(()=>datedStops([{stationName:'A',departureTime:'1300'},{stationName:'B',arrivalTime:'1200'}],'2026-09-05'));
});
test('all ten routes connect both ways and branches avoid geographic shortcuts',()=>{
  assert.equal(LINES.length,10);
  for(const l of LINES){assert.deepEqual(stationPath(l.stations[0],l.stations.at(-1)),l.stations);assert.deepEqual(stationPath(l.stations.at(-1),l.stations[0]),[...l.stations].reverse());}
  assert(stationPath('東京','秋田').includes('盛岡'));
  assert(stationPath('東京','新庄').includes('福島'));
  assert(stationPath('東京','敦賀').includes('高崎'));
  assert(stationPath('新大阪','鹿児島中央').includes('博多'));
  assert.throws(()=>stationPath('博多','長崎'));
});
test('route validation and physical distances',()=>{
  assert(Math.abs(distance([0,0],[1,0])-111195)<10);
  assert.throws(()=>makeRoute([[0,0],[NaN,1]]));assert.throws(()=>makeRoute([[0,0],[0,0]]));
});
test('motion integrates exactly to total segment and accelerates from zero',()=>{
  assert.equal(motion(0,600).progress,0);assert.equal(motion(1,600).progress,1);
  assert.equal(motion(0,600).derivative,0);assert.equal(motion(1,600).derivative,0);
  assert(Math.abs(motion(.5,600).progress-.5)<1e-10);
});
test('a train followed before departure waits at its first station',()=>{
  const trip={...fixture(),loadedAt:base-14*3600000},origin=estimate(fixture(),base+1).coords;
  for(const ahead of [1,60000,13*3600000]){
    const p=estimate(trip,base-ahead);
    assert.equal(p.error,undefined);assert.equal(p.coords.speed,0);assert.equal(p.progress,0);assert.equal(p.timing.phase,'dwell');assert.equal(p.timing.nextIndex,0);
    assert(distance([p.coords.longitude,p.coords.latitude],[origin.longitude,origin.latitude])<1);
  }
  assert(estimate(trip,base+100000).coords.speed>0,'and leaves on time');
  // A manual delay holds it there for as long; an old timetable still expires after its run.
  assert.equal(estimate({...trip,manualDelay:5},base+200000).coords.speed,0);
  assert.match(estimate(trip,base+1320000+3*3600000+1).error,/过期/);
});
test('after terminal never generates fake running coordinates',()=>{
  const trip=fixture();assert.match(estimate(trip,base+1320001).error,/终点/);
});
test('positions move continuously and stop at scheduled platforms',()=>{
  const trip=fixture();const a=estimate(trip,base+100000),b=estimate(trip,base+200000);
  assert(b.coords.longitude>a.coords.longitude);assert(a.coords.speed>0);
  const stop=estimate(trip,base+650000);assert.equal(stop.coords.speed,0);assert(Math.abs(stop.coords.heading-90)<1,"a standing train keeps the track bearing");assert.equal(stop.coords.longitude,139.5);
});
test('manual delay shifts scheduled progression',()=>{
  const a=fixture(),b={...a,manualDelay:2};
  assert.deepEqual(estimate(a,base+200000).coords,estimate(b,base+320000).coords);
});
test('live station report holds until scheduled departure then continues without waiting',()=>{
  const trip=fixture('live');trip.live={observedAt:base+200000,from:'B',to:'B',atStation:true,delay:0};
  assert.equal(estimate(trip,base+200000).coords.longitude,139.5);
  assert.equal(estimate(trip,base+200000).coords.speed,0);
  assert(estimate(trip,base+200000+LIVE_TTL+1).coords);
  assert(estimate(trip,base+730000).coords.longitude>139.5);
});
test('a current live segment bounds all extrapolation, including reverse travel',()=>{
  const trip=fixture('live');trip.live={observedAt:base+200000,from:'B',to:'C',atStation:false,delay:0};
  const p=estimate(trip,base+200000);assert.equal(p.coords.longitude,139.5);assert.equal(p.coords.speed,0);
  trip.live={...trip.live,from:'C',to:'B'};assert.equal(estimate(trip,base+200000).coords.longitude,139.5);
});
test('missing train and unknown section never fall back to schedule',()=>{
  const trip=fixture('live');trip.live={observedAt:base+200000,missing:true};assert.match(estimate(trip,base+200000).error,/已无/);
  trip.live={observedAt:base+200000,from:'x',to:'y'};assert.match(estimate(trip,base+200000).error,/不在/);
});
test('JR section station is previous station in the travel direction',()=>{
  const json={trainLocationInfo:{datetime:base/1000,atStation:{bounds:{1:[],2:[]}},betweenStation:{bounds:{1:[{station:'3',trains:[{train:'6',trainNumber:'12',delay:2}]}],2:[{station:'3',trains:[{train:'6',trainNumber:'11',delay:0}]}]}}}};
  const rows=parseLive(json).rows;assert.equal(rows[0].to,'品川');assert.equal(rows[1].to,'小田原');assert.equal(rows[0].name,'のぞみ12号');assert.equal(rows[0].delay,2);
  assert.throws(()=>parseLive({}));
});
test('HTML parsers only parse data, never execute provider scripts',()=>{
  const html='<script>alert("x")</script><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"serverTimer":123}}}</script>';
  assert.equal(parseNext(html).serverTimer,123);assert.throws(()=>parseNext('<html>verify</html>'));
});
test('station lookup rejects missing coordinates and matches exact normalized name',()=>{
  const p={lipData:{stationFeatures:[{Name:'小倉(福岡県)',Geometry:[{Type:'point',Coordinates:[130.88,33.88]}],TransitSearchInfo:{Detail:{StationId:'1',StationInfo:{RailGroup:[{RailName:'ＪＲ山陽新幹線'}]}}}}]}};
  assert.equal(parseStation(p,'小倉').code,'1');assert.throws(()=>parseStation(p,'東京'));
});
test('board preserves service date, real train ID and named destination',()=>{
  const p={serverTimer:base,timetableItem:{railName:'ＪＲ東北新幹線',driveDayKind:'2',master:{destination:[{id:'a',name:'仙台'}]},hourTimeTable:[{hour:'8',minTimeTable:[{minute:'5',trainId:'123',trainName:'やまびこ1号',destinationId:'a'}]}]}};
  const b=parseBoard(p,{code:'22828'},{id:'231'},'2026-09-05');assert.equal(b.rows[0].destination,'仙台');assert.equal(b.rows[0].date,'2026-09-05');assert.equal(b.rows[0].id,'22828/231/123');
});
test('station search redirects and same-name conventional stations are handled',()=>{
  const conventional={Name:'新富士(北海道)',Geometry:[{Type:'point',Coordinates:[144,43]}],TransitSearchInfo:{Detail:{StationId:'wrong',RailName:'根室本線'}}};
  const shinkansen={Name:'新富士(静岡県)',Geometry:[{Type:'point',Coordinates:[138.66,35.14]}],TransitSearchInfo:{Detail:{StationId:'right',RailName:'東海道新幹線',StationInfo:{RailGroup:[]}}}};
  assert.equal(parseStation({lipData:{stationFeatures:[conventional,shinkansen]}},'新富士').code,'right');
  const redirected={lipFeature:shinkansen,directionDetail:{directionItem:{routeInfos:[{railName:'ＪＲ東海道新幹線',railGroup:[{groupId:'1341',direction:'新大阪'}]}]}}};
  assert.equal(parseStation(redirected,'新富士').groups[0].id,'1341');
});
