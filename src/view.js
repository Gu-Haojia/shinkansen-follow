// Markup and styles of the panel, modelled on photographs of real Shinkansen express tickets:
// near-white blue-green stock with a fine medallion pattern, large ghost lettering and one
// aqua band; thin, tall thermal type with oversized digits; the red line a ticket gate prints
// down the edge, and the hole it punches. The railway's own logo is not reproduced.
// The paper is inline SVG because pages with a strict image policy would block a data: URL.
const paper=(id,ghosts)=>`<svg class="paper" aria-hidden="true"><defs><pattern id="${id}" width="21" height="36" patternUnits="userSpaceOnUse"><path d="M0 1h21M0 3h21M0 5h21M0 7h21M0 9h21M0 11h21M0 13h21M0 15h21M0 17h21M0 19h21M0 21h21M0 23h21M0 25h21M0 27h21M0 29h21M0 31h21M0 33h21M0 35h21" stroke="#c9e4e4" stroke-width=".5" stroke-dasharray="1 .75"/>${[[10.5,9],[0,27],[21,27]].map(([x,y])=>`<g transform="translate(${x} ${y})" fill="#ebf5f6" stroke="#c6e2e2" stroke-width=".55"><circle r="6.8"/><circle r="5.3"/><path d="M-3.4-1.3c2.3-2.2 4.5 2.2 6.8 0M-3.4 1.5c2.3-2.2 4.5 2.2 6.8 0" fill="none"/></g>`).join('')}</pattern></defs><rect width="100%" height="100%" fill="url(#${id})"/><g class="ghost">${ghosts.map(([x,y])=>`<text x="${x}" y="${y}">SF</text>`).join('')}</g></svg>`;
export const PANEL_HTML=`<style>
/* One Chinese face for everything: it carries simplified characters, Japanese kanji and kana
   alike, where a Japanese face would send the simplified ones to a mismatched fallback. */
:host{all:initial;--stock:#e9f4f5;--band:#b4deda;--ink:#1d1f22;--faint:#66747a;--rule:#9db7b9;--gate:#d9473f;color-scheme:light;font:400 12px/1.4 "PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC","Noto Sans CJK SC",sans-serif;color:var(--ink)}
*{box-sizing:border-box}[hidden]{display:none!important}
button,input,select{font:inherit;color:inherit;margin:0}
button{cursor:pointer;border:0;background:none;padding:0}button:disabled{cursor:default}
:focus-visible{outline:2px solid #2c6fd1;outline-offset:2px}
.paper{position:absolute;inset:0;width:100%;height:100%;z-index:-2;pointer-events:none}
.ghost{font:italic 800 39px "Helvetica Neue",Helvetica,Arial,sans-serif;letter-spacing:-.04em;fill:#bdd2e4;fill-opacity:.42}
/* Digits print larger than the characters around them. */
i{font-style:normal;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:1.32em;line-height:1;letter-spacing:.03em;font-variant-numeric:tabular-nums}

article{flex:0 1 auto;min-height:0;width:384px;max-width:100%;max-height:100%;display:flex;flex-direction:column;pointer-events:auto;filter:drop-shadow(0 0 .6px #0d22274d) drop-shadow(0 1px 1px #0d222740) drop-shadow(0 6px 9px #0d22272e)}
#face{flex:0 1 auto;min-height:0;overflow:hidden auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-width:none;border-radius:2.5px 2.5px 0 0}
#face::-webkit-scrollbar{display:none}
/* sheet and stub are one piece of paper */
.sheet{position:relative;isolation:isolate;overflow:hidden;background:var(--stock);padding:0 22px 13px 27px}

/* Face */
#journey .sheet{min-height:256px;-webkit-mask:radial-gradient(circle at calc(100% - 13px) 149px,#0000 5px,#000 5.5px);mask:radial-gradient(circle at calc(100% - 13px) 149px,#0000 5px,#000 5.5px)}
.kind{height:22px;margin-top:17px;text-align:center}
.kind span{display:inline-block;padding:0 1px 1px 5px;border-bottom:2px solid var(--ink);font-size:14px;font-weight:500;letter-spacing:.3em;line-height:19px}
.legs{display:grid;grid-template-columns:minmax(0,1fr) 56px minmax(0,1fr);align-items:center;height:36px;margin-top:10px}
.legs b{display:flex;justify-content:space-between;padding:0 4px;font-size:23px;font-weight:500;line-height:1}
.legs b.short{padding:0 19px}
.legs b span{transform:scale(.94,1.18)}
.legs b.long{font-size:19px;padding:0}.legs b.longer{font-size:14px;padding:0}
.legs svg{justify-self:center;width:20px;height:16px;fill:var(--ink)}
.line{display:flex;align-items:baseline;justify-content:space-between;height:22px;font-size:12.5px;white-space:nowrap}
.line>span:only-child{margin:0}
#active{font-size:14px;letter-spacing:.02em}#speed{font-size:14px}
.band{display:flex;align-items:center;justify-content:space-between;height:30px;margin:5px -22px 0 -27px;padding:0 34px 0 27px;background:#b4dedadb;font-size:12.5px;white-space:nowrap}
#countdown{font-size:14px}
.via{margin-top:6px;font-size:10.5px;line-height:1.6}
#stops{display:inline}#stops span{white-space:nowrap}#stops .passed{color:#8b999d}#stops .next-stop{border:1px solid var(--ink);padding:0 3px}
.fine{margin-top:3px;font-size:10px;line-height:1.55;color:#3f484c}.fine i{font-size:1.12em;letter-spacing:0}
.fine>div{display:flex;justify-content:space-between;gap:10px}
#guard.bad,#late{color:var(--gate)}
/* What the gate prints on the way in: one narrow red line down the edge. */
#gate{position:absolute;left:7px;top:20px;writing-mode:vertical-rl;text-orientation:sideways;font:500 10.5px/1 "Helvetica Neue","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC","Noto Sans CJK SC",sans-serif;letter-spacing:.09em;color:var(--gate);opacity:.9;white-space:pre;pointer-events:none}
/* Counter stamps: a ruled box in slate ink, or a dated circle in blue. */
#stamp{position:absolute;pointer-events:none;text-align:center;mix-blend-mode:multiply;opacity:.86}
#stamp[data-kind="box"]{right:15px;top:9px;min-width:60px;border:1.8px solid #3c4650;color:#3c4650;transform:rotate(2.5deg);font-size:14px;font-weight:500;letter-spacing:.12em;line-height:20px}
#stamp[data-kind="box"] span{display:block;padding:0 5px;text-indent:.12em}#stamp[data-kind="box"] span+span{border-top:1.4px solid;font-size:11.5px;letter-spacing:.04em;line-height:18px}
#stamp[data-kind="round"]{right:84px;bottom:9px;width:70px;height:70px;border:1.5px solid #3358b4;border-radius:50%;color:#3358b4;transform:rotate(-9deg);display:grid;grid-template-rows:22px 22px 22px;font-size:9.5px;align-items:center}
#stamp[data-kind="round"] span:nth-child(2){border:solid;border-width:1px 0;font-size:14px;line-height:21px}

/* Choosing a train, and the notes: longer sheets of the same stock */
#picker .kind,#settings .kind{margin-top:15px}
.pick{display:flex;justify-content:center;gap:8px;margin-top:11px}
.pick button,.chips button{padding:3px 8px;border:1.3px solid transparent;font-size:12.5px;color:var(--faint)}
.pick button[aria-pressed="true"],.chips button[aria-pressed="true"]{border-color:var(--ink);color:var(--ink)}
.pick button:hover,.chips button:hover{color:var(--ink)}
.fields{display:grid;grid-template-columns:1fr 1fr 56px;gap:12px;margin-top:9px}
.fields label,#settings label{display:block;font-size:10.5px;color:var(--faint)}
select,input{width:100%;min-width:0;height:27px;border:0;border-bottom:1px solid var(--ink);border-radius:0;background:transparent;font-size:13px;color:var(--ink)}
input::placeholder{color:var(--faint)}
.filter{display:flex;align-items:center;gap:4px 10px;flex-wrap:wrap;margin-top:8px}.filter #search{flex:1 1 84px;width:auto}
.chips{display:flex;gap:2px;flex-wrap:wrap;margin-left:-8px}
#trains{position:relative;height:266px;margin:9px -22px 0 -27px;overflow-y:auto;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule);scrollbar-width:thin;scrollbar-color:var(--rule) transparent;overscroll-behavior:contain}
#trains-empty{padding:98px 24px 0;text-align:center;color:var(--faint)}
.train{display:grid;grid-template-columns:106px minmax(0,1fr) auto;align-items:baseline;gap:8px;width:100%;height:33px;padding:6px 22px 0 27px;text-align:left;white-space:nowrap}
.train:hover{background:#b4deda59}
.train .name{font-size:13px}.train .where{font-size:12.5px;overflow:hidden;text-overflow:ellipsis}
.train .tag{font-size:11.5px}.train .tag.late{color:var(--gate)}.train .tag.time{font-size:13px}
.train[aria-selected="true"]{background:var(--band)}
.now-line{display:flex;align-items:center;gap:8px;padding:2px 22px 2px 27px;font-size:10px;color:var(--gate)}.now-line i{font-size:1.1em}.now-line::after{content:"";flex:1;border-top:1px solid}
.list-foot{margin-top:7px;font-size:10px;color:#3f484c;min-height:14px}.list-foot i{font-size:1.12em}
#settings label{margin-top:12px}
.range{display:grid;grid-template-columns:1fr 1fr auto;gap:12px;align-items:end}.range button{height:27px;font-size:11.5px;text-decoration:underline;text-underline-offset:2px}.range button:disabled{color:var(--faint);text-decoration:none}
#settings ol{margin:12px 0 0;padding-left:15px;font-size:10.5px;line-height:1.75;color:#3f484c}#settings a{color:inherit;text-underline-offset:2px}
.foot{margin-top:5px;font-size:10.5px;color:#3f484c}

/* The controls are the stub: same paper and print, joined along a perforation. */
.dock{position:relative;isolation:isolate;overflow:hidden;flex:none;background:var(--stock);border-radius:0 0 2.5px 2.5px;border-top:1.5px dashed #8fb0b2}
#message{padding:8px 22px 0 27px;font-size:11px;white-space:pre-wrap;max-height:58px;overflow:auto}#message:empty{display:none}
.actions{display:flex;padding:0 9px 0 14px}
.actions button{position:relative;height:42px;padding:0 13px;font-size:13px;white-space:nowrap}
.actions button:hover:not(:disabled){background:#b4deda73}.actions button:disabled{color:#8b999d}
#start{flex:1;min-width:0;margin-left:-14px;padding-left:27px;text-align:left;overflow:hidden;text-overflow:ellipsis;letter-spacing:.06em}
.actions #start:not(:disabled):not([data-active="true"]){background:var(--band)}.actions #start:not(:disabled):not([data-active="true"]):hover{background:#a3d5d0}
#back{margin-right:auto}

#toggle{pointer-events:auto;flex:0 0 auto;position:relative;isolation:isolate;overflow:hidden;display:flex;align-items:center;gap:11px;height:38px;padding:0 14px;max-width:100%;background:var(--stock);border-radius:2.5px;box-shadow:0 0 0 .5px #0d22274d,0 4px 12px #0d222733;font-size:13px;touch-action:manipulation;white-space:nowrap}
#toggle::before{content:"";position:absolute;z-index:-1;left:0;right:0;bottom:6px;height:9px;background:var(--band);opacity:.86}
#toggle-text{overflow:hidden;text-overflow:ellipsis}#toggle-speed:empty{display:none}
#toggle[data-state="paused"] #toggle-speed,#toggle[data-state="error"] #toggle-speed{color:var(--gate)}

@media(pointer:coarse){select,input{font-size:16px;height:42px}.pick button,.chips button{min-height:38px;padding:0 11px}.chips{margin-left:-11px}.train{height:44px;padding-top:11px}.actions button{height:44px}.range button{height:42px}#toggle{height:44px}}
</style>
<article hidden lang="zh-CN" aria-label="新干线随行">
  <div id="face">
    <section id="journey" class="ticket" hidden aria-label="当前行程"><div class="sheet">
      ${paper('shinkansen-stock',[[2,62],[150,46],[262,80],[74,122],[206,136],[318,168],[30,204],[170,232]])}
      <div class="kind"><span>新幹線随行券</span></div>
      <div class="legs"><b id="from"></b><svg viewBox="0 0 20 16" role="img" aria-label="至"><path d="M0 5.5h10V.5L20 8l-10 7.5v-5H0z"/></svg><b id="to"></b></div>
      <div class="line"><span id="run-date"></span><span id="departs"></span><span id="arrives"></span></div>
      <div class="line"><span id="active"></span><span id="speed"></span></div>
      <div class="band"><span id="eta-title"></span><span id="countdown"></span></div>
      <div class="via">経由:<div id="stops" role="progressbar" aria-label="列车行程进度" aria-valuemin="0" aria-valuemax="100"></div></div>
      <div class="fine"><div><span id="coords"></span></div><div><span><span id="quality-text"></span> <span id="late"></span> <span id="refresh-status" role="status" aria-live="polite"></span></span></div><div><span id="guard"></span><span id="serial"></span></div></div>
      <div id="gate" aria-hidden="true"></div><div id="stamp" hidden></div>
    </div></section>

    <section id="picker" class="ticket" hidden aria-label="选择车次"><div class="sheet">
      ${paper('shinkansen-stock-2',[[20,60],[190,48],[300,120],[60,170],[220,220],[24,300],[280,330],[140,400]])}
      <div class="kind"><span>列車指定</span></div>
      <div class="pick" role="group" aria-label="数据来源"><button data-source="live" aria-pressed="true">东海道・山阳 实时</button><button data-source="schedule" aria-pressed="false">全国 时刻表</button></div>
      <div id="national" class="fields" hidden><label>线路<select id="line"></select></label><label>车站<select id="station"></select></label><label>晚点 分<input id="delay" type="number" inputmode="numeric" min="0" max="180" value="0"></label></div>
      <div class="filter"><div id="live-direction" class="chips" role="group" aria-label="方向"><button data-bound="all" aria-pressed="true">全部</button><button data-bound="1" aria-pressed="false">东京方向</button><button data-bound="2" aria-pressed="false">博多方向</button></div><div id="direction" class="chips" role="group" aria-label="行驶方向" hidden></div><input id="search" type="search" aria-label="筛选车次" placeholder="车次・终点"></div>
      <div id="trains" role="listbox" aria-label="车次"></div>
      <div id="trains-label" class="list-foot"></div>
    </div></section>

    <section id="settings" class="ticket" hidden aria-label="设置与来源"><div class="sheet">
      ${paper('shinkansen-stock-3',[[20,60],[210,48],[300,130],[70,160],[200,230]])}
      <div class="kind"><span>ご案内</span></div>
      <label>交给网页的定位精度<select id="accuracy"><option value="marker">卫星定位精度</option><option value="estimated">列车推算范围</option></select></label>
      <div id="range" class="range"><label>最小 米<input id="range-low" type="number" inputmode="decimal" min="2" max="4999" step="any"></label><label>最大 米<input id="range-high" type="number" inputmode="decimal" min="3" max="5000" step="any"></label><button id="range-reset">恢复默认</button></div>
      <div id="precision" class="foot"></div>
      <ol>
        <li>位置沿内置铁路曲线推算，速度按列车加减速特性与时刻表求解，并模拟车上手机的定位读数。所有时间为日本时间。</li>
        <li>运行信息：<a href="https://traininfo.jr-central.co.jp/shinkansen/sp/ja/ti08.html" target="_blank" rel="noopener noreferrer">JR 东海</a>。时刻表：<a href="https://transit.yahoo.co.jp/" target="_blank" rel="noopener noreferrer">Yahoo! 路線情報</a>。</li>
        <li>轨道：<a href="https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html" target="_blank" rel="noopener noreferrer">国土交通省 N02 2025</a>（CC BY 4.0，已处理）。海拔：<a href="https://maps.gsi.go.jp/development/elevation_s.html" target="_blank" rel="noopener noreferrer">国土地理院</a>（已处理）。</li>
        <li>本券为界面样式，不是乘车凭证，与铁路公司无关。</li>
      </ol>
      <div id="count" class="foot"></div>
    </div></section>
  </div>
  <div class="dock">
    ${paper('shinkansen-stock-4',[])}
    <div id="message" role="status" aria-live="polite"></div>
    <div class="actions"><button id="start" role="switch" aria-checked="false" data-active="false" disabled>请选择车次</button><button id="change">换车</button><button id="refresh-live">刷新</button><button id="load">刷新</button><button id="open-settings">设置</button><button id="back" hidden>返回</button><button id="close">收起</button></div>
  </div>
</article>
<button id="toggle" lang="zh-CN" data-state="paused" aria-expanded="false"><span id="toggle-text">新干线随行</span><span id="toggle-speed"></span></button>`;
