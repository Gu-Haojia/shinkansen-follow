# 新干线随行 Shinkansen Follow

<p align="center">
  <img src="docs/assets/logo.svg" width="144" height="144" alt="Shinkansen Follow">
</p>

<p align="center">一款让网页定位跟随日本新干线移动的浏览器用户脚本。</p>

<p align="center">
  <a href="https://github.com/Gu-Haojia/shinkansen-follow/actions/workflows/tests.yml"><img src="https://github.com/Gu-Haojia/shinkansen-follow/actions/workflows/tests.yml/badge.svg" alt="Tests"></a>
  <a href="https://github.com/Gu-Haojia/shinkansen-follow/actions/workflows/build.yml"><img src="https://github.com/Gu-Haojia/shinkansen-follow/actions/workflows/build.yml/badge.svg" alt="Build"></a>
  <a href="https://github.com/Gu-Haojia/shinkansen-follow/releases/latest"><img src="https://img.shields.io/github/v/release/Gu-Haojia/shinkansen-follow?color=67b99a" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/JavaScript-ES_modules-f7df1e?logo=javascript&amp;logoColor=000" alt="JavaScript ES modules">
</p>

<p align="center">
  <a href="https://raw.githubusercontent.com/Gu-Haojia/shinkansen-follow/v0.7.0/dist/shinkansen-follow.user.js"><strong>安装脚本</strong></a> ·
  <a href="https://github.com/Gu-Haojia/shinkansen-follow/releases/download/v0.7.0/shinkansen-follow.user.js">下载脚本</a> ·
  <a href="docs/usage.md">使用说明</a> ·
  <a href="CHANGELOG.md">更新记录</a>
</p>

Shinkansen Follow 根据所选列车的时刻表和运行信息，沿内置铁路轨道计算位置，并通过浏览器 Geolocation 接口提供给网页。支持 Tampermonkey，运行时无需服务器或 API 密钥。

## 界面预览

<p align="center">
  <img src="docs/assets/following.png" width="340" alt="车票样式的面板：起终点、时刻、车次、时速、下一站倒计时与经由车站">
</p>

<p align="center">
  跟随中 <img src="docs/assets/following-toggle.png" width="200" alt="收起后显示车次与时速"> &nbsp;
  已暂停 <img src="docs/assets/paused-toggle.png" width="180" alt="收起后显示已暂停">
</p>

<p align="center"><sub>使用本地示例车次展示实际界面。</sub></p>

## 功能

- 全国 10 条新干线及 GALA 支线，内置 117 个站间区间的轨道数据。
- 按线路、方向和车次选车，一键跟随、暂停、继续或换车。
- 显示起终点、停靠站进度、到站时间、当前时速和发车倒计时。
- 官方数据更新间隔内按时刻表继续移动，更新后同步位置与晚点。
- 支持单次定位、持续定位订阅，以及多个网页之间的跟随状态同步。

## 安装

1. 安装 [Tampermonkey](https://www.tampermonkey.net/)，开启用户脚本运行权限。
2. 点击 **[安装脚本](https://raw.githubusercontent.com/Gu-Haojia/shinkansen-follow/v0.7.0/dist/shinkansen-follow.user.js)**，在管理器弹出的页面中确认安装。
3. 重新加载目标网页，点击右下角的车票。

若没有弹出安装页面，可[下载 `.user.js` 文件](https://github.com/Gu-Haojia/shinkansen-follow/releases/download/v0.7.0/shinkansen-follow.user.js)，在 Tampermonkey「管理面板 → 实用工具 → 从文件导入」中安装。

已在 Chrome + Tampermonkey 验证。其他平台需要浏览器支持用户脚本扩展。

## 使用

选择数据来源后车次自动载入，点选列车，再点底部的「跟随」。全国时刻表模式先选择线路和车站。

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
