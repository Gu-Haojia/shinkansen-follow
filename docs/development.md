# 开发与测试

## 构建

使用支持 `node --test` 的 Node.js 环境。

```sh
npm ci
npm run build
npm test
```

构建器按依赖顺序合并源码，生成独立用户脚本和 SHA-256 校验文件：

```text
dist/
├── shinkansen-follow.user.js
└── SHA256SUMS.txt
```

发布附件应来自同一次构建。在下载目录中执行以下命令可校验文件：

```sh
shasum -a 256 -c SHA256SUMS.txt
```

## 源码结构

| 文件 | 职责 |
| --- | --- |
| `src/network.js` | 线路拓扑、车站名称和跨线寻路 |
| `src/track-data.js` | 生成的轨道编码数据 |
| `src/tracks.js` | 轨道解码与站间路径拼接 |
| `src/core.js` | 时间、距离、行程阶段和位置推算 |
| `src/providers.js` | JR 与 Yahoo! 数据适配 |
| `src/journey.js` | 行程进度、倒计时和方向筛选 |
| `src/follow.js` | 选车、暂停、继续与换车状态 |
| `src/geolocation.js` | 网页定位接口覆盖 |
| `src/main.js` | 面板、存储和跨页面同步 |

`src/track-data.js` 由 `npm run build:tracks` 生成。修改轨道数据时，先阅读[数据处理说明](../data/README.md)。

## 测试命令

| 命令 | 范围 |
| --- | --- |
| `npm test` | 时间边界、轨道路径、定位接口、车次状态、筛选、倒计时与官方同步 |
| `npm run test:browser` | 使用模拟 GM 接口和数据源验证浏览器完整流程 |
| `npm run check:live` | 联网检查各线路当天时刻表、车次详情及 JR 运行列表 |

浏览器测试依赖本机 Chrome，默认路径为 macOS 的 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`。其他路径通过 `CHROME_PATH` 指定：

```sh
CHROME_PATH=/path/to/chrome npm run test:browser
```

测试截图输出到 `test-results/`。`tests/maps-probe.js` 可在已安装脚本并开始跟随的网页控制台运行，记录两分钟 `watchPosition` 回调，结束后自动注销订阅。

## 历史验证记录

以下记录对应当时的版本和测试环境，包含早期版本行为：

- [Google Maps 定位与后台回调](google-maps-stability.md)
- [轨道几何修复](track-geometry-fix.md)
- [v0.3 行程面板](ui-v0.3-validation.md)
- [v0.4 界面调整](ui-v0.4-validation.md)
- [手动刷新](manual-refresh-validation.md)
- [选车与跟随合并](one-click-follow-validation.md)
- [时刻表连续推进](timetable-projection-validation.md)

反馈问题时请提供脚本版本、浏览器、数据模式、车次、日本时间和复现步骤。定位偏差可附上地图地名或坐标。
