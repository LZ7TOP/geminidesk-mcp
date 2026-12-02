# 前端模块化重构需求与实施方案（Frontend Modularization Plan）

## Goal Description

当前项目前端代码（`web/src/`，共约 11,600+ 行）存在**页面、业务逻辑、子组件、工具函数与样式高度耦合在单文件中**的问题，导致单文件体积过大、开发维护困难、样式边界不清晰：

- **超大单文件页面**：`web/src/views/` 下 8 个页面均采用单文件组织，其中 `AntigravityView.tsx` 高达 **2,863 行**（主组件函数本身超过 2,200 行），`ConfigView.tsx` **1,373 行**，`FilesView.tsx` **1,058 行**，`OverviewView.tsx` **801 行**，`OpsView.tsx` **727 行**，`LogsView.tsx` **673 行**，`SettingsView.tsx` **664 行**，`TerminalView.tsx` **487 行**；入口 `App.tsx` 也达 **675 行**。
- **样式集中混杂**：`web/src/styles/app.css`（506 行）中同时包含全局基础样式（1–151 行）与仅属于模型协同页（`AntigravityView`）和 `MarkdownRenderer` 的 `.prism-*` 专属光学主题样式（152–506 行，共 355 行）。
- **基础组件堆叠**：`web/src/components/ui.tsx`（450 行）将 `ToastHost`、`ModalDialog`、`Card`、`Badge`、`SegmentedTabs`、`CopyBox`、`Button`、`BrandLogo` 等全部混在同一个文件中；`MarkdownRenderer.tsx`（469 行）也把解析器、代码块、Mermaid 图表渲染全部写在一起。

本方案制定了一套**前端模块化拆分需求与重构规范**：将每个大页面拆分为独立的页面目录，实现**页面入口、子组件、自定义 Hooks、局部类型/工具函数、页面专属样式**的分离管理，在不改变任何现有功能、交互与视觉效果的前提下，显著提升可维护性与开发效率。

---

## 已确认的架构决策（Confirmed Decisions）

1. **目录命名**：将 `web/src/views/` 正式迁移为 `web/src/pages/`，每个页面拥有独立目录（如 `pages/antigravity/`、`pages/config/` 等）。
2. **样式隔离方案**：采用 **Tailwind CSS v4 + 作用域 `.css` + `*.module.css`** 混合策略：
   - 全局 `web/src/styles/app.css` 仅保留基础 Reset、主题变量与通用滚动条/弹窗/终端基础样式。
   - 复杂多主题块（如 `.prism-studio`、`.prism-prose`）保留作用域 `.css` 并下沉至对应页面/组件目录独立引入。
   - 新增页面或组件的局部样式统一使用 CSS Modules（`*.module.css`），并在 `web/src/vite-env.d.ts` 中补充 `/// <reference types="vite/client" />` 以支持 TypeScript 严格类型校验。
3. **实施节奏**：按 **Phase 1 → Phase 4 分阶段推进**，**优先试点 Phase 1（全局样式、基础 UI 组件与 App 壳层）+ Phase 2（`AntigravityView` 与 `ConfigView` 核心页）**，验收通过后再推进 Phase 3 与 Phase 4。

---

## 实施进度总览（Execution Progress）

| 阶段        | 范围                                                                      | 状态          | 核心指标验收                                                                                                 |
| :---------- | :------------------------------------------------------------------------ | :------------ | :----------------------------------------------------------------------------------------------------------- |
| **Phase 1** | 全局样式解耦、基础 UI/通用组件拆分、`App.tsx` 壳层与全局 Hooks            | **已完成 ✅** | `app.css` 506 → **150 行**；`App.tsx` 675 → **171 行**；`ui.tsx` / `MarkdownRenderer.tsx` 已按模块拆分       |
| **Phase 2** | `AntigravityView` → `pages/antigravity/`、`ConfigView` → `pages/config/`  | **已完成 ✅** | `antigravity/index.tsx` 2,863 → **193 行**；`config/index.tsx` 1,373 → **93 行**                             |
| **Phase 3** | `FilesView`、`OverviewView`、`OpsView` 迁移至 `pages/`                    | **已完成 ✅** | `files/index.tsx` 1,058 → **198 行**；`overview/index.tsx` 801 → **157 行**；`ops/index.tsx` 727 → **41 行** |
| **Phase 4** | `LogsView`、`SettingsView`、`TerminalView` 迁移至 `pages/`，移除 `views/` | **已完成 ✅** | `logs/index.tsx` 673 → **59 行**；`settings/index.tsx` 664 → **50 行**；`terminal/index.tsx` 487 → **56 行** |

