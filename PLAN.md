# OpenCode Rune 时间线道轨插件 — 执行计划

> 状态：方案定稿，待实现  
> 目标宿主：OpenCode (Rune) `0.0.0-dev-1400`，插件契约 `1.15+`  
> 仓库根目录：`D:\File\Project\Github\opencode-rune-timeline-rail`

---

## 1. 目标

复刻旧 Electron 插件 `opencode-desktop-timeline` 的右侧悬浮时间线：

- 右侧竖排刻度，一条**用户消息**一根。
- 当前消息高亮，滚动时跟随。
- 鼠标移入展开卡片，列出全部用户消息。
- 点击刻度或卡片行，跳转到对应消息，并短暂 pulse 高亮。
- 不占布局，不挡空白区域点击。
- 覆盖完整会话历史，而不只是桌面端已加载的最近一页。

### 非目标（v1 不做）

- 侧栏页面（`AddPanel`）。
- 搜索/过滤、助手消息刻度、图片/附件预览。
- 设置页、默认快捷键绑定。
- 旧的 DOM/CSS 补丁、滚动监听、`message.next` 循环。

---

## 2. 关键结论

旧插件是 Electron GUI 插件（Solid + DOM + `gui-experimental.cjs`），Rune 是 Rust 原生渲染，没有 DOM/Electron，旧 GUI 不会加载。

新版用 Rune 的 Luau/Psychoscript 插件 + 原生 `Timeline` 服务：

| 需求 | 旧实现 | 新实现 |
| --- | --- | --- |
| 消息列表 | `session.message.list` + `loadMore(all:true)` | `Timeline.Turns` + `Server.RequestAsync` 全量补旧 |
| 当前消息 | DOM 扫描 + 视口顶部 +100px | `Timeline.ActiveMessage()`（Rune 内部同样是 `LINE = 100.0`） |
| 点击跳转 | 隐藏虚拟内容 + hash/popstate + `message.next` + 等布局 | `Timeline.ScrollToMessage(sid, id, { highlight: true })` |
| 渲染 | `Slot` + `Portal` + 固定 CSS | `window.overlay` 槽位 + `ui.*` 节点 |
| 悬停展开 | CSS `:hover` | `onHover` + `UiEvent.hovered` + 条件渲染 |
| 主题 | `--v2-*` CSS 变量 | 语义 token（`accent` / `surface-1` / `text-weak` 等） |
| 安装 | npm + Vite 构建 | 纯文件夹，零运行时依赖，可直接 GitHub clone |

---

## 3. 仓库与插件目录

仓库根目录就是 Rune 插件根目录，**不要**再套 `src/` 或 `dist/`：

```text
opencode-rune-timeline-rail/
  plugin.toml
  init.js
  history.js
  rail.js
  locales/
    en.json
    zh.json
  dev/                  # 仅开发期类型检查，运行时忽略
    opencode.d.ts
    types/*.d.ts
    tsconfig.json
  PLAN.md
  README.md             # 后续补
  LICENSE               # 后续补
```

安装目标：

```text
%APPDATA%\rune-opencode\plugins\timeline-rail\
```

`plugin.toml`：

```toml
id = "timeline-rail"
name = "Timeline rail"
version = "0.1.0"
contract = "1.15"
description = "DeepSeek-style user message rail for OpenCode Rune"

[[stores]]
name = "visible"
```

说明：

- `contract = "1.15"`：`Timeline` 服务从 1.15 起提供；当前宿主 1.16 可直接运行。
- 不需要 `package.json`、`node_modules`、构建产物。
- `init.js` 里的 `require("@opencode/plugin")` / `require("@opencode/ui")` 由宿主注入。
- `dev/` 只用于 `tsc` 类型检查，Rune 只读 `plugin.toml`、`*.js`、`locales/*.json`、`icons/*.svg`。

---

## 4. 数据流

