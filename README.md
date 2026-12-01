# PasteBox

一个用 [nsh](https://nsh.dev/zh-CN) 写的 macOS 剪贴板历史工具，交互参考 PasteNow：常驻菜单栏，按快捷键弹出面板，搜索、预览、一键粘贴回当前 App。

## 功能

- 自动记录文本、链接、颜色、代码、文件、图片（图片只在本次运行内保留）
- `⌘⇧V` 呼出 / 关闭面板（任意 App 内都能按），面板出现在鼠标所在位置，靠近屏幕边缘时自动翻到另一侧；从 Finder / 聚焦搜索再次打开 App 也会弹出面板
- 搜索，按分类筛选（`⇥` 切换），置顶的条目排在最前，清空历史时不会删掉
- `↑↓` 选择，`↩` 粘贴到之前的 App，`⌘↩` / `⌘C` 只复制不粘贴，`⌘1–9` 快速粘贴
- `⌘P` 置顶，`⌘⌫` 删除，右键条目弹出菜单
- 菜单栏图标：暂停记录、开关自动粘贴、清空历史、退出
- 最多 300 条，保存在 `~/Library/Application Support/dev.local.pastebox/`

## 开发

```bash
nsh run . --target macos   # 热重载开发
nsh check                  # 类型检查
nsh test                   # 测试
nsh package --target macos # 打包到 .nsh/out/PasteBox.app
```

## 自动粘贴权限

选中条目后会通过 System Events 模拟按下 `⌘V`。第一次使用时，到「系统设置 → 隐私与安全性 → 辅助功能」里允许 PasteBox（菜单栏里有「授予辅助功能权限…」可以直接跳过去）。没开这个权限时，内容照样会复制到剪贴板，只是要自己按 `⌘V`。