> **Phase 1–4 自动化验收结果**：`npm run typecheck` 通过、`npm run format:check` 通过、`npm run build`（服务端 `tsc` + Vite 生产构建）通过，`web/src/views/` 已完全清理，全部 8 大页面入口均严格 ≤ 200 行。

---

## 重构设计规范与目标指标

### 1. 代码拆分硬性指标（需求标准）

| 模块类型                             | 重构前现状                   | 重构后目标规范                                                              |
| :----------------------------------- | :--------------------------- | :-------------------------------------------------------------------------- |
| 页面入口文件（`index.tsx`）          | 487 ~ 2,863 行               | **≤ 200 行**（仅负责状态组装与子组件编排）                                  |
| 单个子组件文件                       | 混杂在页面内或 450+ 行       | **≤ 250 行**（单一职责，Props 接口清晰）                                    |
| 样式文件（`*.css` / `*.module.css`） | 全部堆在 `app.css`（506 行） | 全局 `app.css` **≤ 160 行**；页面/组件样式各自独立存放并由对应组件 `import` |
| 业务逻辑与副作用                     | 直接写在组件体内             | 抽离为 `hooks/use*.ts`，与 UI 渲染解耦                                      |
| 局部类型与纯函数                     | 散落在组件文件顶部           | 抽离至同级 `types.ts` 与 `utils.ts`                                         |

### 2. 目标目录结构总览

```mermaid
flowchart TD
    SRC["web/src/"] --> ENV["vite-env.d.ts (Vite & CSS Modules 类型声明)"]
    SRC --> STYLES["styles/ (全局基础样式与主题变量)"]
    SRC --> LIB["lib/ (API 请求与通用工具)"]
    SRC --> HOOKS["hooks/ (全局 Hooks: 主题/SSE/快捷键)"]
    SRC --> TYPES["types.ts (全局共享类型)"]
    SRC --> LAYOUTS["layouts/ (AppLayout 壳层: 侧边栏/顶栏/弹窗)"]
    SRC --> COMP["components/"]
    COMP --> UI["ui/ (基础 UI 原语: Button/Modal/Card/Toast...)"]
    COMP --> COMMON["common/ (业务通用组件: Select/MarkdownRenderer/Modals)"]
    SRC --> PAGES["pages/ (各独立业务页面目录)"]
    PAGES --> P1["antigravity/ (index.tsx + AntigravityPage.css + *.module.css + components/ + hooks/)"]
    PAGES --> P2["config/ (index.tsx + *.module.css + components/)"]
    PAGES --> P3["files/ (index.tsx + *.module.css + components/ + hooks/)"]
    PAGES --> P4["overview/ (index.tsx + *.module.css + components/)"]
    PAGES --> P5["ops/ (index.tsx + *.module.css + components/)"]
    PAGES --> P6["logs/ (index.tsx + *.module.css + components/)"]
    PAGES --> P7["settings/ (index.tsx + *.module.css + components/)"]
    PAGES --> P8["terminal/ (index.tsx + TerminalPage.module.css + components/ + hooks/)"]
```

---

## Proposed Changes

以下按依赖层级与实施阶段（Phase 1 ~ Phase 4）详细规划每个模块的拆分方案。

---

### Phase 1：全局样式解耦、基础组件与 App 壳层拆分（已完成 ✅）

#### 1. TypeScript 与全局样式拆分（`web/src/` & `web/src/styles/`）

- [x] **[NEW]** `web/src/vite-env.d.ts`：添加 `/// <reference types="vite/client" />`，确保所有 `*.module.css` 导入在 `tsc --noEmit -p web/tsconfig.json` 下无类型报错。
- [x] **[MODIFY]** `web/src/styles/app.css`：精简至 **150 行**，仅保留全局 Reset、主题变量、`dialog:modal`、`.table-scroll`、`.toast-region[popover]`、`.xterm-container` 及滚动条样式。
- [x] **[NEW]** `web/src/pages/antigravity/AntigravityPage.css` + `AntigravityPage.module.css`：承接 `.prism-studio` 4 套光学主题变量、`.prism-composer-card`、`.prism-keycap`、`.prism-stream-caret` 与弹簧动画。
- [x] **[NEW]** `web/src/components/common/MarkdownRenderer/MarkdownRenderer.css`：承接 `.prism-prose`、`file://` 内联芯片与 `.prism-mermaid-svg` 样式。