```text
路由变化 / 首次加载
  → ensureHistory(sessionId, server)
  → GET /api/session/{id}/message?limit=200&order=desc&type=user
  → 跟 cursor.next 翻页（最多 20 页 / 4000 条用户消息）
  → 写入 cache

每次渲染
  → turns = Timeline.Turns(sessionId).filter(role === "user")
  → users = merge(cache 中比 turns[0] 更早的消息, turns)
  → active = Timeline.ActiveMessage()
             → users 中最后一条 id <= active 的用户消息
             → active 为空时取最后一条
  → ticks = sample(users)（>160 条时抽稀，active 始终保留）
  → 点击 → Timeline.ScrollToMessage(sessionId, id, { highlight: true })
```

### 4.1 全量拉取

- 只拉 `type=user`，payload 比旧插件的 `loadMore(all:true)` 小很多。
- 第一页带 `order=desc`；后续只带 `cursor`（cursor 已编码方向）。
- 响应结构：`{ data: [...], cursor: { next } }`。
- 用户消息字段：`{ id, type: "user", text, time: { created } }`。
- 按 `id` 升序排序；ID 是时间可排序的。
- 最多 20 页；超出标记 `complete: false`，卡片底部提示“仅显示最近 N 条”。
- 请求通过 `Server.RequestAsync("GET", path, undefined, { server })`，支持远程会话。
- 失败只 `Console.Warn`，继续显示 `Timeline.Turns` 的已加载部分；下次进入会话重试。

实测（本地服务，只读）：

| 会话 | 首屏 20 条（全类型） | 全量用户消息 | 耗时/体积 |
| --- | --- | --- | --- |
| 当前会话 | 205 KB | 3 条 | 2 ms / 727 B |
| 34 条用户消息的会话 | 277 KB | 34 条 | 22 ms / 1.1 MB |
| 15 条用户消息的会话 | 80 KB | 15 条 | 14 ms / 446 KB |

### 4.2 合并策略

不要直接把 server 全量拼到 `Timeline.Turns`，否则可能把已 revert 或比当前尾部更新的消息加回来。

```js
function mergeUsers(cached, turns) {
  const oldest = turns[0]?.messageId;
  const older = (cached ?? []).filter((m) => !oldest || m.id < oldest);
  const byId = new Map();
  for (const m of older) byId.set(m.id, m);
  for (const t of turns) byId.set(t.messageId, {
    id: t.messageId,
    text: t.text,
    timestamp: t.timestamp,
  });
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
```

- `turns` 是当前已加载尾部的权威数据，包含 revert 过滤和新消息。
- `cached` 只补 `turns[0]` 之前的历史。
- `turns` 为空时先显示全量 cache；等 `Turns` 加载后再按截止点收敛。

### 4.3 当前消息

```js
function pickActiveUser(users, activeId) {
  if (!users.length) return null;
  if (!activeId) return users[users.length - 1].id;
  let candidate = null;
  for (const u of users) {
    if (u.id <= activeId) candidate = u.id;
    else break;
  }
  return candidate ?? users[0].id;
}
```

- 与旧插件 `i.id <= activeMessageId` 的逻辑一致。
- active 是助手消息时，自然落到该回合前面的用户消息。
- active 为空（贴底等）时高亮最后一条。

### 4.4 刻度抽稀

```js
function sampleTicks(users, activeId, max = 160) {
  if (users.length <= max) return users;
  const stride = Math.ceil(users.length / max);
  const shown = users.filter((u, i) => i % stride === 0);
  const active = users.find((u) => u.id === activeId);
  if (active && !shown.includes(active)) {
    shown.push(active);
    shown.sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  return shown;
}
```

- 抽稀只影响刻度显示；卡片仍列全部消息。
- active 强制保留，避免当前消息没有刻度。

### 4.5 缓存

```js
Map<`${server}\n${sid}`, { users, fetchedAt, complete }>
```

