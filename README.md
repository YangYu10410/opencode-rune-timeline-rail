# OpenCode Rune 时间线道轨插件

复刻旧 Electron 插件 `opencode-desktop-timeline` 的右侧悬浮时间线，改为 OpenCode Rune
原生的 Luau/Psychoscript 实现，不再依赖 DOM 补丁。

- 每条用户消息一根刻度；当前可见消息高亮。
- 鼠标移入道轨展开卡片，列出全部用户消息。
- 点击刻度或卡片行跳到对应消息，并短暂 pulse 高亮。
- 道轨挂在 `window.overlay`，不占布局，空白区域的点击会穿透。
- 完整历史：`Timeline.Turns` 先画，后台再分页拉全量用户消息，长会话不会停在已加载的窗口。

## 环境要求

- OpenCode Rune，插件契约 **1.15** 或更新（需要 `Timeline` 服务）。
- 无 npm、无构建步骤、无运行时依赖；仓库根目录就是插件目录。

## 安装

仓库根目录就是插件文件夹，放到任一自动发现的插件目录即可（二选一）：

- 全局配置目录（所有通道通用，推荐）：`~/.config/opencode/plugins/timeline-rail`，Windows 为 `$env:USERPROFILE\.config\opencode\plugins\timeline-rail`
- 共享插件目录：`$env:APPDATA\rune-opencode\plugins\timeline-rail`

```powershell
$plugins = "$env:USERPROFILE\.config\opencode\plugins"
New-Item -ItemType Directory -Force -Path $plugins | Out-Null
git clone https://github.com/YangYu10410/opencode-rune-timeline-rail.git "$plugins\timeline-rail"
```

启动 Rune，首次会弹“是否启用插件”，同意后生效；也可以在「设置 › 扩展 › 插件」里点 Reload。更新（按实际安装目录调整）：

```powershell
git -C "$env:USERPROFILE\.config\opencode\plugins\timeline-rail" pull --ff-only
```

如果装在共享目录，把 `$env:USERPROFILE\.config\opencode\plugins` 换成 `$env:APPDATA\rune-opencode\plugins`。

开发时不用反复复制，直接指向本仓库：

```powershell
opencode-desktop --plugin-dir "D:\File\Project\Github\opencode-rune-timeline-rail" --plugin-hot
opencode-desktop --plugin-index
```

## 使用

在会话右侧靠近边缘的位置悬停，展开消息卡片；点击刻度或卡片行跳转。命令
**时间线道轨：显示/隐藏** 切换道轨并记住状态，可在“设置 › 快捷键”里自行绑定按键。

## 开发

```powershell
node dev/selfcheck.js
npx -y -p typescript@5.9.3 tsc --noEmit -p dev/tsconfig.json
```

`dev/` 只放类型声明和自检脚本，Rune 运行时忽略。

## 已知限制

- 全量历史最多 20 页 / 4000 条用户消息；到上限时卡片底部会提示。
- `Timeline.ScrollToMessage` 单次最多翻 20 个 transcript 页；极老消息可能超时，但道轨仍会显示。
- 以鼠标为主：卡片靠悬停打开；刻度是可点击按钮，可能进入 Tab 序列；卡片行只在打开时构建。
- overlay 覆盖整个窗口，所以右侧面板打开时会压在道轨下面。
- Rune 仍是 dev 构建，插件 API 可能微调；升级后请重跑检查。

## 许可证

MIT
