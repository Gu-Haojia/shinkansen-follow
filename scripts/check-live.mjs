// Opt-in integration check: live network, one anchor per line, no timetable redistribution.
import { Provider } from '../src/providers.js';
import { LINES } from '../src/network.js';
import { jstDate } from '../src/core.js';
const cache=new Map();
const storage={get:async k=>cache.get(k),set:async(k,v)=>{cache.set(k,v);}};
const provider=new Provider(async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('HTTP '+r.status);return r.text();},storage);
let failures=0;
for(const line of LINES){
  try{
    const s=await provider.station(line.stations.at(-1));
    const g=s.groups.find(g=>g.name.replace(/^ＪＲ|^JR/,'')===line.jp);
    if(!g)throw new Error('No matching direction');
    const b=await provider.board(s,g,jstDate());
    if(!b.rows.length)throw new Error('Empty board');
    const row=b.rows[0];
    const p=await provider.page(`https://transit.yahoo.co.jp/timetable/${row.id}?ym=${row.date.slice(0,7).replace('-','')}&d=${Number(row.date.slice(8))}&hh=${row.hour}&mm=${row.minute}`);
    const t=p.timetableStationTrainResult?.timetable;if(!t?.stopStation?.length)throw new Error('No train details');
    console.log(`${line.name}: OK (${b.rows.length} departures, ${t.stopStation.length} stops in sample)`);
  }catch(e){failures++;console.error(`${line.name}: FAIL ${e.message}`);}
}
try{const live=await provider.live();console.log(`JR live: ${live.rows.length} trains, age ${Math.round((Date.now()-live.observedAt)/1000)}s`);}catch(e){failures++;console.error('JR live:',e.message);}
process.exitCode=failures?1:0;
