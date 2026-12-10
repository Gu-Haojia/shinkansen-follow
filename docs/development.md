# 开发与测试

## 构建

使用 Node.js 22。GitHub Actions 使用相同版本运行测试和构建。

```sh
npm ci
npm run build
npm test
```

源码是原生 JavaScript 模块，构建脚本把它们与清单、面板页面和图标复制到 `dist/extension`，并把 `package.json` 的版本号写入清单：

```text
dist/extension/
├── manifest.json
├── panel.html
├── icons/
└── src/
```

在 `chrome://extensions` 开启开发者模式，点击「加载已解压的扩展程序」并选择 `dist/extension`。修改源码后重新构建，再点击扩展卡片上的刷新按钮。`dist/` 不纳入版本库。

## 源码结构

| 文件 | 职责 |
| --- | --- |
| `extension/manifest.json` | 扩展清单（Manifest V3）；版本号在构建时写入 |
| `extension/panel.html` | 面板页面，用作工具栏弹窗和侧边栏 |
| `src/network.js` | 线路拓扑、车站名称和跨线寻路 |
| `src/track-data.js` | 生成的轨道编码数据 |
| `src/tracks.js` | 轨道解码与站间路径拼接 |
| `src/elevation-data.js` | 生成的沿线海拔剖面 |
| `src/elevation.js` | 按里程查询海拔 |
| `src/core.js` | 时间、距离、行程阶段和位置推算 |
| `src/providers.js` | JR 与 Yahoo! 数据适配 |
| `src/journey.js` | 行程进度、倒计时和方向筛选 |
| `src/follow.js` | 选车、暂停、继续与换车状态 |
| `src/emulation.js` | 调试协议命令的构造：定位覆盖及其漂移、移动模式、错误过滤脚本 |
| `src/debugger.js` | `chrome.debugger` 连接管理与按标签页的状态 |
| `src/platform.js` | 扩展存储与数据源请求 |
| `src/background.js` | 后台服务：每秒推送坐标、刷新官方数据、处理面板消息 |
| `src/panel.js` | 面板：选车、跟随和标签页开关 |

面板把跟随状态写入 `chrome.storage.local`，后台服务监听变化并驱动调试接口；面板通过消息请求后台开关某个标签页。`src/track-data.js` 由 `npm run build:tracks` 生成，`src/elevation-data.js` 由 `npm run build:elevation` 生成（接口响应缓存在 `data/source/gsi-elevation-cache.json`，重建无需联网）。修改轨道数据时，先阅读[数据处理说明](../data/README.md)。

## 测试命令

| 命令 | 范围 |
| --- | --- |
| `npm test` | 时间边界、轨道路径、速度曲线、调试命令与连接管理、车次状态、筛选、倒计时与官方同步 |
| `npm run test:browser` | 在 Chromium 中加载 `dist/extension`，用本地数据样本验证跟随、移动模式和解除接管 |
| `npm run check:live` | 联网检查各线路当天时刻表、车次详情及 JR 运行列表 |

浏览器测试需要先构建，默认使用 Playwright 自带的 Chromium。首次运行前安装：

```sh
npx playwright install --with-deps chromium
```

其他浏览器的路径通过 `CHROME_PATH` 指定，`HEADED=1` 可显示窗口。指向正式版 Google Chrome 时，测试在临时资料目录中通过调试协议安装扩展（正式版已不接受 `--load-extension` 参数），不影响日常使用的个人资料：

```sh
CHROME_PATH=/path/to/chromium npm run test:browser
```

测试截图输出到 `test-results/`。

## 持续集成

- **Tests**：运行单元测试和 Chromium 扩展测试，数据源使用本地样本。
- **Build**：构建扩展，检查清单版本和模块语法。

两个工作流在推送到 `main` 或提交 Pull Request 时执行。实时数据源检查按需在本地运行。

## 历史验证记录

以下记录对应 0.6 及更早的用户脚本版本和当时的测试环境：

- [Google Maps 定位与后台回调](google-maps-stability.md)
- [轨道几何修复](track-geometry-fix.md)
- [v0.3 行程面板](ui-v0.3-validation.md)
- [v0.4 界面调整](ui-v0.4-validation.md)
- [手动刷新](manual-refresh-validation.md)
- [选车与跟随合并](one-click-follow-validation.md)
- [时刻表连续推进](timetable-projection-validation.md)

反馈问题时请提供扩展版本、Chrome 版本、数据模式、车次、日本时间和复现步骤。定位偏差可附上地图地名或坐标。
