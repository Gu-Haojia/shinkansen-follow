import test from 'node:test';
import assert from 'node:assert/strict';
import { ELEVATION_DATA } from '../src/elevation-data.js';
import { TRACK_DATA } from '../src/track-data.js';
import { LINES } from '../src/network.js';
import { buildTrackRoute } from '../src/tracks.js';
import { altitudeAt } from '../src/elevation.js';

test('every saved track segment has a rail profile that meets its neighbours at stations',()=>{
  assert.equal(ELEVATION_DATA.meta.trackData,TRACK_DATA.meta.id);
  const stationHeights=new Map();
  for(const [, from, to] of TRACK_DATA.segments){
    const profile=ELEVATION_DATA.profiles[from+'|'+to];
    assert(profile?.length>=2,`${from} → ${to}`);assert(profile.every(Number.isFinite));
    for(const [name,height] of [[from,profile[0]],[to,profile.at(-1)]]){
      if(stationHeights.has(name))assert(Math.abs(stationHeights.get(name)-height)<15,`${name}: ${stationHeights.get(name)} vs ${height}`);
      else stationHeights.set(name,height);
    }
  }
});

test('altitude is defined along whole lines in both directions and never steeper than a railway',()=>{
  for(const line of LINES)for(const stations of [line.stations,[...line.stations].reverse()]){
    const {route,waypoints}=buildTrackRoute(stations);
    let previous=altitudeAt(waypoints,0);
    for(let m=250;m<=route.length;m+=250){
      const h=altitudeAt(waypoints,m);
      assert(Number.isFinite(h),`${line.id} at ${m}`);
      assert(Math.abs(h-previous)/250<.07,`${line.id} at ${m}: ${previous} → ${h}`);
      previous=h;
    }
  }
});

test('known heights come out roughly right and direction does not matter',()=>{
  const down=buildTrackRoute(['高崎','安中榛名','軽井沢']),up=buildTrackRoute(['軽井沢','安中榛名','高崎']);
  const karuizawa=altitudeAt(down.waypoints,down.route.length);
  assert(karuizawa>900 && karuizawa<980,'軽井沢 '+karuizawa);
  assert(altitudeAt(down.waypoints,0)<150);
  assert(Math.abs(altitudeAt(down.waypoints,20000)-altitudeAt(up.waypoints,up.route.length-20000))<1e-6);
  const tokyo=buildTrackRoute(['東京','品川']);assert(altitudeAt(tokyo.waypoints,0)<30);
  assert.equal(altitudeAt([{name:'A',meters:0},{name:'B',meters:10}],5),null);
});