- 按会话缓存，TTL 5 分钟。
- 切回会话先用缓存，过期后台刷新。
- 新消息靠 `Timeline.Turns` 响应式更新，不重新拉全量。
- 请求在 `task.spawn` 中异步执行，**绝不在 render 里发请求**。

---

## 5. UI 结构

### 5.1 外层

```js
ui.row({
  pin: { right: 0, top: 0, bottom: 0 },
  h: "full",
  align: "center",
  justify: "end",
  gap: 10,
  onHover: view.Handler((e) => {
    if (e.kind !== "hover") return;
    hovered = e.hovered;
    if (hovered) scrollTarget = activeIndex;
    changed.Fire();
  }),
}, [
  hovered ? card : null,
  ui.col({ w: 28, h: "full", justify: "center", align: "end", gap }, ticks),
])
```

- `window.overlay` 槽位是全窗口覆盖层，空白区域点击穿透；只有刻度/卡片接收输入。
- 行闲置时宽度约 28px；展开后向左扩展为卡片 + 刻度，整体仍 `pin` 在右侧。
- 卡片只在 `hovered` 时渲染，避免透明区域挡点击。
- 鼠标从刻度移入卡片仍在该行内，`onHover` 不会误触发 leave。
- 如果实测发现 Rune 对父容器扩展的 hover 处理不符合预期，退路：
  - `hoverGroup: true` + `revealOnHover: true`；
  - 或 `Popover.Open` 锚定到刻度区。

### 5.2 刻度

- 普通：`w: 10`、`h: 2`、`radius: 1`、`fill: "text-faint"`、`opacity: 0.55`。
- 当前：`w: 18`、`h: 2`、`fill: "accent"`、`opacity: 1`。
- `role: "button"`、`label` 给读屏；`onPress` 跳转。
- 间距分档：
  - `count <= 40` → `gap: 6`
  - `count <= 80` → `gap: 4`
  - `count > 80` → `gap: 2`
- 超过 160 条按 4.4 抽稀。

### 5.3 卡片

```js
ui.col({
  w: 380,
  h: "58%",
  maxH: 560,
  fill: "surface-1",
  radius: 10,
  border: "border-weak",
  borderWidth: 0.5,
  shadow: "floating",
  enter: reduced ? "none" : "fade slide-right",
  exit: reduced ? "none" : "fade slide-right",
}, [
  header,
  ui.virtualList({
    w: "full",
    h: "full",
    count: users.length,
    estimatedRowHeight: 44,
    version: `${users.length}:${activeId}:${historyVersion}`,
    rowVersions: users.map((u) => (u.id === activeId ? "a" : "i")),
    scrollToIndex: scrollTarget,
    renderRow: (index) => row(users[index], activeId),
  }),
])
```

- 头部：`I18n.T("card.count", { count })` + 加载指示 + “点击跳转”提示。
- 行：
  - 左侧 2px 当前标记；
  - 文本 `maxLines: 2`、`truncate`；
  - 时间 `text-weaker`；
  - 当前行 `text-strong`，其他 `text-weak`；
  - `onPress` → `Timeline.ScrollToMessage`。
- `scrollToIndex` 只在卡片打开时设置一次；卡片打开后滚动 active 变化不强制重置，避免列表跳动。
- 空列表显示 `card.empty`。
- 加载中显示 `card.loading`；全量截断显示 `card.truncated`。

### 5.4 主题 token

| 用途 | token |
| --- | --- |
| 当前刻度 | `accent` |
| 普通刻度 | `text-faint` |
| 卡片背景 | `surface-1` |
| 卡片边框 | `border-weak` |
| 卡片阴影 | `floating` |
| 正文 | `text-strong` / `text-weak` |
| 时间/次要信息 | `text-weaker` |
| 行 hover | `surface-hover` |

### 5.5 窄窗口

- `Layout.Narrow()` 为 true 时不渲染道轨。
- 旧插件也只面向桌面端；窄窗口悬浮道轨会挤占空间。