#### 2. 基础组件拆分（`web/src/components/ui/` & `web/src/components/common/`）

- [x] **[DELETE]** `web/src/components/ui.tsx`：拆分为 `Button.tsx`、`Card.tsx`、`Badge.tsx`、`SegmentedTabs.tsx`、`CopyBox.tsx`、`ModalDialog.tsx`、`ToastHost.tsx`、`BrandLogo.tsx`，并通过 `web/src/components/ui/index.ts` 统一导出（向后兼容未迁移视图）。
- [x] **[MODIFY]** `web/src/components/MarkdownRenderer.tsx` → `web/src/components/common/MarkdownRenderer/`：拆分为 `index.tsx`、`markdownParser.ts`、`PrismCodeBlock.tsx`、`MermaidDiagramBlock.tsx`、`MarkdownRenderer.css`。
- [x] **[MOVE]** `Select.tsx`、`FolderPickerModal.tsx`、`AuditDetailModal.tsx`：统一归档至 `web/src/components/common/`。

#### 3. 应用主壳层拆分（`web/src/App.tsx` → `web/src/layouts/` + `web/src/hooks/`）

- [x] **[NEW]** `web/src/hooks/useTheme.ts`、`web/src/hooks/useLiveLogsSse.ts`、`web/src/hooks/useAppBootstrap.ts`：抽离主题持久化、SSE 日志流与全局初始化/一键启停逻辑。
- [x] **[NEW]** `web/src/layouts/`：`nav.ts`、`AppSidebar.tsx`、`AppHeader.tsx`、`MobileNavDrawer.tsx`、`AuthModal.tsx`、`CommandPaletteModal.tsx`、`index.ts`。
- [x] **[MODIFY]** `web/src/App.tsx`：由 675 行精简至 **171 行**，仅负责壳层组装与页面路由渲染。

---

### Phase 2：核心重型页面拆分（已完成 ✅）

#### 1. 模型协同工作台（`AntigravityView.tsx`，2,863 行 → `web/src/pages/antigravity/`）

- [x] 已删除 `web/src/views/AntigravityView.tsx`，完成模块化迁移，入口 `index.tsx` 精简至 **193 行**：

```text
web/src/pages/antigravity/
├── index.tsx                      # 页面主容器（193 行，组合各区块）
├── AntigravityPage.css            # .prism-studio 4 套光学主题与弹簧动画作用域样式
├── AntigravityPage.module.css     # 页面级局部布局样式
├── types.ts                       # NavView, PrismThemeKey, OfficialSnapshot, ConversationItem, ChatTurn 等
├── constants.ts                   # PRISM_THEMES, EFFORT_ORDER, STORAGE_KEY 等常量
├── utils.ts                       # formatNumber, formatDuration, formatResetCountdown, summarizeToolTarget 等
├── hooks/
│   ├── useAntigravityPage.ts      # 页面级状态与动作编排 Hook
│   ├── useStudioUiState.ts        # 4 套主题、侧栏折叠、浮层 outside-click/Esc 管理
│   ├── useAntigravitySession.ts   # 会话列表、历史消息加载、新建/切换/压缩会话
│   ├── useAntigravityStream.ts    # SSE 流式对话、AbortControl、ProcessStep 解析与计时
│   └── useOfficialQuota.ts        # 官方模型配额、模型切换与 CLI 更新
└── components/
    ├── StudioHeader.tsx           # 顶栏：侧栏开关、品牌徽标、CLI 状态、配额胶囊、4 主题切换器
    ├── TelemetryPopover.tsx       # 遥测与用量统计浮层（配额桶、吞吐 KPI、速率曲线）
    ├── ConversationSidebar.tsx    # 左侧 Smoked Obsidian 会话列表与章节刻度
    ├── LinkedStrip.tsx            # 顶部关联会话/工作区提示条
    ├── MessageStream.tsx          # 对话消息流容器（空状态引导 + 消息列表）
    ├── AssistantTurnCard.tsx      # 助手回复卡片（ProcessTimeline + MarkdownRenderer + Telemetry Footer）
    ├── ProcessTimeline.tsx        # 思考过程与工具调用时间线
    ├── ContextVial.tsx            # 512K 上下文容量指示器与水位浮层
    ├── ComposerFooter.tsx         # 底部输入区（Textarea + 快捷键 + 发送/停止）
    ├── ModelEffortPopover.tsx     # 模型家族列表 + Cut-Crystal 推理强度滑块
    └── CompressResultModal.tsx    # 上下文压缩结果弹窗
```

