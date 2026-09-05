import { buildTrackRoute } from './tracks.js';
import { normalizeName, stationPath } from './network.js';
import { datedStops, jstDate, MINUTE, randomId } from './core.js';

export const YAHOO = 'https://transit.yahoo.co.jp';
export const JR_BASE = 'https://traininfo.jr-central.co.jp/shinkansen/var/train_info/';
export const JR_STATIONS = {
  1:'東京',2:'品川',3:'新横浜',4:'小田原',5:'熱海',6:'三島',32:'新富士',7:'静岡',33:'掛川',8:'浜松',9:'豊橋',34:'三河安城',10:'名古屋',11:'岐阜羽島',12:'米原',13:'京都',15:'新大阪',16:'新神戸',17:'西明石',18:'姫路',19:'相生',20:'岡山',21:'新倉敷',22:'福山',35:'新尾道',23:'三原',41:'東広島',24:'広島',25:'新岩国',26:'徳山',27:'新山口',42:'厚狭',28:'新下関',29:'小倉',30:'博多',
};
export const JR_ORDER = ['1','2','3','4','5','6','32','7','33','8','9','34','10','11','12','13','15','16','17','18','19','20','21','22','35','23','41','24','25','26','27','42','28','29','30'];
const JR_NAMES = { 1:'ひかり',2:'こだま',6:'のぞみ',10:'みずほ',11:'さくら',12:'つばめ' };

