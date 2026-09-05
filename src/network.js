// Station order only. Coordinates and timetables are fetched on demand, never invented.
export const LINES = [
  ['tokaido', '东海道', '東京 品川 新横浜 小田原 熱海 三島 新富士 静岡 掛川 浜松 豊橋 三河安城 名古屋 岐阜羽島 米原 京都 新大阪', '東海道'],
  ['sanyo', '山阳', '新大阪 新神戸 西明石 姫路 相生 岡山 新倉敷 福山 新尾道 三原 東広島 広島 新岩国 徳山 新山口 厚狭 新下関 小倉 博多', '山陽'],
  ['kyushu', '九州', '博多 新鳥栖 久留米 筑後船小屋 新大牟田 新玉名 熊本 新八代 新水俣 出水 川内 鹿児島中央', '九州'],
  ['nishi', '西九州', '武雄温泉 嬉野温泉 新大村 諫早 長崎', '西九州'],
  ['tohoku', '东北', '東京 上野 大宮 小山 宇都宮 那須塩原 新白河 郡山 福島 白石蔵王 仙台 古川 くりこま高原 一ノ関 水沢江刺 北上 新花巻 盛岡 いわて沼宮内 二戸 八戸 七戸十和田 新青森', '東北'],
  ['hokkaido', '北海道', '新青森 奥津軽いまべつ 木古内 新函館北斗', '北海道'],
  ['joetsu', '上越', '大宮 熊谷 本庄早稲田 高崎 上毛高原 越後湯沢 浦佐 長岡 燕三条 新潟', '上越'],
  ['hokuriku', '北陆', '高崎 安中榛名 軽井沢 佐久平 上田 長野 飯山 上越妙高 糸魚川 黒部宇奈月温泉 富山 新高岡 金沢 小松 加賀温泉 芦原温泉 福井 越前たけふ 敦賀', '北陸'],
  ['yamagata', '山形', '福島 米沢 高畠 赤湯 かみのやま温泉 山形 天童 さくらんぼ東根 村山 大石田 新庄', '山形'],
  ['akita', '秋田', '盛岡 雫石 田沢湖 角館 大曲 秋田', '秋田'],
].map(([id, name, stations, jp]) => ({ id, name: name + '新干线', stations: stations.split(' '), jp: jp + '新幹線' }));

export const normalizeName = s => String(s).normalize('NFKC').replace(/[（(].*?[)）]/g, '').replace(/\s/g, '');

export function stationPath(from, to) {
  from = normalizeName(from); to = normalizeName(to);
  const graph = new Map();
  for (const stations of [...LINES.map(l => l.stations), ['越後湯沢', 'ガーラ湯沢']]) {
    stations.forEach((s, i) => {
      if (!graph.has(s)) graph.set(s, new Set());
      if (i) graph.get(s).add(stations[i - 1]);
      if (i + 1 < stations.length) graph.get(s).add(stations[i + 1]);
    });
  }
  const queue = [[from]], visited = new Set([from]);
  for (let i = 0; i < queue.length; i++) {
    const path = queue[i], last = path.at(-1);
    if (last === to && graph.has(last)) return path;
    for (const s of graph.get(last) || []) if (!visited.has(s)) { visited.add(s); queue.push([...path, s]); }
  }
  throw new Error(`无法沿新干线连接 ${from} → ${to}；已停止推算`);
}

export function queryStations(line) {
  if (['joetsu', 'hokuriku', 'yamagata', 'akita'].includes(line.id)) {
    return [...new Set(['東京', '上野', '大宮', ...line.stations])];
  }
  return line.stations;
}
