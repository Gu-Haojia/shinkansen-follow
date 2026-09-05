# Changelog

## [0.6.2](https://github.com/Gu-Haojia/shinkansen-follow/releases/tag/v0.6.2) - 2026-09-05

- 新页面默认收起面板，点击「随行」后展开。
- 面板按手机可见窗口调整宽高和位置，适配 Safari 工具栏、键盘和窗口缩放。
- 内容超出窗口时在面板内滚动，折叠按钮保持可见。
- 增大触屏控件，并加入 WebKit 窗口适配测试。

## [0.6.1](https://github.com/Gu-Haojia/shinkansen-follow/releases/tag/v0.6.1) - 2026-09-05

- 原创代码采用 MIT 许可证，安装脚本内附许可证和轨道数据归属说明。
- 补充项目图标、界面预览、贡献指南、行为准则、安全政策和 Issue / PR 模板。
- 接入 GitHub Actions 单元测试、浏览器测试和构建校验。
- 浏览器测试等待恢复跟随完成后再读取定位，支持 Linux Chromium。

## [0.6.0](https://github.com/Gu-Haojia/shinkansen-follow/releases/tag/v0.6.0) - 2026-09-05

首次发布。

- 支持全国 10 条新干线及 GALA 支线，内置 117 个站间区间的轨道数据。
- 接入东海道、山阳 JR 官方运行信息和全国当天时刻表。
- 支持选车、方向筛选、跟随、暂停、继续和换车。
- 显示起终点、停靠站进度、到站时间和发车倒计时。
- 到站、发车后按时刻表继续推进，收到官方数据后同步位置与晚点。
- 支持手动刷新、持续定位订阅和跨页面状态同步。
