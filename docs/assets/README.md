# README 资源

`logo.svg` 是项目原创图标，扩展图标 `extension/icons/*.png` 由它导出。`following.png` 由实际扩展面板截图生成，使用浏览器测试中的本地示例车次，不包含设备真实位置。

重新生成界面预览：

```sh
npm run build
DOCS_SCREENSHOTS_DIR=docs/assets npm run test:browser
```

重新导出扩展图标：

```sh
for s in 16 32 48 128; do rsvg-convert -w $s -h $s docs/assets/logo.svg -o extension/icons/$s.png; done
```

图标与界面截图采用项目的 MIT 许可证。