---

## 6. 状态与重绘

```js
const visible = Store.Value("visible", true); // 持久化
const changed = ctx.CreateSignal();
const state = {
  hovered: false,
  scrollTarget: -1,
  cache: new Map(),
};
```

连接原生信号：

```js
Timeline.Changed.Connect(() => changed.Fire());
Timeline.ActiveMessageChanged.Connect(() => changed.Fire());
Sessions.RoutedChanged.Connect((session) => {
  state.hovered = false;
  state.scrollTarget = -1;
  if (session) ensureHistory(session.id, session.serverId);
  changed.Fire();
});
App.ReducedMotionChanged.Connect(() => changed.Fire());
```

- 整个道轨包一层 `view.Memo("rail", version, ...)`。
- version 包含：`changed.Version()`、`props.sessionId`、`state.hovered`、`visible.Get()`、`Layout.Narrow()`。
- `Timeline.Turns` / `ActiveMessage` 在 render 内读取，依赖宿主响应式追踪。
- 主题切换由宿主自动重绘，不需要监听 `Theme.Changed`。

---

## 7. 命令与持久化

```js
ctx.AddCommand({
  id: "toggle",
  title: I18n.T("command.toggle"),
  description: I18n.T("command.toggle.description"),
  keywords: "timeline rail messages 时间线 道轨",
  section: "navigation",
  run: () => {
    visible.Set(!visible.Get());
    changed.Fire();
  },
});
```

- 默认不绑快捷键；用户在 Settings › Shortcuts 自己设。
- `[[stores]] name = "visible"` 持久化显示状态。
- 后续可选：`AddSetting` 加一个开关行；v1 不做。

---

## 8. 文件职责

### `history.js`

- `fetchAllUserMessages(sid, server)`
- `mergeUsers(cached, turns)`
- `pickActiveUser(users, activeId)`
- `sampleTicks(users, activeId, max)`
- 纯函数自检：合并去重、active 映射、抽稀保留 active。

### `rail.js`

- `render(ctx, env)`：外层 `ui.row`、刻度、卡片、virtual list。
- 读取 `Timeline`、`I18n`、`App`、`Layout`。
- 不在 render 里发网络请求。

### `init.js`

- `plugin.defineWindow`
- 获取服务、创建 signal/state、连接信号。
- `ensureHistory` 异步加载。
- `AddSlot` / `AddCommand`。
- 首次路由 `task.defer` 补加载。

---

## 9. 实施顺序