#### 2. 软件配置页（`ConfigView.tsx`，1,373 行 → `web/src/pages/config/`）

- [x] 已删除 `web/src/views/ConfigView.tsx`，完成模块化迁移，入口 `index.tsx` 精简至 **93 行**：

```text
web/src/pages/config/
├── index.tsx                      # 页面容器与 SegmentedTabs 路由（93 行）
├── ConfigPage.module.css          # 配置页局部样式
├── types.ts                       # ConfigTab, MysqlProfileDraft, DetectedCliTool, ConfigApplyFn
└── components/
    ├── MysqlConfigTab.tsx         # MySQL 实例列表与基础设置
    ├── MysqlProfileModal.tsx      # 新增/编辑 MySQL 配置弹窗
    ├── GitToolsTab.tsx            # Git 配置与本地 CLI 工具检测
    ├── AppsPresetTab.tsx          # 软件预设列表
    ├── AppPresetModal.tsx         # 新增/编辑软件预设弹窗
    ├── AntigravityConfigTab.tsx   # Antigravity CLI 路径与默认参数配置
    ├── RuntimeConfigTab.tsx       # 终端、文件系统与审计运行时配置
    └── ConfigDocsCard.tsx         # 配置文件路径与说明卡片
```

---

### Phase 3：中大型页面拆分（已完成 ✅）

#### 1. 文件管理页（`FilesView.tsx`，1,058 行 → `web/src/pages/files/`）

- [x] 已删除 `web/src/views/FilesView.tsx`，完成模块化迁移，入口 `index.tsx` 精简至 **198 行**：

```text
web/src/pages/files/
├── index.tsx                      # 页面容器与编辑器/新建协调（198 行）
├── FilesPage.module.css           # 文件浏览器局部样式
├── types.ts                       # OutlineSymbol, GrepHit, NameHit, FileReadResult, SortField
├── hooks/
│   └── useFilePane.ts             # 目录导航、排序、选择、搜索、上传、批量删除与打包逻辑
└── components/
    ├── FileToolbar.tsx            # 面包屑导航、目录跳转、检索与批量操作工具栏
    ├── FileSearchBanner.tsx       # 全局代码行号命中与文件名匹配结果横幅
    ├── FilePane.tsx               # 左侧子目录速览 + 右侧文件表格双栏视图
    ├── FileEditorModal.tsx        # 代码/文本在线编辑器弹窗（含代码大纲）
    ├── DiskUsageModal.tsx         # 磁盘占用分析弹窗
    └── CreateEntryModal.tsx       # 新建文件/目录弹窗
```

#### 2. 系统总览页（`OverviewView.tsx`，801 行 → `web/src/pages/overview/`）

- [x] 已删除 `web/src/views/OverviewView.tsx`，完成模块化迁移，入口 `index.tsx` 精简至 **157 行**：

```text
web/src/pages/overview/
├── index.tsx                      # 总览页主容器（157 行）
├── OverviewPage.module.css        # 总览页局部样式
├── types.ts                       # ProjectUpdateInfo, UpdateApplyStep, OverviewPageProps
└── components/
    ├── QuickControlCard.tsx       # 全局一键启停控制中心与步骤状态
    ├── MetricsGrid.tsx            # KPI 指标卡片网格（CPU/内存/磁盘/权限目录）
    ├── CapabilityTogglesCard.tsx  # 核心能力实时开关与工作区快捷入口
    ├── RecentActivityCard.tsx     # 实时日志预览与近期审计动态
    └── ProjectUpdateCard.tsx      # 项目版本信息、更新检查弹窗与简介卡片
```

#### 3. 运维服务页（`OpsView.tsx`，727 行 → `web/src/pages/ops/`）

- [x] 已删除 `web/src/views/OpsView.tsx`，完成模块化迁移，入口 `index.tsx` 精简至 **41 行**：

