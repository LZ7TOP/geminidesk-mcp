<div align="center">

<img src="./web/public/favicon.svg" width="96" height="96" alt="GeminiDesk MCP Logo" />

# GeminiDesk MCP

**专为 Gemini（网页端 / 桌面端）与通用 AI Agent 打造的跨平台本地系统管理 MCP 服务端与可视化控制台**

<sub>Cross-platform local system management MCP server & visual web console for Gemini and AI agents — 63 tools, 3 transports, 8 workspaces, Antigravity Studio.</sub>

<br/>

[![Version](https://img.shields.io/badge/Release-v1.4.0-6366F1)](https://github.com/LZ7TOP/geminidesk-mcp/releases)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.0.0-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=000)](https://react.dev/)
[![MCP SDK](https://img.shields.io/badge/MCP_SDK-1.24-4F46E5?logo=modelcontextprotocol&logoColor=white)](https://modelcontextprotocol.io)
[![MCP Tools](https://img.shields.io/badge/MCP%20Tools-89-4F46E5)](#全部-89-个-mcp-工具一览)
[![Platforms](https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-0EA5E9)](#跨平台能力对比)
[![License](https://img.shields.io/badge/License-MIT-10B981)](./LICENSE)
[![GitHub](https://img.shields.io/badge/Repo-LZ7TOP%2Fgeminidesk--mcp-181717?logo=github&logoColor=white)](https://github.com/LZ7TOP/geminidesk-mcp)

[核心亮点](#核心亮点) · [控制台一览](#web-控制台-8-大工作区) · [为什么选择](#为什么选择-geminidesk-mcp) · [系统架构](#系统架构) · [快速开始](#完整使用步骤) · [客户端接入](#客户端接入指南) · [工具清单](#全部-89-个-mcp-工具一览) · [安全模型](#安全模型) · [配置](#配置cli-参数与环境变量) · [FAQ](#常见问题-faq)

</div>

---

## 核心亮点

- **专为 Gemini 与现代 AI Agent 设计**：原生兼容 **stdio**、**Streamable HTTP (`/mcp`)** 与 **Legacy SSE (`/sse` + `/messages`)** 三种 MCP 传输协议；内置**独立常驻保活公网隧道（重启不更换 MCP 地址）**，同时支持 **Cloudflare Tunnel（Quick / Zero Trust）**、**ngrok 静态域名** 与 **Tailscale Funnel**，一键启动与双协议自检。
- **89 个开箱即用的本地系统与 AI 联动工具**：涵盖 AI 代码大纲 / 精确行号编辑 / 压缩归档 / 图片与文件临时链接分享（25）、终端命令与环境探测（2）、系统服务 / 进程 / 端口控制（9）、Git 仓库操作与 Stash 管理（7）、MySQL 多档案查询与备份（6）、常用软件探测与自定义预设（4）、网络请求 / 端口探活 / DNS / 网卡诊断（4）、剪贴板 / 桌面窗口截屏与通知（4）、Docker 容器与镜像管理（4）、零依赖 Chrome/Edge CDP 浏览器控制与项目运行巡检/截图（9）、日志文件与安全审计（6），以及 **Antigravity 模型联动桥接（9）**——支持网页端 Gemini 直接指挥本机 Antigravity（`agy`）模型执行编码、重构、调试、切换官方模型、读取与压缩历史会话及更新 CLI。
- **全新 Antigravity 模型协同工作台（Obsidian Prism 风格）**：独立一屏无溢出协同界面，支持 4 套光学配色主题、官方品牌图标、流式 Markdown & Mermaid 流程图渲染、实时思考与工具执行时间线、多轮连续对话、CLI + IDE 双库历史读取与内联重命名、动态上下文水位与一键压缩、回复折叠，以及 MCP / 控制台调用记录持久化与详情弹窗。
- **macOS / Windows 10+ / Linux 全平台原生适配**：自动切换各平台底层实现（`launchctl` / `Get-Service` / `systemctl`、`lsof` / `netstat`、`zip` / PowerShell `Compress-Archive`、`brew` / `winget`），一套代码三端无缝运行。
- **现代化 8 大工作区模块化 Web 控制台**：基于 **React 19 + Vite 8 + Tailwind CSS 4 + xterm.js 6** 构建，全面按页面拆分模块化架构（`pages/` + `layouts/` + `components/ui/`），内置项目检查更新与一键更新、交互式面包屑、`Cmd+K` 全局命令面板与三态深浅主题。
- **默认安全、隐私防泄漏**：`full` / `restricted` 双权限模式、路径黑白名单 + realpath 校验、危险命令正则拦截、Bearer / X-API-Key 鉴权与分类审计日志；仓库内不含任何硬编码个人路径、账号密码或密钥，用户配置仅保存在本机 `mcp-config.json`（已 `.gitignore`），修改后约 1 秒跨进程热重载。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/overview-dark.webp" />
  <img src="./docs/screenshots/overview.webp" alt="GeminiDesk MCP Web 控制台 · 系统总览" />
</picture>

<p align="center"><sub>系统总览：主机指标 · 一键总控中心 · 权限与能力目录 · 模块热开关 · 实时日志与近期审计（截图随 GitHub 主题自动切换深浅色）</sub></p>

---

## Web 控制台 8 大工作区

|                                                      系统总览                                                       |                                                                           文件管理                                                                            |
| :-----------------------------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------------------------------------------------------------------------: |
|                            <img src="./docs/screenshots/overview.webp" alt="系统总览" />                            |                                                  <img src="./docs/screenshots/files.webp" alt="文件管理" />                                                   |
| 主机 CPU / 内存 / 磁盘指标 · 守护与公网隧道状态 · 一键启动 / 关闭步骤回显 · 模块热开关 · 项目概览与可点击的近期审计 | 跨平台目录树与面包屑 · 文件名 / 代码全文行号检索 · 在线代码编辑器与符号大纲 · 文件上传（单文件 18 MB）与下载 · 多选流式 Zip 打包 · 压缩 / 解压 · 磁盘占用分析 |

|                                                                 流式终端                                                                  |                                                                      运维服务                                                                       |
| :---------------------------------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------------------------------------: |
|                                       <img src="./docs/screenshots/terminal.webp" alt="流式终端" />                                       |                                          <img src="./docs/screenshots/ops-services.webp" alt="运维服务" />                                          |
| 基于 `xterm.js` + SSE 的多标签实时终端 · ANSI 彩色渲染 · 按平台自适应快捷命令 · 自定义工作目录 / 超时 / Shell · 运行中随时中止 · 执行历史 | 系统守护服务与监听端口面板（支持状态筛选 / 一键启停）· Git 仓库状态 / Diff / 提交 / 同步 · MySQL 多档案 SQL 查询与结果导出 · 自定义软件预设一键执行 |

|                                                                      日志审计                                                                      |                                                              软件配置                                                              |
| :------------------------------------------------------------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------------------------------------: |
|                                          <img src="./docs/screenshots/logs-audit.webp" alt="日志审计" />                                           |                                 <img src="./docs/screenshots/config-mysql.webp" alt="软件配置" />                                  |
| 实时运行日志 SSE 流（级别筛选 / 暂停 / 清空）· 操作审计统计表格与**完整不截断审计详情弹窗**（翻页与一键复制 JSON）· 本地 `.log` 文件扫描预览与清理 | 可视化管理 MySQL 多连接档案（密码脱敏）· Git 路径与本机工具探测 · 软件快捷预设增删改 · 终端 / 文件 / 审计运行参数 · 配置热更新说明 |

|                                                      接入设置                                                      |                                        协议自检与工具调试                                        |
| :----------------------------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------: |
|                        <img src="./docs/screenshots/settings-cloud.webp" alt="接入设置" />                         |              <img src="./docs/screenshots/settings-tools.webp" alt="工具调试台" />               |
| 守护服务与 Cloudflare 隧道管理 · 双协议连通性自检 · `stdio` / HTTP 客户端配置一键导出 · 权限模式与黑白名单策略编辑 | 89 个工具在线调试台：分类筛选 · 实时搜索 · 参数 Schema 与示例 JSON 一键填充 · 截图内联预览与复制 |

全局体验细节：`Cmd+K` / `Ctrl+K` 全局命令面板、浅色 / 深色 / 跟随系统三态外观、可点击头部面包屑、全站自定义细滚动条、统一风格的可搜索下拉选择器，以及针对手机与平板的自适应抽屉导航。

<details>
<summary><b>展开查看更多界面细节（代码编辑器 · Git 面板 · 实时日志 · 运行参数 · 深色模式 · 移动端）</b></summary>

<br/>

|                        源码编辑器 + 符号大纲                        |                           Git 快捷管理                           |
| :-----------------------------------------------------------------: | :--------------------------------------------------------------: |
| <img src="./docs/screenshots/files-editor.webp" alt="源码编辑器" /> | <img src="./docs/screenshots/ops-git.webp" alt="Git 快捷管理" /> |
|  在线编辑 · 一键提取类 / 函数 / 接口 / 标题骨架并标注精确行号区间   | 状态 / Diff / 提交历史 / Pull / 暂存提交 / Push，输出结构化 JSON |

|                            实时运行日志                            |                         终端 / 文件 / 审计运行参数                          |
| :----------------------------------------------------------------: | :-------------------------------------------------------------------------: |
| <img src="./docs/screenshots/logs-live.webp" alt="实时运行日志" /> |   <img src="./docs/screenshots/config-runtime.webp" alt="运行参数配置" />   |
|           SSE 实时推送 · 级别筛选 · 自动滚动 / 暂停接收            | 默认工作目录 · 命令超时 · 文件系统细粒度读写删权限与大小上限 · 审计保留策略 |

**深色模式（三态外观：浅色 / 深色 / 跟随系统）**

|                                 流式终端                                  |                                  实时运行日志                                  |                                    工具调试台                                     |
| :-----------------------------------------------------------------------: | :----------------------------------------------------------------------------: | :-------------------------------------------------------------------------------: |
| <img src="./docs/screenshots/terminal-dark.webp" alt="流式终端 · 深色" /> | <img src="./docs/screenshots/logs-live-dark.webp" alt="实时运行日志 · 深色" /> | <img src="./docs/screenshots/settings-tools-dark.webp" alt="工具调试台 · 深色" /> |

**移动端自适应（抽屉导航 + 触控友好布局）**

<p align="center">
  <img src="./docs/screenshots/mobile-overview.webp" width="300" alt="移动端 · 系统总览" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="./docs/screenshots/mobile-nav.webp" width="300" alt="移动端 · 抽屉导航" />
</p>

### Antigravity 模型联动桥接（9 个）

| 工具                                | 说明                                                                                                                                   |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `antigravity_status`                | 检测本机 `agy` CLI 路径、版本、官方可用模型、实时额度与重置倒计时、Token 用量及输出速度统计                                            |
| `antigravity_switch_model`          | 快速切换 Antigravity 协同使用的官方目标模型，并同步保存到配置文件                                                                      |
| `antigravity_list_conversations`    | 合并读取本机 CLI 与桌面 IDE 历史对话列表，展示工作区、步数、估算 Token 与上下文占用率                                                  |
| `antigravity_compress_conversation` | 一键压缩指定长对话，生成高密度上下文交接摘要，并计算压缩前后 Token 释放比例                                                            |
| `antigravity_run_task`              | 指挥本机 Antigravity 模型执行编码/修改/调试任务（支持 `--print`、`--add-dir`、`--continue`、`--conversation`、自动权限及后台异步模式） |
| `antigravity_get_task`              | 查询指定 Antigravity 任务的实时状态、官方 Token 用量、输出速度、思考/工具步骤与完整输出                                                |
| `antigravity_list_tasks`            | 查看近期通过 MCP 或 Web 控制台派发给 Antigravity 的持久化任务列表、来源标识（`mcp` / `web`）与执行摘要                                 |
| `antigravity_cancel_task`           | 中止正在运行中的 Antigravity 任务进程                                                                                                  |
| `antigravity_update`                | 检查并一键更新本机 Antigravity CLI（`agy update`），返回更新前后版本号与输出日志                                                       |

</details>

> 截图由仓库自带的零依赖脚本 `scripts/capture-screenshots.mjs` 自动采集：本机用户名 / 主机名 / 目录结构自动替换为中性占位符，主机指标、服务端口、审计、日志、终端输出等环境数据全部注入演示数据，截图中不包含任何真实机器信息，详见 [开发与提交规范](#开发与提交规范)。

---

## 为什么选择 GeminiDesk MCP

| 对比维度               | GeminiDesk MCP                                                                                     | 官方 filesystem MCP     | 手写 SSH / 脚本方案   | 远程云端沙箱    |
| ---------------------- | -------------------------------------------------------------------------------------------------- | ----------------------- | --------------------- | --------------- |
| 网页端 Gemini 直连本机 | ✅ 内置 HTTPS 隧道 + 鉴权，一键启动 / 关闭                                                         | ❌ 仅 stdio / 本地 HTTP | ❌ 需自行搭建内网穿透 | ⚠️ 需上传代码   |
| 工具覆盖面             | ✅ 89 个：文件与外链 / 终端 / 服务 / Git / MySQL / 网络 / 桌面截屏 / Docker / 浏览器 / Antigravity | ⚠️ 以文件读写为主       | ⚠️ 按需拼装、难以复用 | ⚠️ 仅沙箱内     |
| 可视化控制台           | ✅ 7 大工作区 + 工具调试台 + 移动端适配                                                            | ❌ 无                   | ❌ 无                 | ⚠️ 平台自带     |
| 权限与审计             | ✅ full / restricted 双模式 · 黑白名单 · 危险命令拦截 · 分类审计                                   | ⚠️ 基础目录限制         | ❌ 需自行实现         | ⚠️ 平台托管     |
| AI 代码导航            | ✅ 符号大纲 + 精确行号读写 / 批量编辑 / 多处替换                                                   | ⚠️ 基础读写             | ❌ 无                 | ⚠️ 无           |
| 数据驻留               | ✅ 全部在本机执行，配置与日志仅存本地                                                              | ✅ 本机                 | ✅ 本机               | ❌ 代码需上传   |
| 跨平台                 | ✅ macOS / Windows / Linux 自动适配                                                                | ✅ 三端                 | ⚠️ 取决于脚本         | ❌ 通常仅 Linux |

---

## 系统架构

```mermaid
flowchart LR
  subgraph Clients["AI 客户端与浏览器"]
    GWeb["网页端 Gemini / 云端 MCP"]
    GDesk["Gemini Desktop / Claude / Cursor"]
    Browser["本地浏览器 Web 控制台"]
  end

  subgraph Edge["接入与传输层"]
    Tunnel["Cloudflare Tunnel (HTTPS / HTTP2)"]
    HTTP["Streamable HTTP (/mcp) & Legacy SSE (/sse)"]
    Stdio["Stdio Transport"]
    RestAPI["Web Console REST & SSE API (/api/*)"]
  end

  subgraph Core["GeminiDesk MCP 核心服务 (Node.js + TypeScript)"]
    Security["安全策略与鉴权 (Bearer / realpath / 黑白名单)"]
    Registry["统一 ToolRegistry (89 个 MCP 工具)"]
    Audit["分类审计与实时运行日志 (JSONL + SSE)"]
    Config["ConfigStore 热更新与跨进程同步"]
  end

  subgraph System["本机系统层 (macOS / Windows / Linux)"]
    FS["文件系统 & ripgrep 代码检索"]
    Term["流式 Shell 终端 (zsh / bash / cmd / pwsh)"]
    Svc["系统服务 / 进程 / 端口 / Docker"]
    Dev["Git / MySQL / 常用软件预设"]
  end

  GWeb --> Tunnel --> HTTP
  GDesk --> Stdio
  Browser --> RestAPI
  HTTP --> Security
  Stdio --> Security
  RestAPI --> Security
  Security --> Registry
  Registry --> Audit
  Config -.-> Security
  Registry --> FS
  Registry --> Term
  Registry --> Svc
  Registry --> Dev
```

技术栈：**Node.js ≥ 20 + TypeScript**（仅依赖 `@modelcontextprotocol/sdk` 与 `zod`，零运行时重型依赖）· **React 19 + Vite 8 + Tailwind CSS 4 + xterm.js 6 + lucide-react**（控制台）。

---

## 完整使用步骤

### 第 1 步：准备环境与构建项目

确保本机已安装 **Node.js `>= 20.0.0`**（推荐 LTS 或更高版本）。

```bash
git clone https://github.com/LZ7TOP/geminidesk-mcp.git
cd geminidesk-mcp
npm install
npm run build
```

> 可选推荐安装：`ripgrep`（加速全文代码检索）、`git`、`mysql` / `mysqldump`、`cloudflared`（云端 HTTPS 公网隧道，控制台可一键安装）。

### 第 2 步：启动服务端与 Web 控制台

```bash
# 推荐：同时启动 Streamable HTTP + Legacy SSE + Web 控制台
npm run start:ui

# 指定端口 / 局域网访问
node dist/index.js --transport http --mode full --port 3000 --host 0.0.0.0
```

启动成功后即可使用：

| 入口                | 地址                                                | 说明                                     |
| ------------------- | --------------------------------------------------- | ---------------------------------------- |
| **Web 控制台**      | `http://127.0.0.1:3000/`                            | 7 大工作区可视化控制台                   |
| **Streamable HTTP** | `http://127.0.0.1:3000/mcp`                         | 现代 MCP 客户端推荐，支持有状态 / 无状态 |
| **Legacy SSE**      | `http://127.0.0.1:3000/sse`（消息端点 `/messages`） | 兼容旧版客户端                           |
| **健康检查**        | `GET http://127.0.0.1:3000/health`                  | 返回版本、传输端点、会话数与公网地址     |

### 第 3 步：在控制台完成个性化配置（零手写 JSON）

打开 `http://127.0.0.1:3000/` 后，点击左侧栏 **「软件配置」**：

1. **MySQL 数据库**：点击「新增连接档案」，填写本地或远程数据库的 Host、Port、用户名、密码与默认库，支持多套环境切换与密码脱敏保护。
2. **Git 与本机工具**：设置默认仓库目录，点击「立即探测本机工具」自动确认 Git / Node / Python / Docker / ripgrep / cloudflared 状态。
3. **软件快捷预设**：按需增删 Redis、Docker、Nginx、构建脚本等一键命令预设，控制台与 AI 均可直接调用。
4. **终端 / 文件 / 审计**：调整默认工作目录、命令超时、文件系统读写 / 删除权限开关与审计日志保留天数。

> 所有保存的配置会自动写入本机 `mcp-config.json`（已被 `.gitignore` 忽略），并在约 1 秒内热重载同步至所有运行中的进程。

### 第 4 步：接入你的 AI 客户端

根据使用场景选择下方的 [网页端 Gemini](#1-网页端-gemini--云端-mcp-客户端一键公网-https-隧道) 或 [桌面端客户端](#2-gemini-desktop--本地命令型客户端stdio) 接入方式即可开始协作。

### 第 5 步：配置后台常驻（可选）

- **macOS**：内置 `launchd` 开机自启守护管理（也可在 Web 控制台「接入设置」中一键操作）：

  ```bash
  npm run daemon:install    # 安装并立即启动后台守护
  npm run daemon:status     # 查看运行状态与 PID
  npm run daemon:rebuild    # 重新构建代码并重启守护
  npm run daemon:logs       # 查看 stdout / stderr 日志
  npm run daemon:uninstall  # 停止并卸载守护
  ```

- **Windows / Linux**：可使用 `pm2 start dist/index.js --name geminidesk-mcp -- --transport http --mode full` 或系统任务计划程序 / `systemd` 托管。

---

## 客户端接入指南

### 1. 网页端 Gemini / 云端 MCP 客户端（一键公网 HTTPS 隧道）

1. 在 Web 控制台右上角点击 **「一键启动」**。
2. 系统将自动串联执行 4 个步骤并实时回显结果：
   - 自动生成并保存高强度安全鉴权 Token（若尚未设置）；
   - 校验本地 HTTP / 守护服务在线状态；
   - 启动 Cloudflare Tunnel（HTTP/2 over IPv4 TCP，兼容代理与 VPN 环境，未安装 `cloudflared` 时可自动安装）；
   - 运行 Streamable HTTP (`/mcp`) 与 Legacy SSE (`/sse`) 双协议连通性自检。
3. 复制生成的公网 `https://<domain>/mcp` 地址与鉴权信息（支持 `Authorization: Bearer <token>`、`X-API-Key` 或 `?token=` 查询参数），填入网页端 Gemini 的自定义 MCP 连接配置即可。
4. 使用完毕后点击右上角 **「一键关闭」**，即时停用公网隧道、中止运行中的终端并断开外部会话。

### 2. Gemini Desktop / 本地命令型客户端（`stdio`）

在客户端的「本地 MCP -> 命令」中填入单行启动命令（使用 `nvm` / `fnm` 时请填写 `which node` 或 `where node` 的绝对路径）：

```text
/path/to/node /path/to/geminidesk-mcp/dist/index.js --transport stdio --mode full
```

> 提示：在 Web 控制台 **「接入设置」** 中可直接一键复制当前机器真实绝对路径的配置。

### 3. Claude Desktop / Cursor / Antigravity（JSON 配置）

**完全模式（`full`，适合本机个人开发）：**

```json
{
  "mcpServers": {
    "geminidesk-mcp": {
      "command": "/path/to/node",
      "args": ["/path/to/geminidesk-mcp/dist/index.js", "--transport", "stdio", "--mode", "full"]
    }
  }
}
```

**受限白名单模式（`restricted`，仅允许访问指定目录并开启危险命令拦截）：**

```json
{
  "mcpServers": {
    "geminidesk-mcp": {
      "command": "/path/to/node",
      "args": [
        "/path/to/geminidesk-mcp/dist/index.js",
        "--transport",
        "stdio",
        "--mode",
        "restricted",
        "--allow-root",
        "/path/to/workspace"
      ]
    }
  }
}
```

### 4. 本地 / 局域网 Streamable HTTP 连接

```bash
MCP_HTTP_AUTH_TOKEN=your-secret-token node dist/index.js --transport http --port 3000
```

```json
{
  "mcpServers": {
    "geminidesk-mcp": {
      "url": "http://127.0.0.1:3000/mcp",
      "headers": {
        "Authorization": "Bearer your-secret-token"
      }
    }
  }
}
```

---

## 全部 89 个 MCP 工具一览

<details>
<summary>点击展开完整工具清单（按 12 个分类、13 个工具模块组织，共 89 个本地系统与 AI 联动工具）</summary>

### 文件系统与 AI 代码导航（25 个）

| 工具                  | 说明                                                                          |
| --------------------- | ----------------------------------------------------------------------------- |
| `fs_tree`             | 生成项目目录树（默认自动跳过 `node_modules` / `.git` / `dist` 等构建目录）    |
| `fs_outline`          | 提取代码类、函数、接口、类型、Markdown 标题及精确 `[startLine, endLine]` 行号 |
| `fs_read_lines`       | 按精确 1-based 行号区间读取代码片段（附带总行数与行号）                       |
| `fs_batch_read`       | 单次并发读取最多 30 个文件或指定行区间                                        |
| `fs_read_file`        | 读取文件内容（支持起止行、`withLineNumbers` 与 `base64` 编码）                |
| `fs_read_tail`        | 读取文件末尾 N 行（适合查看大日志文件）                                       |
| `fs_patch_lines`      | 按精确 1-based 起止行号替换或删除代码行                                       |
| `fs_multi_edit`       | 单次原子调用对同一文件应用多处字符串替换（最多 50 处）                        |
| `fs_write_file`       | 创建新文件，或覆盖 / 追加写入已有文件                                         |
| `fs_edit_file`        | 对已有文本文件执行精确字符串替换（支持单次或全部替换）                        |
| `fs_list_directory`   | 列出目录内容、文件大小、修改时间与八进制 / 符号权限                           |
| `fs_get_info`         | 获取文件 / 目录元数据、权限、`uid` / `gid` 与当前进程 R/W/X 可访问状态        |
| `fs_create_directory` | 递归创建文件夹，可选指定权限模式                                              |
| `fs_copy`             | 复制文件或递归复制整个目录                                                    |
| `fs_move_or_rename`   | 移动或重命名文件及文件夹                                                      |
| `fs_delete`           | 删除文件或递归删除文件夹（内置根目录防误删保护）                              |
| `fs_chmod`            | 修改八进制系统权限（如 `755` / `644`，支持递归）                              |
| `fs_chown`            | 修改文件所有者 `uid` 与所属组 `gid`（支持递归）                               |
| `fs_search`           | 高速并发按名称关键字、通配符或扩展名搜索文件与目录                            |
| `fs_search_content`   | 高速代码与文本内容搜索（优先 `ripgrep`，返回行号、列号与上下文行）            |
| `fs_disk_usage`       | 查看所在分区磁盘容量与目标目录占用统计                                        |
| `fs_archive`          | 创建或解压 `.zip` / `.tar.gz` / `.tar` 压缩包（支持多路径打包与排除目录）     |
| `fs_hash_file`        | 计算文件哈希校验值（支持 `sha256` / `sha512` / `sha1` / `md5`，可选对比校验） |
| `fs_read_image`       | 读取本机图片文件并返回 MCP 图像块与临时 HTTP/HTTPS 查看/下载链接              |
| `fs_share_file`       | 为任意已授权本地文件生成带签名 Token 的临时 HTTP/HTTPS 预览与下载链接         |

### 终端与系统环境（2 个）

| 工具                | 说明                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `terminal_exec`     | 执行 Shell 命令（支持 `cwd`、自定义 `shell`、超时控制与附加环境变量）                                              |
| `terminal_env_info` | 获取操作系统、CPU / 内存（macOS / Linux 按可回收内存计算真实可用量）、当前用户、默认 Shell、工作目录与当前策略摘要 |

### 服务与进程控制（9 个）

| 工具                       | 说明                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------- |
| `services_list_system`     | 查看本机系统守护服务（macOS `launchctl` / Windows `Get-Service` / Linux `systemctl`） |
| `services_inspect_launchd` | 查看指定 macOS `launchd` 服务的详细配置与运行状态                                     |
| `services_list_processes`  | 查看运行中的全部进程，支持关键字过滤及按 CPU / 内存 / PID 排序                        |
| `services_list_ports`      | 查看当前开放监听的网络端口与占用进程（`lsof` / `netstat -ano`）                       |
| `services_list_dev`        | 查看本机 Homebrew Services 与 Docker 容器运行状态                                     |
| `services_overview`        | 一键聚合系统守护服务、监听端口、高占用进程与开发服务概览                              |
| `services_signal_process`  | 向指定 PID 发送信号或中止进程（禁止 `PID <= 1`）                                      |
| `services_control_dev`     | 启动、停止或重启 Homebrew Services 或 Docker 容器（需开启 `services.manage`）         |
| `services_control_launchd` | 控制 macOS `launchd` 服务（`kickstart` / `enable` / `disable`）                       |

### 日志管理与策略审计（6 个）

| 工具                        | 说明                                                                        |
| --------------------------- | --------------------------------------------------------------------------- |
| `logs_list_files`           | 扫描指定目录或系统默认日志目录中的 `.log` / `.out` / `.err` / `.jsonl` 文件 |
| `logs_cleanup`              | 批量删除、截断清空（`truncateOnly`）或按过期天数清理日志文件                |
| `system_get_audit_logs`     | 查看操作审计分类统计与完整记录（支持来源、分类、状态与关键字过滤）          |
| `system_cleanup_audit_logs` | 按保留天数、分类、状态或保留最新 N 条清理审计日志                           |
| `system_get_policy`         | 查看当前权限模式、允许 / 禁止路径列表及各模块开关                           |
| `system_update_policy`      | 动态热更新运行时权限与安全策略，可选持久化保存到 `mcp-config.json`          |

### Git 快捷操作（7 个）

| 工具         | 说明                                                          |
| ------------ | ------------------------------------------------------------- |
| `git_status` | 查看当前分支、远端同步状态与暂存 / 未暂存 / 未跟踪文件列表    |
| `git_log`    | 查看近期提交历史（哈希、作者、时间、提交信息）                |
| `git_diff`   | 查看工作区或暂存区（`--cached`）代码变更                      |
| `git_branch` | 列出、创建、切换或删除 Git 分支                               |
| `git_commit` | 暂存指定文件或全部改动并提交 Commit                           |
| `git_sync`   | 执行远端同步操作（`pull` / `push` / `fetch`）                 |
| `git_stash`  | 管理 Git 储藏区（`list` / `push` / `pop` / `apply` / `drop`） |

### MySQL 快捷操作（6 个）

| 工具                   | 说明                                                              |
| ---------------------- | ----------------------------------------------------------------- |
| `mysql_list_profiles`  | 列出已配置的 MySQL 连接档案（自动脱敏密码）                       |
| `mysql_list_databases` | 查询 MySQL 实例中的全部数据库名称                                 |
| `mysql_list_tables`    | 查询指定数据库的表名、存储引擎、行数估算与占用空间                |
| `mysql_describe_table` | 查看数据表字段结构（`DESCRIBE`）与建表语句（`SHOW CREATE TABLE`） |
| `mysql_query`          | 执行 SQL 查询或变更语句并返回结构化 JSON 结果与执行耗时           |
| `mysql_backup`         | 使用 `mysqldump` 导出指定数据库为本地 `.sql` 备份文件             |

### 常用软件探测与快捷预设（4 个）

| 工具                    | 说明                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `apps_detect_installed` | 探测本机已安装的常用开发工具（Git / MySQL / Redis / Docker / Node / Python / ripgrep / cloudflared 等）与桌面应用 |
| `apps_list_presets`     | 查看全部或指定分类的软件快捷操作预设                                                                              |
| `apps_run_preset`       | 按预设 ID 或名称一键运行快捷操作命令                                                                              |
| `apps_save_preset`      | 新增、修改或删除自定义软件快捷操作预设，可选同步保存至 `mcp-config.json`                                          |

### 网络诊断与 HTTP 工具（4 个）

| 工具               | 说明                                                              |
| ------------------ | ----------------------------------------------------------------- |
| `net_http_request` | 发起本机 / 局域网 / 公网 HTTP(S) 请求并返回状态码、响应头与响应体 |
| `net_check_port`   | 测试本机或远程主机指定 TCP 端口连通性与握手延迟（毫秒）           |
| `net_dns_lookup`   | 解析域名 IPv4 / IPv6 地址与反向 PTR 记录                          |
| `net_interfaces`   | 查看本机网卡、IPv4 / IPv6 地址、MAC 与网络接口状态                |

### 桌面剪贴板、截屏与通知（4 个）

| 工具                 | 说明                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------ |
| `clipboard_read`     | 读取本机系统剪贴板文本内容（macOS `pbpaste` / Windows / Linux）                      |
| `clipboard_write`    | 向本机系统剪贴板写入文本内容（macOS `pbcopy` / Windows / Linux）                     |
| `desktop_notify`     | 发送系统桌面原生通知弹窗（macOS / Windows Toast / Linux `notify-send`）              |
| `desktop_screenshot` | 直接截取本机全屏或指定已打开应用/浏览器窗口，保存并生成 HTTP/HTTPS 链接与 MCP 图像块 |

### Docker 容器与镜像（4 个）

| 工具                     | 说明                                               |
| ------------------------ | -------------------------------------------------- |
| `docker_list_containers` | 列出 Docker 容器状态、镜像、端口映射与运行时长     |
| `docker_container_logs`  | 读取指定 Docker 容器日志（支持 `--tail` 与时间戳） |
| `docker_container_exec`  | 在运行中的 Docker 容器内执行指定命令               |
| `docker_list_images`     | 列出本机 Docker 镜像仓库、Tag、ID 与体积占用       |

### 浏览器控制与项目运行巡检（9 个）

| 工具                       | 说明                                                                                               |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| `browser_status`           | 探测本机 Chrome / Edge / Chromium，查看当前浏览器会话、标签页与错误统计                            |
| `browser_open`             | 启动无头/有头浏览器或连接已有 CDP 调试端口，并打开指定项目网址                                     |
| `browser_inspect`          | 一键巡检项目运行健康：页面内容、Vite/Webpack/Next 错误浮层、Console 报错、JS 异常与失败网络请求    |
| `browser_screenshot`       | 截取视口 / 完整长页（`fullPage`）/ CSS 选择器区域截图（支持 PNG/JPEG/WebP 与本地保存、返回图像块） |
| `browser_interact`         | 控制页面执行点击、表单输入（兼容 React/Vue 受控组件）、按键、下拉选择、悬停、滚动与等待元素        |
| `browser_evaluate`         | 在活动页面上下文执行 JavaScript 表达式并返回序列化结果                                             |
| `browser_console_logs`     | 读取或清空浏览器捕获的 Console 日志与未捕获 JS 异常堆栈                                            |
| `browser_network_requests` | 读取或清空浏览器发出的网络请求列表与失败/4xx/5xx 诊断详情                                          |
| `browser_close`            | 关闭指定标签页或彻底退出托管浏览器进程并清理临时目录                                               |

</details>

---

## 跨平台能力对比

| 能力模块           | macOS                           | Windows 10 / 11                                          | Linux                      |
| ------------------ | ------------------------------- | -------------------------------------------------------- | -------------------------- |
| 文件与代码行号编辑 | 完整支持（支持 `rg` 加速）      | 完整支持（兼容盘符与 `\` 路径）                          | 完整支持（支持 `rg` 加速） |
| 终端执行与流式中止 | `zsh` / `bash` + 信号中止       | `cmd.exe` / `powershell` / `pwsh` + `taskkill /T /F`     | `bash` / `zsh` + 信号中止  |
| 系统守护服务查询   | `launchctl list` / `print`      | PowerShell `Get-Service`                                 | `systemctl list-units`     |
| 进程与监听端口     | `ps` + `lsof`                   | `Win32_Process` + `netstat -ano` + `tasklist`            | `ps` + `lsof`              |
| 文件打包与解压     | `zip` / `unzip` / `tar`         | PowerShell `Compress-Archive` / `Expand-Archive` / `tar` | `zip` / `unzip` / `tar`    |
| 公网隧道一键安装   | `brew install cloudflared`      | `winget install Cloudflare.cloudflared`                  | 手动安装 `cloudflared`     |
| 开机后台自启守护   | 内置 `launchd` CLI 与控制台管理 | 内置 `PM2` 守护服务管理 CLI 与控制台操作                 | 内置 `PM2` / `systemd`     |

---

## 配置：CLI 参数与环境变量

配置加载遵循四层优先级：**CLI 参数 > 环境变量 > 配置文件 (`mcp-config.json`) > 默认值**。

配置文件查找顺序：`--config` → `MCP_CONFIG_PATH` → `./mcp-config.json` → `~/.local-system-mcp/mcp-config.json`。完整中性配置模板见 [mcp-config.example.json](./mcp-config.example.json)。

### 常用 CLI 参数

| 参数                                                 | 说明                                                            |
| ---------------------------------------------------- | --------------------------------------------------------------- |
| `--transport, -t <stdio\|http>`                      | 传输协议（默认 `stdio`，`start:http` / `start:ui` 使用 `http`） |
| `--mode, -m <full\|restricted>`                      | 权限模式（默认 `full`）                                         |
| `--allow-root <dir>`                                 | 添加允许访问的根目录白名单（可多次传入）                        |
| `--port, -p <port>` / `--host <host>`                | HTTP 监听端口（默认 `3000`）与地址（默认 `127.0.0.1`）          |
| `--config, -c <path>`                                | 显式指定配置文件路径                                            |
| `--manage-services` / `--no-manage-services`         | 显式开启或关闭系统服务 / 进程控制权限                           |
| `daemon <install\|uninstall\|status\|restart\|logs>` | 管理本机后台守护服务（macOS `launchd` / Windows & Linux `pm2`） |

### 常用环境变量

| 分类         | 环境变量                                                                                                                                                                                                                                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 基础与安全   | `MCP_TRANSPORT`、`MCP_ACCESS_MODE`、`MCP_CONFIG_PATH`、`MCP_ALLOWED_ROOTS`、`MCP_BLOCKED_PATHS`、`MCP_ALLOW_CONFIG_UPDATE`、`MCP_PROTECT_SENSITIVE_FILES`、`MCP_ALLOW_MCP_POLICY_UPDATE`、`MCP_ALLOW_MCP_AUDIT_CLEANUP`、`MCP_READ_ONLY_REMOTE`                                                                              |
| HTTP 与鉴权  | `MCP_HTTP_HOST`、`MCP_HTTP_PORT`、`MCP_HTTP_PATH`、`MCP_HTTP_AUTH_TOKEN`、`MCP_HTTP_ALLOW_QUERY_TOKEN`、`MCP_HTTP_STATELESS`、`MCP_HTTP_ALLOWED_IPS`                                                                                                                                                                         |
| 隧道与控制台 | `MCP_UI_ENABLED`、`MCP_UI_LOCAL_ONLY`、`MCP_UI_TITLE`、`MCP_UI_REQUIRE_CONFIRM`、`MCP_PUBLIC_URL`、`MCP_CLOUDFLARE_TOKEN`、`MCP_AUTO_TUNNEL`                                                                                                                                                                                 |
| 模块开关     | `MCP_FS_READ/WRITE/DELETE/CHMOD/CHOWN/MAX_READ_BYTES/MAX_WRITE_BYTES`、`MCP_TERMINAL_ENABLED/TIMEOUT_MS/MAX_OUTPUT_BYTES`、`MCP_SERVICES_ENABLED/MANAGE`、`MCP_GIT_ENABLED`、`MCP_MYSQL_ENABLED`、`MCP_APPS_ENABLED`、`MCP_NETWORK_ENABLED`、`MCP_CLIPBOARD_ENABLED`、`MCP_BROWSER_ENABLED/EXECUTABLE_PATH/HEADLESS/CDP_URL` |
| MySQL 与审计 | `MYSQL_HOST`、`MYSQL_PORT`、`MYSQL_USER`、`MYSQL_PASSWORD`、`MYSQL_DATABASE`、`MCP_AUDIT_ENABLED`、`MCP_AUDIT_RECORD_READS`、`MCP_AUDIT_MAX_ENTRIES`、`MCP_AUDIT_PERSIST`、`MCP_AUDIT_LOG_FILE`、`MCP_AUDIT_RETENTION_DAYS`                                                                                                  |

---

## 安全模型（7 层纵深防御）

| 层级             | 机制                                            | 说明                                                                                                                                                                               |
| ---------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **本机管理隔离** | `ui.localOnly`（默认 `true`）                   | 即使开启了 Cloudflare 公网隧道，Web 控制台（`/`）与所有管理接口（`/api/*`）默认仅允许本机 `127.0.0.1` 访问，公网来源直接返回 `403`；未鉴权远端 `/health` 仅返回 `{ status: "ok" }` |
| **强制远端鉴权** | 强 Token + `429` 防暴力破解 + IP 白名单         | 非本机直连请求即使未配置 Token 也会被直接拒绝（`403`）；同一 IP 连续 8 次认证失败自动锁定 15 分钟（`429`）；可选 `http.allowedIps` 限制来源 IP                                     |
| **防提权锁**     | 远端策略/审计锁 + 只读模式                      | 默认禁止远端 MCP 调用 `system_update_policy` 篡改权限或 `system_cleanup_audit_logs` 擦除日志；支持开启 `security.readOnlyRemote` 将远端切换为全只读模式                            |
| **高危凭据盾**   | `security.protectSensitiveFiles`（默认 `true`） | 即使处于 `full` 全盘模式，仍强制拒绝读取 `mcp-config.json`（含 Token 与数据库密码）、`~/.ssh`、`~/.aws`、`~/.gnupg`、Chrome/Edge 密码库与系统凭据目录                              |
| **路径与命令墙** | `restricted` 白名单 + `realpath` + 危险命令拦截 | `--mode restricted` 仅限 `allowedRoots` 内读写，拒绝符号链接逃逸，默认拦截高危破坏性命令                                                                                           |
| **外链收敛**     | 限时限次 `/artifacts/` + 紧急熔断               | 截图/分享外链默认 10 分钟过期且最多访问 10 次；控制台支持一键「紧急熔断」断开全部在线 MCP 会话、作废全部外链并轮换新 Token                                                         |
| **安全响应头**   | `nosniff` / `DENY` / `no-referrer` / `noindex`  | 所有 HTTP 响应默认携带防点击劫持、禁止搜索引擎收录与严格 MIME 校验头；私有配置文件与审计日志已 `.gitignore`                                                                        |

> 公网接入建议：**开启 `ui.localOnly=true` 与 `restricted` 目录白名单** · **关闭 `allowQueryToken`（能用 Header `Authorization: Bearer ...` 就不用 URL 参数）** · **按需开启 `readOnlyRemote`，疑似泄露时点「紧急熔断」**。

---

## REST API 速查

控制台与 MCP 共用同一套工具注册表，以下 REST 端点可用于脚本化集成或自建前端（当 `ui.localOnly=true` 时仅限本机访问，且除 `/health` 外均受 Token 鉴权保护）。

| 方法          | 路径                                                                                           | 说明                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `GET`         | `/health`                                                                                      | 健康检查（远端未鉴权仅返回 `{ status: "ok" }`；本机或携带 Token 返回完整运行时元信息）                         |
| `GET`         | `/api/tools`                                                                                   | 列出 89 个工具的描述符（名称、分类、参数 Schema、默认值）                                                      |
| `GET`         | `/api/security/status`                                                                         | 查看当前在线 MCP/SSE 会话数、有效临时外链数、被封禁 IP 与安全策略自检快照                                      |
| `POST`        | `/api/auth/emergency-revoke`                                                                   | 紧急安全熔断：立即断开所有远端会话、作废全部 `/artifacts/` 外链并轮换 Bearer Token（可选同时关闭公网隧道）     |
| `POST`        | `/api/tools/:name`                                                                             | 调用任意工具，Body 为参数 JSON，返回 `{ ok, data, durationMs }`                                                |
| `GET`         | `/api/antigravity/official`                                                                    | 获取官方 Antigravity 模型列表、实时额度重置倒计时、输出速度与遥测统计                                          |
| `GET\|POST`   | `/api/antigravity/conversations`、`/conversations/:id`、`/conversations/:id/rename`            | 合并读取 CLI / IDE 本地历史对话列表与多轮详情，支持持久化自定义会话标题                                        |
| `POST`        | `/api/antigravity/stream`、`/api/antigravity/cancel`                                           | Antigravity SSE 流式对话（`start` / `init` / `delta` / `done`），支持多轮续聊与实时中止                        |
| `POST`        | `/api/terminal/stream`                                                                         | 流式执行终端命令（`command` / `cwd` / `shell` / `timeoutMs`），SSE 事件：`start` → `chunk`×N → `end` / `error` |
| `POST`        | `/api/terminal/kill`                                                                           | 按 `runId` 中止运行中的终端命令                                                                                |
| `GET`         | `/api/logs/stream`                                                                             | 运行日志 SSE 流：首帧 `snapshot`，后续 `log`，15s 心跳；`DELETE` 清空缓冲区                                    |
| `GET` / `PUT` | `/api/config`                                                                                  | 读取脱敏配置 / 热更新配置（Partial Patch，不落盘）                                                             |
| `POST`        | `/api/config/save`                                                                             | 将当前配置持久化到 `mcp-config.json`                                                                           |
| `GET`         | `/api/audit?limit&source&category&status&filter`                                               | 审计统计与记录；`POST /api/audit/cleanup`、`DELETE /api/audit` 清理                                            |
| `POST`        | `/api/quick/start` / `/api/quick/stop`                                                         | 一键启动（可选 `ensureToken` / `startTunnel` / `runSelfTest`）与一键关闭                                       |
| `POST`        | `/api/tunnel/start` / `stop`、`GET /api/tunnel/status`、`POST /api/tunnel/install-cloudflared` | Cloudflare 隧道管理（`mode: quick \| token`）                                                                  |
| `GET\|POST`   | `/api/daemon/status \| install \| uninstall \| restart \| logs`                                | macOS launchd 守护管理                                                                                         |
| `POST`        | `/api/auth/generate-token`                                                                     | 生成 `mcp_` 前缀的 40 位随机 Token，`{ save: true }` 可同时落盘                                                |
| `POST`        | `/api/mcp/selftest`                                                                            | 对本机 `/mcp` 与 `/sse` 执行 MCP 握手与 `tools/list` 自检                                                      |
| `GET`         | `/api/files/download?path=`、`/api/files/zip?paths=`                                           | 文件下载 / 多选流式 Zip 打包（不落盘）                                                                         |
| `POST`        | `/api/files/upload`（multipart）、`/api/files/archive`                                         | 文件上传（单文件 ≤ 18 MB）、压缩 / 解压                                                                        |
| `GET`         | `/api/export-client-config`                                                                    | 导出当前机器绝对路径的 stdio 命令、Claude / Cursor JSON 与 HTTP 地址                                           |

---

## 开发与提交规范

项目内置完整的工程化工具链（**Prettier + Husky + lint-staged + Commitlint + TypeScript 双端校验**）：

```bash
npm run dev:ui:watch   # 后端热重启（监听 src/）
npm run dev:web        # 前端 Vite 热更新（http://127.0.0.1:5173，自动代理至 3000）
npm run typecheck      # 同时校验后端与 web/ 的 TypeScript 类型
npm run format         # 全项目 Prettier 代码格式化
npm run build          # 构建后端 dist/ 与前端 dist/public/
```

每次执行 `git commit` 时将自动触发：

1. **`pre-commit`**：通过 `lint-staged` 对暂存文件自动执行 `prettier --write` 并重新暂存，随后运行 `npm run typecheck`。
2. **`commit-msg`**：通过 `commitlint` 校验 Conventional Commits 格式（如 `feat(web): ...`、`fix(tunnel): ...`、`docs: ...`）。

### 更新 README 截图

`scripts/capture-screenshots.mjs` 是一个**零依赖**的截图采集脚本：通过本机 Chrome / Edge / Chromium 的 DevTools 协议驱动运行中的控制台，自动遍历 7 大工作区、深浅主题与移动端视口，并直接产出 README 使用的 WebP 图片。

```bash
npm run build
node dist/index.js --transport http --mode full --port 3100 &   # 单独起一个截图用实例
node scripts/capture-screenshots.mjs --base-url http://127.0.0.1:3100
```

脚本特性：

- **自动脱敏**：把本机用户名、主机名与项目根目录（默认映射为 `~/Projects/<仓库目录名>`）替换为中性占位符，请求方向自动反向还原；截图前逐张校验页面文本与 HTML，发现残留即以非零退出码中止；可用 `--redact from=to` 追加映射（如临时配置路径、端口）。
- **演示数据**：系统服务 / 端口列表、主机 CPU / 内存 / 磁盘指标、守护状态、审计记录、运行日志、终端输出与 Git 状态全部替换为固定时间戳的开发者导向数据集，截图中不出现任何真实进程、路径、PID 或时间；`--no-mock` 关闭，`--mock <工具名|请求路径>=data.json` 自定义。
- **灵活裁剪**：`--only overview,terminal` 仅采集指定场景，`--theme light|dark|both`、`--width/--height/--scale/--quality` 控制视口与画质，`--png` 额外保留原图，`--dump-text` 导出页面可见文本便于校对。

---

## 目录结构

```text
├── src/
│   ├── config.ts               # 配置加载、跨平台可执行文件探测、ConfigStore 热更新与监听
│   ├── index.ts                # stdio / Streamable HTTP / Legacy SSE 入口、REST API 与 Daemon CLI
│   ├── server.ts               # McpServer 与 ToolRegistry 装配工厂
│   ├── tools/                  # 13 个工具模块，共注册 89 个 MCP 工具
│   │   ├── filesystem.ts       # 文件读写、代码大纲、行号编辑、归档、哈希与外链分享（25）
│   │   ├── terminal.ts         # 终端执行与系统环境探测（2）
│   │   ├── services.ts         # 跨平台系统服务、进程、端口与开发服务控制（9）
│   │   ├── git.ts              # Git 状态、日志、Diff、分支、提交、同步与 Stash（7）
│   │   ├── mysql.ts            # MySQL 多档案查询、表结构查看与备份（6）
│   │   ├── apps.ts             # 本机工具 / 应用探测与自定义快捷预设（4）
│   │   ├── network.ts          # HTTP 请求、TCP 端口探活、DNS 解析与网卡信息（4）
│   │   ├── clipboard.ts        # 跨平台剪贴板读写与桌面通知（3）
│   │   ├── docker.ts           # Docker 容器列表、日志、执行与镜像查询（4）
│   │   ├── browser.ts          # 零依赖 CDP 浏览器控制、项目运行巡检与页面截图（9）
│   │   ├── logs.ts             # 本地日志文件扫描与批量清理（2）
│   │   ├── system.ts           # 运行时策略热更新与操作审计日志（4）
│   │   └── antigravity.ts      # Antigravity 模型协同、多轮历史、压缩与 CLI 管理（9）
│   └── utils/                  # 审计持久化、CDP 浏览器管理、代码大纲、守护服务、流式执行、实时日志、安全校验、常驻隧道与自动更新
├── web/
│   ├── index.html              # Web 控制台入口
│   ├── public/favicon.svg      # 品牌 SVG Logo
│   └── src/
│       ├── App.tsx             # 顶层布局编排与 8 大工作区路由
│       ├── assets/             # 官方品牌图标等静态资源
│       ├── layouts/            # AppSidebar / AppHeader / MobileNavDrawer / AuthModal / CommandPaletteModal
│       ├── hooks/              # useTheme / useAppBootstrap / useLiveLogsSse
│       ├── components/
│       │   ├── ui/             # Button / Card / Badge / CopyBox / ModalDialog / SegmentedTabs / ToastHost
│       │   └── common/         # Select / AuditDetailModal / FolderPickerModal / MarkdownRenderer
│       ├── lib/                # API 封装、SSE 流消费、防抖 Hook
│       ├── styles/app.css      # Tailwind CSS 4 主题变量与全站自定义细滚动条
│       └── pages/              # 8 大模块化工作区（overview / files / terminal / antigravity / ops / logs / config / settings）
├── docs/screenshots/           # README 使用的控制台截图（WebP，由脚本自动生成）
├── scripts/
│   └── capture-screenshots.mjs # 零依赖 CDP 截图采集脚本（自动脱敏 + 演示数据）
├── .husky/                     # pre-commit (lint-staged + typecheck) & commit-msg (commitlint)
├── .prettierrc.json            # 代码格式化规范
├── commitlint.config.mjs       # Conventional Commits 校验配置
├── mcp-config.example.json     # 零敏感信息的中性配置文件模板
├── vite.config.ts
├── tsconfig.json
├── package.json
└── LICENSE
```

---

## 常见问题 (FAQ)

- **公网隧道连接出现 `HTTP 530` 或 `429`？**
  - `530` 通常表示本地服务未运行或 Quick Tunnel 重启后分配了新的随机 `*.trycloudflare.com` 域名，需将新地址更新到客户端；频繁重启 Quick Tunnel 触发 `429` 时等待 1-2 分钟重试，或配置 Cloudflare Zero Trust 固定隧道 Token。
- **使用 `nvm` / `fnm` 时桌面端 `stdio` 启动报 `node: command not found`？**
  - 桌面端 GUI 进程不会加载 shell profile，请在配置中使用 `which node`（macOS / Linux）或 `where node`（Windows）输出的绝对路径，或直接从控制台「接入设置」一键复制。
- **开启公网访问如何保障安全？**
  1. 务必启用强随机 `MCP_HTTP_AUTH_TOKEN`（一键启动会自动生成）；
  2. 按需切换为 `--mode restricted`，配置 `allowedRoots` 白名单并将 `~/.ssh`、凭据目录加入 `blockedPaths`；
  3. 用完临时隧道后点击「一键关闭」及时停用公网入口并清理外部会话。
- **修改了 `mcp-config.json` 需要重启服务吗？**
  - 不需要。服务每秒轮询配置文件变更，保存后约 1 秒内自动热重载并同步到所有运行中的 stdio / HTTP 进程，权限模式、黑白名单、模块开关与鉴权 Token 均即时生效；仅监听端口与地址需重启进程。
- **控制台「内存占用」在 macOS 上看起来偏高？**
  - 已按 `vm_stat` 的 free + inactive + speculative 页计算真实可回收内存，Linux 读取 `/proc/meminfo` 的 `MemAvailable`；数值与活动监视器的「已使用内存」口径一致。

---

## License

[MIT](./LICENSE) © GeminiDesk MCP Contributors