- [ ] 1. 初始化仓库结构：`plugin.toml`、`init.js`、`history.js`、`rail.js`、`locales/`。
- [ ] 2. 从 Rune 仓库复制 `plugins/opencode.d.ts`、`plugins/types/`、`plugins/tsconfig.json` 到 `dev/`，开启 `checkJs`。
- [ ] 3. 实现 `history.js` 纯函数 + 自检断言。
- [ ] 4. 实现 `ensureHistory`：分页、缓存、错误降级。
- [ ] 5. 实现 `rail.js` 外壳：`window.overlay` + 右侧刻度 + active 高亮。
- [ ] 6. 实现 hover 展开 + 卡片 virtual list + 点击跳转。
- [ ] 7. 实现命令、持久化、locales、主题 token、窄屏/减少动态。
- [ ] 8. `--plugin-dir` + `--plugin-hot` 实测，调整间距/动画/卡片高度。
- [ ] 9. 安装到 `%APPDATA%\rune-opencode\plugins\timeline-rail\`，走信任提示并验收。
- [ ] 10. 补 README（安装、使用、截图）与 LICENSE。

---

## 10. 验证清单

### 功能

- [ ] 刻度数 = 用户消息数；34 条消息的会话应看到 34 根。
- [ ] 超过 160 条时抽稀，active 始终保留。
- [ ] 滚动时 active 高亮跟随；贴底高亮最后一条。
- [ ] 悬停刻度区展开卡片；移入卡片不关闭；移出关闭。
- [ ] 点击刻度/卡片行：目标消息贴顶、避让 sticky header、pulse 可见。
- [ ] 切换会话、Home、草稿：显示/隐藏正确，hover 状态重置。
- [ ] 命令显示/隐藏道轨；重启后状态保持。
- [ ] 窄窗口不渲染道轨。

### 交互与主题

- [ ] 道轨空白区域点击穿透：侧栏、输入框、滚动条仍可点。
- [ ] 深色/浅色主题正常。
- [ ] 中文/英文文案正常；时间用 `I18n.Date`。
- [ ] 减少动态效果时无进场/退场动画。

### 数据与错误

- [ ] 全量拉取成功：所有用户消息可见。
- [ ] 全量拉取失败：只显示已加载部分，Console 有警告，不崩。
- [ ] revert/compaction 后不出现已撤销的用户消息。
- [ ] 远程会话（非 local server）使用正确的 `server`。
- [ ] agent 运行中点击跳转正常。

### 工程

- [ ] `opencode-desktop --plugin-index` 能看到 `slot:window.overlay:rail` 和 `timeline-rail.toggle`。
- [ ] `tsc --noEmit -p dev/tsconfig.json` 通过（或仅有已知的宿主类型差异）。
- [ ] Console 无未处理异常。
- [ ] Settings › Extensions › Plugins 可 Reload / 禁用。

---

## 11. 已知风险与限制

1. **hover 父容器扩展**：Rune 对超出父容器的子节点 hit-test 行为需要实测。若卡片可见但无法移入，改用 `hoverGroup` + `revealOnHover`，或 `Popover`。
2. **原生跳转上限**：`ScrollToMessage` 一次最多翻 20 个 transcript 页（约几百条消息）。极老消息可能超时；v1 接受。后续可做“分段跳转”：先跳到中间消息，再跳目标。
3. **全量拉取上限**：20 页 / 4000 条用户消息；超出只显示最近 N 条。极端会话需要分页 UI 或服务端搜索，v1 不做。
4. **Rune dev API**：宿主仍是 dev 构建，插件 API 可能微调；以 `contract = "1.15"` 为基线，升级后跑验证清单。
5. **像素级差异**：Rune 不是 CSS/DOM，旧插件的间距、动画手感和像素不会完全一致；以“行为一致”为准。
6. **跨窗口 Store**：`Store.Value` 是全局共享，但其他窗口可能不会即时重绘；单窗口使用无影响。
7. **无障碍**：v1 以鼠标为主；卡片行可聚焦，刻度不逐个进 Tab 序列，避免 100+ 个停靠点。

---

## 12. GitHub 分发

仓库根目录就是插件根目录，安装：

```powershell
$plugins = "$env:APPDATA\rune-opencode\plugins"
New-Item -ItemType Directory -Force -Path $plugins | Out-Null
git clone https://github.com/<账号>/opencode-rune-timeline-rail.git "$plugins\timeline-rail"
```

更新：

```powershell
git -C "$env:APPDATA\rune-opencode\plugins\timeline-rail" pull --ff-only
```

- 首次运行会弹信任提示；文件变更后会重新弹。
- 开发时用 `--plugin-dir` 指向仓库，配合 `--plugin-hot`，不用反复复制。
- Rune 没有内置“GitHub URL 直接安装”或自动更新；需要 `git pull` 或自定义安装脚本。

---

## 13. 参考

- Rune 插件指南：`crates/opencode-plugin-spec/docs/writing-a-plugin.md`
- 插件 API：`crates/opencode-plugin-spec/docs/api.md`
- 类型定义：`plugins/opencode.d.ts`
- Timeline 实现：`apps/desktop/src/plugin_host/services/timeline.rs`
- 消息导航：`features/history/src/message_nav/mod.rs`
- overlay 槽位：`apps/desktop/src/plugin_host/ui/slots.rs`