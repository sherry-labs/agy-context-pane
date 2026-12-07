# agy-context-pane

[![Antigravity](https://img.shields.io/badge/Antigravity-2.34%2B-2563eb?style=flat-square)](https://antigravity.google)
[![Version](https://img.shields.io/badge/release-v1.0.0-16a34a?style=flat-square)](https://github.com/sherry-labs/agy-context-pane/releases/tag/v1.0.0)
[![MCP App](https://img.shields.io/badge/MCP%20App-SEP--1865-7c3aed?style=flat-square)](https://github.com/modelcontextprotocol/ext-apps)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](LICENSE)

[English](README.md) · [简体中文](README.zh-CN.md)

面向 Antigravity 的**官方原生高交互上下文驾驶舱插件（MCP App）**，同时支持右侧边栏（`aux_pane`）实时监控与左侧导航栏全局对话总览页（`global`）。

基于 Antigravity 官方插件架构（`~/.gemini/config/plugins/agy-context-pane/`）与 `@modelcontextprotocol/ext-apps`（SEP-1865）构建：
- **不改 `app.asar` / `.exe`** —— 与第三方汉化启动器零冲突，Antigravity 版本更新不覆盖。
- **不走外部桌面浮窗** —— 原生嵌入右侧栏 `aux_pane` 与左侧 `global` 全局视图，配色随宿主实时同步。
- **100% 真实日志事实** —— 增量解析 `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` 中的 `PLANNER_RESPONSE`、`CHECKPOINT`、`tool_calls` 与 `error` 字段。

## 界面预览

> **使用建议**：建议拖动中间分割线将右侧栏**拉到最窄位置（最右边）**使用，卡片比例最紧凑顺眼，也不占对话区空间。

| 深色驾驶舱（右侧栏 · 快捷抢救 + 触碰文件） | 浅色预警态（右侧栏 · 超 80% 预警 + 累计总账） |
| :---: | :---: |
| ![深色中文驾驶舱](docs/screenshots/dark-zh-active.png) | ![浅色英文预警驾驶舱](docs/screenshots/light-en-warning.png) |

### 左侧「全局对话总览页」（`global` 入口）

![全局对话总览页](docs/screenshots/global-overview.png)

## 核心功能（v1.0.0）

### 1. 宿主主题实时同步 + 轻量中英双语切换
- 接入 `applyDocumentTheme`、`applyHostStyleVariables` 与 `onhostcontextchanged`，同向明暗像素级复用宿主 CSS 变量，顶部提供 **自动 / 深色 / 浅色** 切换胶囊（反向强制时使用纯中性炭灰/浅灰兜底，无偏色）。
- 零依赖 `src/ui/locales.ts`（`en` / `zh-CN`）按 `hostContext.locale` 自动匹配，顶部提供 **自动 / 中 / EN** 按钮并持久化到 `${PLUGIN_DATA}/state.json`（兼容第三方汉化环境）。

### 2. 可交互单轮时间线 + 暴涨 / 掉缓存标记
- **上次总输入** = `input_tokens + cache_read_tokens`（已在真实 Gemini 与 Claude 日志中实证核验）；未知模型仅展示精确 Token，绝不猜百分比。
- **原生 SVG 迷你趋势条 + 近期轮次时间线**：悬停或点击任意柱条即可查看单步详情，展开「近期轮次」展示最近 15 轮每一步的时间、模型、总上下文、净变化、异常标记（**橙色**单步暴涨 `>20k`、**蓝色** `/compact` 断崖、**红色**缓存骤降 `<50%`、**紫色**切换模型、错误标记）以及该步真实记录的 `tool_calls` 工具名汇总（只摆事实，不做猜测归因）。

### 3. 本对话累计消耗总账 + 分模型统计
- 增量汇总整份 `transcript.jsonl`：累计新增输入（`Σ input_tokens`）、累计缓存读入（`Σ cache_read_tokens`）、累计输出（`Σ output_tokens`）、整场平均缓存命中率、总工具调用次数、出错步数（`error`）与压缩次数（`CHECKPOINT`）。
- 按 `model` 分组展示轮次、累计输出与平均缓存命中率。

### 4. 上下文抢救快捷动作栏（按 `hostCapabilities` 自动显隐）
默认直接展开展示（可按需手动收起），达到黄/红预警阈值或缓存骤降 `<50%` 时自动高亮提示：
- **整理交接摘要**（`app.sendMessage`）：向当前对话发送结构化交接请求（已完成 / 关键文件 / 当前阻塞 / 下一步）。
- **带摘要开新对话**（`app.sendMessage` + `_meta["com.google.antigravity/message"] = { target: "new" }`）：在同项目一键拉起新对话，并带入最新交接摘要与近期涉及文件。
- **下一句省流模式**（`app.updateModelContext`）：为用户的下一条消息挂载省流提醒胶囊（零额外轮次，支持一键取消）。
- **一键压缩上下文**：在侧栏视图中直接通过 `app.sendMessage("/compact")` 触发压缩；在不支持 `message` 能力的视图（如 `global` 全局页）中自动降级为复制 `/compact`。
- **打开日志 / 复制报告**：通过 `com.google.antigravity/toggle-aux-pane` 直接打开当前 `transcript.jsonl`（不支持时降级复制路径），并支持一键复制精简 Markdown 用量报告。

### 5. 触碰文件直开、全局置顶/标星/归档与自定义快捷模板
- **本对话触碰文件（默认折叠）**：从真实 `edit_file` / `write_file`（**改**）与 `read_file`（**读**）的 `tool_calls` 中提取并去重，按“有改动优先 + 频次”展示前 8 个文件；点击任意文件直接调用 `com.google.antigravity/toggle-aux-pane`（合法 `file:///` URI）在侧栏新标签页打开（不支持时降级复制路径）。
- **死锁会话防抢屏**：会话选择下拉框自动过滤子代理，默认跟踪最近活跃的用户对话；锁定后后台对话与子代理均不会跳屏。
- **单一数据源真实标题与双向同步操作**：自动读取 Antigravity 官方真实对话标题（优先 `ConversationService`，否则只读解析本机 `~/.gemini/antigravity/annotations/<id>.pbtxt` 并完整解码 UTF-8 中文转义）；仅当 MCP 进程连通 `ConversationService` 时才展示 `✎` 重命名按钮与全局总览页的「置顶 / 标星 / 归档」按钮（调用 `UpdateConversation` 无损同步，不连通时自动隐藏）。
- **轻量设置抽屉（`⚙`）**：直接在面板中修改黄/红灯阈值、自动刷新间隔（`3s` / `5s` / `10s` / `手动`）、自定义模型上限，以及编辑「整理交接摘要 / 下一句省流胶囊」提示词模板与最多 2 个自定义快捷动作槽（支持 `sendMessage` 或 `updateModelContext`，附一键恢复默认）。
- **全局对话总览页（`global` 入口）**：一屏卡片网格浏览所有近期活跃对话的标题、模型、进度条与最后活跃时间，点击卡片直接进入详情（在 `global` 视图下自动隐藏依赖 `message` / `updateModelContext` 的按钮）。

## 安装与使用

### 环境要求
- Antigravity **2.34+**
- [Node.js](https://nodejs.org/) 22+（确保 `node` 在 `PATH` 中）
- [pnpm](https://pnpm.io/) 10+

### 本地构建并安装

```bash
git clone https://github.com/sherry-labs/agy-context-pane.git
cd agy-context-pane
pnpm install
pnpm run dev:sync
```

`pnpm run dev:sync` 会打包单文件 HTML（满足 MCP App 严格 CSP）与单文件 MCP Server（无需拷贝 `node_modules`），并自动同步至 `~/.gemini/config/plugins/agy-context-pane/`。

安装后可在右侧边栏 `+` 菜单打开 **Context**，或在左侧主导航栏打开 **Context Monitor** 查看全局总览页。

## 开发与测试

```bash
pnpm run typecheck   # TypeScript 严格类型检查
pnpm run test        # 125 个离线 Vitest 单元与集成测试
pnpm run lint        # Biome 代码检查与格式化校验
pnpm run build       # 构建单文件 UI 与打包 MCP Server
pnpm run dev:sync    # 构建并同步至本机 Antigravity 插件目录
```

本机真实 `transcript.jsonl` 字段、工具调用与环境实测记录见 [docs/transcript-schema-audit.md](docs/transcript-schema-audit.md)。

## 许可证

[MIT](LICENSE)
