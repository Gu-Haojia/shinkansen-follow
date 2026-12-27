# 开发与测试

## 构建

使用 Node.js 22。GitHub Actions 使用相同版本运行测试和构建。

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
| `src/elevation-data.js` | 生成的沿线海拔剖面 |
| `src/elevation.js` | 按里程查询海拔 |
| `src/core.js` | 时间、距离、行程阶段和位置推算 |
| `src/providers.js` | JR 与 Yahoo! 数据适配 |
| `src/journey.js` | 行程进度、倒计时和方向筛选 |
| `src/follow.js` | 选车、暂停、继续与换车状态 |
| `src/sensor.js` | 把推算位置转换为接收机读数：偏移、精度、噪声 |
| `src/geolocation.js` | 网页定位接口覆盖、接收机启动过程与定位节奏 |
| `src/native.js` | 生成与浏览器原生外形一致的方法、位置与错误对象 |
| `src/permission.js` | 让定位权限的查询结果与网页的实际经历一致 |
| `src/view.js` | 车票面板的结构与样式 |
| `src/main.js` | 面板逻辑、存储和跨页面同步 |

`src/track-data.js` 由 `npm run build:tracks` 生成，`src/elevation-data.js` 由 `npm run build:elevation` 生成（接口响应缓存在 `data/source/gsi-elevation-cache.json`，重建无需联网）。修改轨道数据时，先阅读[数据处理说明](../data/README.md)。

## 测试命令

| 命令 | 范围 |
| --- | --- |
| `npm test` | 时间边界、轨道路径、定位接口、车次状态、筛选、倒计时与官方同步 |
| `npm run test:browser` | 使用模拟 GM 接口和数据源验证浏览器完整流程 |
| `npm run check:live` | 联网检查各线路当天时刻表、车次详情及 JR 运行列表 |

浏览器测试在 macOS 默认使用本机 Chrome，路径为 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`。Linux 默认使用 Playwright Chromium，首次运行前安装：

```sh
npx playwright install --with-deps chromium
```

其他浏览器路径通过 `CHROME_PATH` 指定：

```sh
CHROME_PATH=/path/to/chrome npm run test:browser
```

测试截图输出到 `test-results/`。`tests/maps-probe.js` 可在已安装脚本并开始跟随的网页控制台运行，记录两分钟 `watchPosition` 回调，结束后自动注销订阅。

## 持续集成

- **Tests**：运行单元测试，以及 Chromium 和 WebKit 浏览器测试，数据源使用本地样本。
- **Build**：构建用户脚本，检查 JavaScript 语法、SHA-256 和已提交产物是否一致。

两个工作流在推送到 `main` 或提交 Pull Request 时执行。实时数据源检查按需在本地运行。

本地运行 WebKit 测试：

```sh
npx playwright install webkit
BROWSER_ENGINE=webkit npm run test:browser
```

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
