# 新干线随行 Shinkansen Follow

<p align="center">
  <img src="docs/assets/logo.svg" width="144" height="144" alt="Shinkansen Follow">
</p>

<p align="center">一款让网页定位跟随日本新干线移动的桌面 Chrome 扩展。</p>

<p align="center">
  <a href="https://github.com/Gu-Haojia/shinkansen-follow/actions/workflows/tests.yml"><img src="https://github.com/Gu-Haojia/shinkansen-follow/actions/workflows/tests.yml/badge.svg" alt="Tests"></a>
  <a href="https://github.com/Gu-Haojia/shinkansen-follow/actions/workflows/build.yml"><img src="https://github.com/Gu-Haojia/shinkansen-follow/actions/workflows/build.yml/badge.svg" alt="Build"></a>
  <a href="https://github.com/Gu-Haojia/shinkansen-follow/releases/latest"><img src="https://img.shields.io/github/v/release/Gu-Haojia/shinkansen-follow?color=67b99a" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/JavaScript-ES_modules-f7df1e?logo=javascript&amp;logoColor=000" alt="JavaScript ES modules">
</p>

<p align="center">
  <a href="#安装"><strong>安装</strong></a> ·
  <a href="docs/usage.md">使用说明</a> ·
  <a href="CHANGELOG.md">更新记录</a>
</p>

Shinkansen Follow 根据所选列车的时刻表和运行信息，沿内置铁路轨道计算位置，并通过 Chrome 内置的调试接口（DevTools Protocol）覆盖标签页的定位。网页拿到的是浏览器原生 Geolocation 返回的坐标，无需向页面注入定位实现；另可一键把标签页切换为移动模式。运行时无需服务器或 API 密钥。

## 界面预览

<p align="center">
  <img src="docs/assets/following.png" width="340" alt="扩展面板：车次、起终点、行程进度、到站倒计时、标签页开关与选车控件">
</p>

<p align="center"><sub>使用本地示例车次展示实际界面。</sub></p>

## 功能

- 全国 10 条新干线及 GALA 支线，内置 117 个站间区间的轨道数据。
- 按线路、方向和车次选车，一键跟随、暂停、继续或换车。
- 显示起终点、停靠站进度、到站时间、发车倒计时和当前区间的速度曲线。
- 速度按列车加减速特性模拟，巡航段带小幅波动，并严格按时刻表到站。
- 每次定位都含方向、速度和沿线海拔，并带接收机式的细微漂移；网页精度可设置波动范围。
- 官方数据更新间隔内按时刻表继续移动，更新后同步位置与晚点。
- 按标签页接管定位：`getCurrentPosition`、`watchPosition` 及页面内 iframe 都得到跟随坐标，关闭后恢复原有定位。
- 移动模式开关：手机 User-Agent 与 Client Hints、412 px 视口、触摸事件，让网站提供移动版页面。
- 面板可作为工具栏弹窗使用，也可固定在侧边栏。

## 安装

需要桌面版 Chrome 120 或更高版本。

1. 从 [Releases](https://github.com/Gu-Haojia/shinkansen-follow/releases) 下载扩展压缩包并解压，或在本仓库执行 `npm run build` 生成 `dist/extension`。
2. 打开 `chrome://extensions`，开启右上角的「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择解压后的目录或 `dist/extension`。
4. 把「新干线随行」固定到工具栏。

## 使用

在要使用定位的标签页上点击扩展图标，选择数据来源，点击「查询车次」，选中列车后点击「跟随所选车次」。扩展会同时接管当前标签页的定位；其他标签页可在面板中单独开启「接管此标签页定位」。全国时刻表模式需先选择线路和查询车站，再点击「加载方向」。

| 数据来源 | 覆盖线路 | 位置计算 |
| --- | --- | --- |
| JR 官方实时列表 | 东海道、山阳 | 根据官方站内、区间和晚点信息校正，按时刻表推进 |
| 全国当天时刻表 | 东海道、山阳、九州、西九州、东北、北海道、上越、北陆、山形、秋田 | 根据当天时刻表推进，可手动设置晚点 |

跟随按钮可切换暂停和继续；选择其他列车后可直接换车。官方模式的数据时间旁提供手动刷新。所有时间均为日本时间。

被接管的标签页顶部会出现 Chrome 的「正在调试此浏览器」提示条，这是调试接口的固有行为；点击提示条上的「取消」会停止全部接管。网站仍需获得 Chrome 的位置权限才能读取定位。

坐标为推算位置。全国时刻表模式不提供实时停运和晚点信息。扩展只覆盖已接管标签页的定位，不改变系统 GPS 或 IP；暂停期间已接管的标签页返回定位不可用。详见[使用说明](docs/usage.md)。

## 开发

```sh
npm ci
npm run build
npm test
```

构建产物为 `dist/extension`，可直接作为未打包扩展加载。源码使用原生 JavaScript 模块，构建只复制文件并写入版本号。

- [开发与测试](docs/development.md)
- [位置推算与调试接口](docs/positioning.md)
- [轨道数据与重建](data/README.md)
- [反馈问题](https://github.com/Gu-Haojia/shinkansen-follow/issues)

## 参与贡献

欢迎通过 Issue 和 Pull Request 参与改进。提交前请阅读[贡献指南](CONTRIBUTING.md)和[行为准则](CODE_OF_CONDUCT.md)。安全问题请按[安全政策](SECURITY.md)私密报告。

## 数据来源

- [国土交通省 N02 2025](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html)：铁路和车站数据，基准日 2025-12-31，采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。本项目对数据进行了筛选、连接和编码。
- [国土地理院 标高 API](https://maps.gsi.go.jp/development/elevation_s.html)：沿线地面高度。本项目对数据进行了采样和坡度修正。
- [JR 东海](https://traininfo.jr-central.co.jp/shinkansen/sp/ja/ti08.html)：东海道、山阳新干线运行信息。
- [Yahoo! 路線情報](https://transit.yahoo.co.jp/)：车站和当天时刻表。

本项目与上述数据提供方无隶属关系。

## 许可证

原创代码、文档和项目图标采用 [MIT License](LICENSE)。铁路源数据及派生轨道数据采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，具体归属见 [NOTICE](NOTICE) 和[数据说明](data/README.md)。
