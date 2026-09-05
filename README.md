# Shinkansen Follow · 新干线随行

让网页定位跟随一趟新干线。选择车次后，脚本根据时刻表和运行信息，沿内置铁路轨道计算位置，并通过浏览器 Geolocation 接口提供给网页。

**[安装 v0.6.0](https://raw.githubusercontent.com/Gu-Haojia/shinkansen-follow/v0.6.0/dist/shinkansen-follow.user.js)** · [下载脚本](https://github.com/Gu-Haojia/shinkansen-follow/releases/download/v0.6.0/shinkansen-follow.user.js) · [Releases](https://github.com/Gu-Haojia/shinkansen-follow/releases) · [更新记录](CHANGELOG.md)

## 功能

- 全国 10 条新干线及 GALA 支线，内置 117 个站间区间的轨道数据。
- 按线路、方向和车次选车，一键跟随、暂停、继续或换车。
- 显示起终点、停靠站进度、到站时间和发车倒计时。
- 官方数据更新间隔内按时刻表继续移动，更新后同步位置与晚点。
- 支持单次定位、持续定位订阅，以及多个网页之间的跟随状态同步。

## 安装

1. 安装 [Tampermonkey](https://www.tampermonkey.net/)，开启用户脚本运行权限。
2. 点击 **[安装脚本](https://raw.githubusercontent.com/Gu-Haojia/shinkansen-follow/v0.6.0/dist/shinkansen-follow.user.js)**，在管理器弹出的页面中确认安装。
3. 重新加载目标网页，点击右下角的「随行」。

若没有弹出安装页面，可[下载 `.user.js` 文件](https://github.com/Gu-Haojia/shinkansen-follow/releases/download/v0.6.0/shinkansen-follow.user.js)，在 Tampermonkey「管理面板 → 实用工具 → 从文件导入」中安装。运行时无需 Node.js、服务器或 API 密钥。

已在 Chrome + Tampermonkey 验证。其他平台需要浏览器支持用户脚本扩展。

## 使用

选择数据来源，点击「查询车次」，选中列车后点击「跟随所选车次」。全国时刻表模式需先选择线路和查询车站，再点击「加载方向」。

| 数据来源 | 覆盖线路 | 位置计算 |
| --- | --- | --- |
| JR 官方实时列表 | 东海道、山阳 | 根据官方站内、区间和晚点信息校正，按时刻表推进 |
| 全国当天时刻表 | 东海道、山阳、九州、西九州、东北、北海道、上越、北陆、山形、秋田 | 根据当天时刻表推进，可手动设置晚点 |

跟随按钮可切换暂停和继续；选择其他列车后可直接换车。官方模式的数据时间旁提供手动刷新。所有时间均为日本时间。

坐标为推算位置。全国时刻表模式不提供实时停运和晚点信息。脚本仅修改已注入网页的定位接口，不改变系统 GPS 或 IP；暂停期间仍拦截定位请求。详见[使用说明](docs/usage.md)。

## 开发

```sh
npm ci
npm run build
npm test
```

构建产物为 `dist/shinkansen-follow.user.js` 和 `dist/SHA256SUMS.txt`。源码使用 JavaScript 模块，构建时合并为独立用户脚本。

- [开发与测试](docs/development.md)
- [位置推算与定位接口](docs/positioning.md)
- [轨道数据与重建](data/README.md)
- [反馈问题](https://github.com/Gu-Haojia/shinkansen-follow/issues)

## 数据来源

- [国土交通省 N02 2025](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html)：铁路和车站数据，基准日 2025-12-31，采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。本项目对数据进行了筛选、连接和编码。
- [JR 东海](https://traininfo.jr-central.co.jp/shinkansen/sp/ja/ti08.html)：东海道、山阳新干线运行信息。
- [Yahoo! 路線情報](https://transit.yahoo.co.jp/)：车站和当天时刻表。

本项目与上述数据提供方无隶属关系。