export function parseNext(html) {
  const match = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match) throw new Error('数据源页面结构改变，或被重定向到验证页');
  const p = JSON.parse(match[1]).props?.pageProps;
  if (!p || !Number.isFinite(p.serverTimer)) throw new Error('数据源缺少时间戳');
  return p;
}
export function parseStation(p, name) {
  const candidates=p.lipData?.stationFeatures || (p.lipFeature?[p.lipFeature]:[]);
  const f = candidates.find(s => {
    const d=s.TransitSearchInfo?.Detail;
    return normalizeName(s.Name) === normalizeName(name) && d?.StationId &&
      (d.RailName?.includes('新幹線') || d.StationInfo?.RailGroup?.some(g=>g.RailName?.includes('新幹線')) || d.StationInfo?.RailInfo?.some(g=>g.Name?.includes('新幹線')));
  });
  if (!f) throw new Error(`未找到车站 ${name}`);
  const detail = f.TransitSearchInfo.Detail, coordinate = f.Geometry?.find(g => g.Type === 'point')?.Coordinates;
  if (!coordinate || coordinate.length !== 2 || !coordinate.every(Number.isFinite)) throw new Error(`车站 ${name} 缺少坐标`);
  const directions=p.directionDetail?.directionItem?.routeInfos;
  const groups = directions ? directions.filter(r=>r.railName?.includes('新幹線')).flatMap(r=>r.railGroup.map(g=>({id:g.groupId,name:r.railName,direction:g.direction}))) :
    (detail.StationInfo?.RailGroup || []).filter(g => g.RailName?.includes('新幹線')).map(g => ({ id:g.RailId, name:g.RailName, direction:g.Direction }));
  return { name:normalizeName(name), code:detail.StationId, coordinate, groups };
}
export function parseBoard(p, station, group, date) {
  const t = p.timetableItem;
  if (!Array.isArray(t?.hourTimeTable) || !t.railName?.includes('新幹線')) throw new Error('未取得新干线时刻表');
  const destinations = new Map((t.master?.destination || []).map(d => [d.id, d.name]));
  const rows = t.hourTimeTable.flatMap(h => h.minTimeTable.map(m => ({
    id: `${station.code}/${group.id}/${m.trainId}`, trainId:m.trainId, name:m.trainName,
    station: station.code, group:group.id, hour:Number(h.hour), minute:Number(m.minute),
    destination:destinations.get(m.destinationId) || '', date, kind:t.driveDayKind,
  })));
  if (rows.some(r => !/^\d+$/.test(r.trainId) || !r.name || !Number.isInteger(r.hour) || !Number.isInteger(r.minute) || r.hour < 0 || r.hour > 29 || r.minute < 0 || r.minute > 59)) throw new Error('时刻表车次格式异常');
  return { rows, serverTime:p.serverTimer, railName:t.railName };
}
export function parseLive(json) {
  const info = json.trainLocationInfo;
  if (!Number.isFinite(info?.datetime) || !info.atStation?.bounds || !info.betweenStation?.bounds) throw new Error('JR 实时数据格式改变');
  const rows = [];
  for (const [key, atStation] of [['atStation', true], ['betweenStation', false]]) for (const bound of ['1','2']) {
    const list = info[key].bounds[bound];
    if (!Array.isArray(list)) throw new Error('JR 实时区间缺失');
    for (const s of list) for (const t of s.trains || []) {
      if (!JR_NAMES[t.train]) continue;
      const i = JR_ORDER.indexOf(String(s.station));
      const next = atStation ? String(s.station) : JR_ORDER[i + (bound === '2' ? 1 : -1)];
      if (i < 0 || !next || !Number.isFinite(t.delay) || t.delay < 0) continue;
      rows.push({ name:`${JR_NAMES[t.train]}${Number(t.trainNumber)}号`, type:String(t.train), number:Number(t.trainNumber), bound, observedAt:info.datetime*1000, atStation, from:JR_STATIONS[s.station], to:JR_STATIONS[next], delay:t.delay });
    }
  }
  return { observedAt:info.datetime*1000, rows };
}
export class Provider {
  constructor(request, storage) { this.request=request; this.storage=storage; this.memory=new Map(); }
  async page(url) { return parseNext(await this.request(url)); }
  async station(name) {
    name = normalizeName(name);
    if (this.memory.has(name)) return this.memory.get(name);
    const key = 'station-v1:' + name, cached = await this.storage.get(key);
    if (cached && Date.now() - cached.at < 30*24*60*MINUTE) { this.memory.set(name,cached.value); return cached.value; }
    const p = await this.page(`${YAHOO}/station/search?q=${encodeURIComponent(name)}`);
    let value = parseStation(p, name);
    if(!value.groups.length)value=parseStation(await this.page(`${YAHOO}/station/${value.code}`),name);
    await this.storage.set(key,{at:Date.now(),value}); this.memory.set(name,value);
    return value;
  }
  async board(station, group, date = jstDate()) {
    const key=`board:${station.code}:${group.id}:${date}`, cached=this.memory.get(key);
    if (cached && Date.now()-cached.at < 2*MINUTE) return cached.value;
    const p=await this.page(`${YAHOO}/timetable/${station.code}/${group.id}?ym=${date.slice(0,7).replace('-','')}&d=${Number(date.slice(8))}`);
    const value=parseBoard(p,station,group,date); this.memory.set(key,{at:Date.now(),value}); return value;
  }
  async live({force=false}={}) {
    const cached=this.memory.get('live');
    if (!force && cached && Date.now()-cached.at < 55000) return cached.value;
    const text=await this.request(JR_BASE+'train_location_info.json?timestamp='+Date.now());
    const value=parseLive(JSON.parse(text.replace(/^\uFEFF/,'')));
    const latest=this.memory.get('live');
    if(latest && latest.value.observedAt>value.observedAt)return latest.value;
    this.memory.set('live',{at:Date.now(),value}); return value;
  }
  async makeTrip(name, stops, serverTime, sourceUrl, onProgress = () => {}) {
    const names=[];
    for (let i=0;i<stops.length-1;i++) {
      const path=stationPath(stops[i].name,stops[i+1].name);
      names.push(...(i ? path.slice(1) : path));
    }
    if (new Set(names).size !== names.length) throw new Error('路径出现折返或重复车站，无法可靠推算');
    onProgress('正在读取已保存的铁路曲线…');
    const {route,waypoints,geometrySource}=buildTrackRoute(names);
    const mapped=stops.map(s=>({...s,name:normalizeName(s.name),meters:waypoints.find(w=>w.name===normalizeName(s.name)).meters}));
    const clockOffset=serverTime-Date.now();
    return { version:2, geometrySource, id:randomId(), name, route, waypoints, stops:mapped, loadedAt:serverTime, clockOffset, sourceUrl, mode:'schedule', manualDelay:0 };
  }
  async trip(row, onProgress) {
    const url=`${YAHOO}/timetable/${row.station}/${row.group}/${row.trainId}?ym=${row.date.slice(0,7).replace('-','')}&d=${Number(row.date.slice(8))}&hh=${row.hour}&mm=${row.minute}`;
    const p=await this.page(url), t=p.timetableStationTrainResult?.timetable;
    if (!t || !Array.isArray(t.stopStation) || t.stopStation.length<2) throw new Error('车次详细时刻表不可用');
    if (!normalizeName(t.displayName).includes(normalizeName(row.name))) throw new Error('返回的车次与选择不一致，请刷新列表');
    const started=Date.now(), trip=await this.makeTrip(row.name,datedStops(t.stopStation,row.date),p.serverTimer,url,onProgress);
    trip.clockOffset=p.serverTimer-started; // Geocoding must not shift the clock backwards.
    trip.serviceComment=t.driveComment || '';
    return trip;
  }
  async liveTrip(row, onProgress) {
    const url=JR_BASE+`train_info_${row.type}_${row.number}.json`;
    const json=JSON.parse((await this.request(url+'?timestamp='+Date.now())).replace(/^\uFEFF/,''));
    const t=json.trainInfo;
    if (!Number.isFinite(t?.datetime) || !Array.isArray(t.trains) || t.trains.length!==1) throw new Error('JR 此车次包含多个运行方案，请改用全国时刻表选择');
    const train=t.trains[0];
    if (train.stopInfo || train.stopSection?.start || train.stopSection?.end) throw new Error('此车次存在停运／区间变更，已停止推算');
    const date=jstDate(t.datetime*1000), base=Date.parse(date+'T00:00:00+09:00');
    const stops=train.stations.filter(s=>JR_STATIONS[s.station] && ((Number.isFinite(s.arrivalTime) && s.arrivalTime>0) || (Number.isFinite(s.departureTime) && s.departureTime>0))).map(s=>({name:JR_STATIONS[s.station],arrival:base+(s.arrivalTime || s.departureTime)*MINUTE,departure:base+(s.departureTime || s.arrivalTime)*MINUTE}));
    if (stops.length<2 || stops.some((s,i)=>s.arrival>s.departure || (i && s.arrival<stops[i-1].departure))) throw new Error('JR 时刻顺序异常');
    const trip=await this.makeTrip(row.name,stops,t.datetime*1000,url,onProgress);
    // An observation timestamp is NOT a wall-clock oracle. Never make a stale feed look fresh.
    trip.clockOffset=0;
    trip.mode='live'; trip.live=row;
    return trip;
  }
}