```text
web/src/pages/ops/
├── index.tsx                      # 运维页容器与 Tab 切换（41 行）
├── OpsPage.module.css             # 运维页局部样式
├── types.ts                       # OpsTab, LaunchdAction, OpsPageProps
└── components/
    ├── ServicesTab.tsx            # launchd/系统服务与端口监听列表
    ├── GitOpsTab.tsx              # Git 仓库状态、分支与快捷操作
    ├── MysqlOpsTab.tsx            # MySQL 查询与备份导出面板
    ├── AppsOpsTab.tsx             # 预设应用快捷启动面板
    └── AddAppPresetModal.tsx      # 快速添加预设弹窗
```

---

### Phase 4：其余页面拆分（已完成 ✅）

#### 1. 日志审计页（`LogsView.tsx`，673 行 → `web/src/pages/logs/`）

- [x] 已删除 `web/src/views/LogsView.tsx`，入口 `index.tsx` 精简至 **59 行**：
  - `index.tsx`（59 行）+ `LogsPage.module.css` + `types.ts`
  - `components/LiveLogsTab.tsx`（实时 SSE 日志流、级别过滤、暂停/清屏）
  - `components/AuditRecordsTab.tsx`（审计记录表格、统计卡片、筛选与详情弹窗）
  - `components/LocalLogFilesTab.tsx`（本地日志文件扫描、尾部预览与清理）

#### 2. 接入设置页（`SettingsView.tsx`，664 行 → `web/src/pages/settings/`）

- [x] 已删除 `web/src/views/SettingsView.tsx`，入口 `index.tsx` 精简至 **50 行**：
  - `index.tsx`（50 行）+ `SettingsPage.module.css` + `types.ts`
  - `components/CloudTunnelTab.tsx`（Cloud Gemini 接入、多模式固定公网隧道与鉴权配置）
  - `components/PolicySecurityTab.tsx`（访问模式、目录白名单与安全策略配置）
  - `components/ToolsPlaygroundTab.tsx`（双协议自检与 MCP 工具参数调试面板）

#### 3. 流式终端页（`TerminalView.tsx`，487 行 → `web/src/pages/terminal/`）

- [x] 已删除 `web/src/views/TerminalView.tsx` 及空目录 `web/src/views/`，入口 `index.tsx` 精简至 **56 行**：
  - `index.tsx`（56 行）+ `TerminalPage.module.css` + `types.ts`
  - `hooks/useXtermInstance.ts`（`xterm.js`、`FitAddon` 与 `ResizeObserver` 生命周期管理）
  - `hooks/useTerminalTabs.ts`（多标签状态、SSE 流式执行与中止控制）
  - `components/TerminalTabBar.tsx`（多标签页切换与新建/关闭）
  - `components/TerminalToolbar.tsx`（命令输入、工作目录、超时与 Shell 配置）
  - `components/CommandHistoryDrawer.tsx`（常用指令与历史命令记录面板）

---

## Verification Plan

每个重构阶段完成后，均需执行以下自动化检查与手动回归验证，确保重构**零功能退化、零样式错乱**：

### Automated Tests

1. **TypeScript 严格类型检查**（覆盖服务端与前端）：
   ```bash
   npm run typecheck
   ```
2. **代码格式化检查**：
   ```bash
   npm run format:check
   ```
3. **Vite 生产构建验证**（验证 CSS Modules / 作用域 CSS 拆分引入、Tree-shaking 与产物生成）：
   ```bash
   npm run build:web
   ```

### Manual Verification

1. 启动完整开发服务：`npm run dev:ui`（或 `npm run dev:web` + 后端），访问 Web 控制台。
2. **主题与样式回归**：
   - 切换全局 `Auto / Light / Dark` 主题，确认弹窗、表格、滚动条样式正常。
   - 在「模型协同（Antigravity）」页面切换 `Obsidian / Charcoal / Crystal / Alabaster` 4 套光学主题，验证 `.prism-*` 样式、Markdown 渲染与 Mermaid 图表无丢失。
3. **8 大页面交互回归**：
   - **系统总览**：一键启停、KPI 展示、开关切换、更新检查。
   - **文件管理**：左右双栏独立导航、搜索、在线编辑保存、新建/删除、磁盘分析弹窗。
   - **流式终端**：多标签页切换、命令流式输出、中断信号、历史记录。
   - **模型协同**：会话新建/切换、流式回复与过程时间线、模型与推理强度滑块、上下文压缩。
   - **运维服务 / 日志审计 / 软件配置 / 接入设置**：各 Tab 切换、表单保存与弹窗交互。
   - **全局导航**：侧边栏折叠、移动端抽屉菜单、`Cmd+K` 命令面板。
