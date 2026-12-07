# agy-context-pane

[English](README.md) · [简体中文](README.zh-CN.md)

面向 Antigravity 的**官方原生上下文监控侧边栏 UI 插件（MCP App）**，直接挂载在右侧边栏 `aux_pane`，实时展示上下文窗口占用、Prompt Cache 命中率与轮次净变化。

基于 Antigravity 官方插件机制（`~/.gemini/config/plugins/agy-context-pane/`）与 `@modelcontextprotocol/ext-apps`（SEP-1865）构建：
- **不改 `app.asar` / `.exe`** —— 与汉化启动器零冲突，Antigravity 版本更新不覆盖。
- **不走外部桌面浮窗** —— 原生嵌入右侧边栏 `aux_pane`，配色随宿主自动同步。
- **真实官方数据源** —— 增量解析本机 `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` 中的 `PLANNER_RESPONSE` 与 `CHECKPOINT` 记录。

## 界面预览

| 深色宿主主题（中文 · 已锁定会话） | 浅色宿主主题（英文 · 超 80% `/compact` 预警） |
| :---: | :---: |
| ![深色中文侧栏](docs/screenshots/dark-zh-active.png) | ![浅色英文预警侧栏](docs/screenshots/light-en-warning.png) |

## 核心功能（v0.1.0）

- **宿主主题实时同步 + 手动切换**：通过 `applyDocumentTheme`、`applyHostStyleVariables` 与 `onhostcontextchanged` 实时匹配任何深/浅色 Antigravity 主题，顶部提供 **自动 / 深色 / 浅色** 切换胶囊并持久化至 `${PLUGIN_DATA}`。
- **轻量中英双语切换**：零依赖内置词典，默认按宿主 `hostContext.locale` 自动匹配（`zh*` 显示中文，其余显示英文），顶部提供 **自动 / 中 / EN** 按钮并持久化至 `${PLUGIN_DATA}`（兼容第三方汉化环境下宿主 locale 仍返回 `en-US` 的场景）。
- **真实上下文与缓存统计**：
  - **上次总输入** = `input_tokens + cache_read_tokens`（已在真实 Gemini 与 Claude 日志中实证核验）。
  - **缓存读入占比（%）** 与当轮新增未缓存 Token 明细。
  - **相邻两轮净变化**：自动单独标记 **切换模型** 与 **`/compact` 压缩**（识别官方 `CHECKPOINT` 边界）。
  - **可配置模型参考上限进度条**：`<60%` 绿 / `60%–80%` 黄 / `>80%` 红并提示运行 `/compact`；未知模型仅展示精确 Token 数，不猜测百分比。
  - **原生 20 行 SVG 迷你趋势条**：展示最近 15 轮总输入走势，不引入重图表库。
- **会话识别与防抢屏锁定**：
  - 从侧栏 `+` 菜单空参 `{}` 启动时，默认展示最近有模型响应的用户对话（标明「最近更新」，自动避让临时子代理）。
  - 下拉点选或点击「锁定」后死锁在该会话（经 app-only tool 持久化到磁盘），后台运行其他对话或当前对话启动子代理均不会跳屏。
- **容错增量日志读取器**：按字节偏移与 UTF-8 `StringDecoder` 增量读取，正确处理半行写入、截断与文件重写，异常 JSON 行安全跳过不崩溃。

## 安装与使用

### 环境要求
- [Node.js](https://nodejs.org/) 22+（确保 `node` 在 `PATH` 中）
- [pnpm](https://pnpm.io/) 10+

### 本地构建并安装

```bash
git clone https://github.com/sherry-labs/agy-context-pane.git
cd agy-context-pane
pnpm install
pnpm run dev:sync
```

`pnpm run dev:sync` 会将前端打成单文件 HTML（`dist/ui/index.html`，满足 MCP App 严格 CSP）、将 MCP Server 打包为单文件（`dist/server.mjs`），并自动同步到插件目录（无需拷贝 `node_modules`）：

```text
~/.gemini/config/plugins/agy-context-pane/
├── plugin.json
├── mcp_config.json
├── assets/logo.svg
└── dist/
    ├── server.mjs
    └── ui/index.html
```

Antigravity 会自动发现 `~/.gemini/config/plugins/` 下的插件，无需重启即可在右侧边栏 `+` 菜单中打开 **Context** 面板（或在对话中让助手打开 Context Monitor）。

## 自定义模型参考上限

内置参考上限覆盖常见 Gemini、Claude 与 GPT-4o 系列；未知模型默认不估算百分比。

如需覆盖或新增模型上限，可在 `${PLUGIN_DATA}/model-limits.json` 创建映射表（Windows 默认路径为 `%USERPROFILE%\.gemini\antigravity\plugin_data\agy-context-pane\model-limits.json`，macOS/Linux 为 `~/.gemini/antigravity/plugin_data/agy-context-pane/model-limits.json`）：

```json
{
  "my-custom-model-pro": 256000,
  "claude-3-7-sonnet": 200000
}
```

也可通过环境变量 `AGY_MODEL_LIMITS_FILE` 指定自定义 JSON 路径。

## 开发与测试

```bash
pnpm run typecheck   # TypeScript 严格类型检查
pnpm run test        # 54 个离线 Vitest 单元与集成测试
pnpm run lint        # Biome 代码检查与格式化校验
pnpm run build       # 构建单文件 UI 与打包 MCP Server
pnpm run dev:sync    # 构建并同步至本机 Antigravity 插件目录
```

本机真实 `transcript.jsonl` 字段与 Token 口径核查记录见 [docs/transcript-schema-audit.md](docs/transcript-schema-audit.md)。

## 首版明确不做

为保持 v0.1.0 精准克制，不做不准确的“按工具名归因 Top 5”、全局统计排行或复杂多页设置面板。

## 许可证

[MIT](LICENSE)
