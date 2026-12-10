# Contributing

欢迎提交问题、文档修正和代码改进。参与讨论时请遵守[行为准则](CODE_OF_CONDUCT.md)。

## 报告问题

先搜索已有 [Issues](https://github.com/Gu-Haojia/shinkansen-follow/issues)。新问题请提供扩展版本、Chrome 版本、操作系统和复现步骤。位置异常还需提供数据模式、车次和日本时间，便于重放同一段行程。

安全漏洞请使用[私密报告入口](https://github.com/Gu-Haojia/shinkansen-follow/security/advisories/new)，详见[安全政策](SECURITY.md)。

## 提交修改

1. Fork 仓库，从 `main` 创建分支。
2. 完成修改，运行相关检查。
3. 提交 Pull Request，说明问题、改动和验证结果。

较大的功能或数据源调整，建议先开 Issue 讨论。每个 PR 尽量解决一个问题。

```sh
npm ci
npm test
npm run build
```

修改定位、移动模式或面板时，还需运行 `npm run test:browser`。`dist/` 为构建产物，不纳入版本库。

## 轨道与时刻表

轨道文件由构建脚本生成，处理流程见[数据说明](data/README.md)。更新源数据时请保留来源、许可、基准日期和校验值。

数据源适配器的测试使用本地样本。联网检查使用 `npm run check:live`；完整时刻表不随扩展分发。

环境配置和测试命令见[开发文档](docs/development.md)。
