# GeminiDesk MCP (`geminidesk-mcp`)

**专为 Gemini（网页端 / 桌面端）与通用 AI Agent 打造的跨平台本地系统管理 MCP（Model Context Protocol）服务端与可视化控制台。**

基于 TypeScript 与官方 `@modelcontextprotocol/sdk` 构建，全面支持 **macOS / Windows 10+ / Linux**，原生提供 **stdio**、**Streamable HTTP (`/mcp`)** 与 **Legacy SSE (`/sse` + `/messages`)** 三协议，并内置基于 React 19 + Vite 8 + Tailwind CSS 4 + xterm.js 6 的 **7 大工作区 Web 控制台**与一键 Cloudflare HTTPS 公网隧道，让云端 Gemini 安全、高效地直接协作管理你的本机代码、终端、服务与数据库。

---

## 核心特性

- **54 个开箱即用的 MCP 工具**：
  - **AI 友好的代码导航与精确编辑（21 个）**：支持代码符号大纲提取（`fs_outline` 精准返回类/函数/接口/Markdown 标题的 `[startLine, endLine]`）、精确行号读写与并发批量读取（`fs_read_lines`、`fs_batch_read`）、行区间替换与多点原子编辑（`fs_patch_lines`、`fs_multi_edit`），以及优先调用 `ripgrep` 加速的高速并发搜索（`fs_search`、`fs_search_content`）。
  - **完整文件与系统权限控制**：涵盖目录列表、元数据/R-W-X 权限探测、递归创建、复制、移动重命名、删除、`chmod` / `chown` 与磁盘占用统计。
  - **终端与系统运维**：支持带超时和输出上限控制的 Shell 命令执行（`terminal_exec`）、系统环境探测（`terminal_env_info`），以及系统守护服务（macOS `launchctl` / Linux `systemctl`）、监听端口（`lsof`）、运行进程（`ps`）和 Homebrew / Docker 服务控制。
  - **Git · MySQL · 常用软件快捷预设**：内置 Git 状态/日志/Diff/分支/提交/同步工具、MySQL 多档案库表查询与 `mysqldump` 备份工具、本机 CLI/桌面应用探测以及可持久化的自定义命令预设。
- **现代化 Web 可视化控制台（7 大工作区）**：
  - 基于 **React 19 + TypeScript + Vite 8 + Tailwind CSS 4 + xterm.js 6** 构建，打包输出至 `dist/public` 并由服务端直接托管。
  - 提供 **系统总览**、**文件管理**、**流式终端**、**运维服务**（服务与端口 / Git / MySQL / 快捷预设）、**日志审计**（实时运行日志 / 完整审计详情弹窗 / 本地日志文件清理）、**软件配置**（可视化配置 MySQL 档案、Git、本机工具探测、快捷预设与运行参数）、**接入设置**（云端接入与隧道 / 权限策略 / 全中文工具调试台）7 大工作区。
  - 支持 **全局一键启动 / 一键关闭**、`Cmd+K` / `Ctrl+K` 全局命令面板、浅色 / 深色 / 跟随系统三态主题切换、文件上传下载与流式 Zip 打包、以及基于 SSE + `xterm.js` 的多标签流式终端。
- **云端 MCP / 网页端 Gemini 完整服务化**：
  - 同时提供 **Streamable HTTP (`/mcp`)** 与 **Legacy SSE (`/sse` + `/messages`)** 双协议，支持 `Authorization: Bearer <token>`、`X-API-Key`、`?token=` 三种鉴权方式，并兼容 `/.well-known/*` 探针响应。
  - 内置 **Cloudflare Tunnel (`cloudflared`)** 管理（默认采用 HTTP/2 over IPv4 TCP，提升 VPN/代理/防火墙环境下的连接稳定性），支持临时 Quick Tunnel、Zero Trust 固定 Token 隧道与自定义公网域名，支持一键安装 `cloudflared` 与双协议连通性自检。
  - 支持 **macOS `launchd` 开机自启守护服务**（`com.local-system-mcp.server`），可通过 CLI 或 Web 控制台一键安装、重启、卸载与查看日志。
- **灵活的安全策略、热更新与智能审计**：
  - 支持 `full`（完全开放，默认）与 `restricted`（`allowedRoots` 白名单 + 默认危险命令正则拦截）双模式自由切换；`blockedPaths` 敏感路径黑名单在所有模式下优先拦截，并解析符号链接真实路径（`realpath`）防止路径穿越。
  - 支持运行时配置热更新与跨进程文件监听（`mcp-config.json` 变更后约 1 秒内自动同步到所有运行中的 `stdio` 与 `HTTP` 进程，无需重启）。
  - 分类操作审计（`read` / `write` / `delete` / `exec` / `control`）支持 JSONL 持久化与按保留天数/分类/条数清理，默认跳过只读刷新以减少噪音。

---

## 技术栈

| 层级           | 核心技术                                                                                                            |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| 后端运行时     | Node.js `>= 20.0.0`、TypeScript 5.8（ESM）                                                                          |
| MCP 协议层     | `@modelcontextprotocol/sdk`、`zod`                                                                                  |
| Web 控制台     | React 19、Vite 8、Tailwind CSS 4、`@xterm/xterm` 6、`@xterm/addon-fit`、`lucide-react`                              |
| 系统与隧道集成 | macOS `launchctl` / Linux `systemctl`、`lsof`、`ripgrep`（可选）、`git`、`mysql`/`mysqldump`、`cloudflared`（可选） |

---

## 快速开始

### 环境要求

- **必需**：Node.js `>= 20.0.0`，支持 **macOS / Windows 10+ / Linux** 全平台运行（服务查询、进程/端口查看、文件压缩解压、终端执行、可执行文件探测与 `cloudflared` 隧道均已按平台自动适配；`launchd` 开机守护仅限 macOS，Windows 可直接运行 `npm run start:ui` 或配合任务计划程序 / PM2 自启）。
- **可选（按需）**：
  - `ripgrep` (`rg`)：加速 `fs_search_content` 内容检索（未安装时自动回退高并发 JS 扫描）。
  - `git`、`mysql` / `mysqldump`：启用 Git 与 MySQL 快捷工具。
  - `cloudflared`：启用公网 HTTPS 隧道（macOS 可在 Web 控制台一键通过 Homebrew 安装）。
  - `zip` / `unzip` / `tar`：启用 Web 控制台文件打包下载与压缩解压功能。

### 安装与构建

```bash
git clone <your-repo-url>
cd geminidesk-mcp
npm install
npm run build
```

构建脚本说明：

- `npm run build`：依次编译后端 TypeScript（`dist/`）与前端 Web 控制台（`dist/public/`）。
- `npm run build:backend` / `npm run build:web`：单独构建后端或前端。
- `npm run typecheck`：同时对后端与 `web/` 执行 TypeScript 类型检查。

### 启动与开发模式

```bash
# 1. 启动 Streamable HTTP + Legacy SSE + Web 可视化控制台（推荐）
npm run start:ui

# 2. 启动 HTTP 服务（读取默认或配置文件中的权限模式）
npm run start:http

# 3. 以 stdio 模式运行（供桌面端 MCP 客户端拉起）
npm run start:stdio

# 4. 开发模式：后端源码热重启（监听 src/）
npm run dev:ui:watch

# 5. 开发模式：前端 Vite 热更新（默认 http://127.0.0.1:5173，自动代理至 3000 端口）
npm run dev:web
```

默认服务地址：

- **Web 控制台**：`http://127.0.0.1:3000/`
- **Streamable HTTP MCP 端点**：`http://127.0.0.1:3000/mcp`
- **Legacy SSE MCP 端点**：`http://127.0.0.1:3000/sse`（消息投递端点 `/messages`）
- **健康检查**：`GET http://127.0.0.1:3000/health`

### macOS 后台守护服务（launchd）

先执行 `npm run build`，再使用以下命令管理开机自启后台服务（LaunchAgent 标签 `com.local-system-mcp.server`，配置自动持久化到 `~/.local-system-mcp/mcp-config.json`）：

```bash
npm run daemon:install    # 安装并立即启动守护服务
npm run daemon:status     # 查看守护服务运行状态与 PID
npm run daemon:restart    # 重启守护服务
npm run daemon:rebuild    # 重新构建代码并重启守护服务
npm run daemon:logs       # 查看守护服务 stdout / stderr 日志
npm run daemon:uninstall  # 停止并卸载守护服务
```

也可直接调用 CLI：`node dist/index.js daemon <install|uninstall|status|restart|logs>`。

---

## 客户端接入指南

### 1. 桌面端命令型客户端（`stdio`）

适用于 Gemini Desktop 或其他支持单行启动命令的本地客户端（若使用 `nvm` / `fnm`，请通过 `which node` 获取绝对路径）：

```text
/path/to/node /path/to/geminidesk-mcp/dist/index.js --transport stdio --mode full
```

> 提示：启动 Web 控制台后，可在 **「接入与设置」** 中直接一键复制当前机器真实路径的 `stdio` / `HTTP` 配置。

### 2. Claude Desktop / Cursor / Antigravity（JSON 配置）

**完全模式（`full`）：**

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

**受限白名单模式（`restricted`）：**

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

### 3. Streamable HTTP / 云端 MCP 客户端（含网页端 Gemini）

**本地或内网直接连接：**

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

**通过公网 HTTPS 隧道接入云端客户端：**

1. 打开 Web 控制台（`http://127.0.0.1:3000/`），在顶部栏或「总览与一键总控」点击 **「一键启动」**。
2. 服务端将依次完成：自动生成并保存鉴权 Token → 校验本地服务/守护状态 → 启动 Cloudflare HTTPS 隧道（若未安装 `cloudflared` 可自动通过 Homebrew 安装）→ 执行 Streamable HTTP 与 SSE 双协议自检。
3. 复制生成的公网 `https://<domain>/mcp`（或 `/sse`）地址与鉴权信息填入云端 MCP 客户端即可。使用完毕后可点击 **「一键关闭」**，即时停用公网隧道、中止运行中的终端并断开外部会话。

---

## 全部 54 个 MCP 工具一览

<details>
<summary>点击展开完整工具清单（按 7 大模块分类）</summary>

### 文件系统与 AI 代码导航（21 个）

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
| `fs_write_file`       | 创建新文件，或覆盖/追加写入已有文件                                           |
| `fs_edit_file`        | 对已有文本文件执行精确字符串替换（支持单次或全部替换）                        |
| `fs_list_directory`   | 列出目录内容、文件大小、修改时间与八进制/符号权限                             |
| `fs_get_info`         | 获取文件/目录元数据、权限、`uid`/`gid` 与当前进程 R/W/X 可访问状态            |
| `fs_create_directory` | 递归创建文件夹，可选指定权限模式                                              |
| `fs_copy`             | 复制文件或递归复制整个目录                                                    |
| `fs_move_or_rename`   | 移动或重命名文件及文件夹                                                      |
| `fs_delete`           | 删除文件或递归删除文件夹（内置根目录防误删保护）                              |
| `fs_chmod`            | 修改八进制系统权限（如 `755` / `644`，支持递归）                              |
| `fs_chown`            | 修改文件所有者 `uid` 与所属组 `gid`（支持递归）                               |
| `fs_search`           | 高速并发按名称关键字、通配符或扩展名搜索文件与目录                            |
| `fs_search_content`   | 高速代码与文本内容搜索（优先 `ripgrep`，返回行号、列号与上下文行）            |
| `fs_disk_usage`       | 查看所在分区磁盘容量与目标目录占用统计                                        |

### 终端与系统环境（2 个）

| 工具                | 说明                                                                  |
| ------------------- | --------------------------------------------------------------------- |
| `terminal_exec`     | 执行 Shell 命令（支持 `cwd`、自定义 `shell`、超时控制与附加环境变量） |
| `terminal_env_info` | 获取操作系统、CPU/内存、当前用户、默认 Shell、工作目录与当前策略摘要  |

### 服务与进程控制（9 个）

| 工具                       | 说明                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `services_list_system`     | 查看本机系统及用户级守护服务（macOS `launchctl` / Linux `systemctl`）                     |
| `services_inspect_launchd` | 查看指定 macOS `launchd` 服务的详细配置与运行状态（`launchctl print`）                    |
| `services_list_processes`  | 查看运行中的全部进程，支持关键字过滤及按 CPU / 内存 / PID 排序                            |
| `services_list_ports`      | 查看当前开放监听的网络端口与占用进程（基于 `lsof`）                                       |
| `services_list_dev`        | 查看本机 Homebrew Services 与 Docker 容器运行状态                                         |
| `services_overview`        | 一键聚合系统守护服务、监听端口、高占用进程与开发服务概览                                  |
| `services_signal_process`  | 向指定 PID 发送信号（`SIGTERM` / `SIGKILL` / `SIGHUP` / `SIGINT`，禁止 `PID <= 1`）       |
| `services_control_dev`     | 启动、停止或重启 Homebrew Services 或 Docker 容器（需开启 `services.manage`）             |
| `services_control_launchd` | 控制 macOS `launchd` 服务（`kickstart` / `enable` / `disable`，需开启 `services.manage`） |

### 日志管理与策略审计（6 个）

| 工具                        | 说明                                                                        |
| --------------------------- | --------------------------------------------------------------------------- |
| `logs_list_files`           | 扫描指定目录或默认日志目录（含审计日志目录与 `~/Library/Logs`）中的日志文件 |
| `logs_cleanup`              | 批量删除、截断清空（`truncateOnly`）或按过期天数清理日志文件                |
| `system_get_audit_logs`     | 查看操作审计分类统计与近期记录（支持按来源、分类、状态与关键字过滤）        |
| `system_cleanup_audit_logs` | 按保留天数、分类、状态或保留最新 N 条清理审计日志                           |
| `system_get_policy`         | 查看当前权限模式、允许/禁止路径列表及各模块开关                             |
| `system_update_policy`      | 动态热更新运行时权限与安全策略，可选持久化保存到 `mcp-config.json`          |

### Git 快捷操作（6 个）

| 工具         | 说明                                                   |
| ------------ | ------------------------------------------------------ |
| `git_status` | 查看当前分支、远端同步状态与暂存/未暂存/未跟踪文件列表 |
| `git_log`    | 查看近期提交历史（哈希、作者、时间、提交信息）         |
| `git_diff`   | 查看工作区或暂存区（`--cached`）代码变更               |
| `git_branch` | 列出、创建、切换或删除 Git 分支                        |
| `git_commit` | 暂存指定文件或全部改动并提交 Commit                    |
| `git_sync`   | 执行远端同步操作（`pull` / `push` / `fetch`）          |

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

| 工具                    | 说明                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| `apps_detect_installed` | 探测本机已安装的常用开发工具（Git/MySQL/Redis/Docker/Homebrew/Node/Python 等）与 macOS 桌面应用 |
| `apps_list_presets`     | 查看全部或指定分类的软件快捷操作预设                                                            |
| `apps_run_preset`       | 按预设 ID 或名称一键运行快捷操作命令                                                            |
| `apps_save_preset`      | 新增、修改或删除自定义软件快捷操作预设，可选同步保存至 `mcp-config.json`                        |

</details>

---

## Web 控制台工作区与核心 HTTP 接口

### Web 控制台 6 大工作区

1. **总览与一键总控**：主机 CPU/内存/磁盘指标、守护服务与公网隧道状态、一键启动/关闭执行步骤回显、模块热开关与近期审计动态。
2. **文件与代码**：目录树浏览、文件名/代码内容检索、在线代码编辑与符号大纲查看、文件上传（单文件上限 18 MB）与下载、多选流式 Zip 打包、压缩/解压及磁盘占用分析。
3. **流式终端**：基于 `xterm.js` 与 SSE 的多标签实时终端，支持 ANSI 色彩渲染、快捷命令、自定义工作目录/超时/Shell，以及运行中随时中止进程。
4. **运维与数据库**：集成系统服务与端口监听面板、Git 仓库操作面板、MySQL 多档案 SQL 查询面板以及自定义软件快捷预设面板。
5. **日志与审计**：实时运行日志 SSE 订阅（支持级别过滤、暂停与清空）、分类操作审计日志查询与清理、以及本地系统/项目 `.log` 文件扫描预览与批量清理。
6. **接入与设置**：守护服务与 Cloudflare 隧道管理、双协议自检、客户端 `stdio`/`HTTP` 配置一键导出、安全策略与黑白名单可视化编辑、以及全部 54 个工具的在线 JSON 调试台。

### 主要 HTTP 端点

| 端点                                                                               | 方法                      | 说明                                                              |
| ---------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------- |
| `/health`                                                                          | `GET`                     | 服务健康检查、版本、端点清单与活跃会话数                          |
| `/mcp`                                                                             | `POST` / `GET` / `DELETE` | Streamable HTTP MCP 端点（支持有状态会话与无状态模式）            |
| `/sse` & `/messages`                                                               | `GET` / `POST`            | Legacy SSE MCP 端点                                               |
| `/api/quick/start` & `/api/quick/stop`                                             | `POST`                    | 一键启动（Token + 隧道 + 自检）与一键关闭                         |
| `/api/tools` & `/api/tools/:name`                                                  | `GET` / `POST`            | 列出工具元数据 / 从控制台调用指定工具                             |
| `/api/files/download`, `/api/files/zip`, `/api/files/upload`, `/api/files/archive` | `GET` / `POST`            | 单文件下载、多选流式 Zip 下载、Base64 上传、Zip/Tar.gz 压缩与解压 |
| `/api/terminal/stream` & `/api/terminal/kill`                                      | `POST`                    | 流式 SSE 终端执行与进程中止                                       |
| `/api/daemon/*` & `/api/tunnel/*`                                                  | `GET` / `POST`            | macOS `launchd` 守护服务与 Cloudflare 隧道管理                    |
| `/api/config`, `/api/config/save`, `/api/auth/generate-token`, `/api/mcp/selftest` | `GET` / `PUT` / `POST`    | 配置热更新、持久化保存、Token 生成与双协议自检                    |
| `/api/audit*`, `/api/logs/stream`, `/api/export-client-config`                     | `GET` / `POST` / `DELETE` | 审计日志管理、实时运行日志 SSE 流与客户端配置导出                 |

---

## 配置、CLI 参数与环境变量

配置加载遵循四层优先级：**CLI 参数 > 环境变量 > 配置文件 (`mcp-config.json`) > 默认值**。

配置文件查找顺序：`--config` 参数 → `MCP_CONFIG_PATH` 环境变量 → 当前目录 `./mcp-config.json` → `~/.local-system-mcp/mcp-config.json`。完整配置模板请参考 [mcp-config.example.json](./mcp-config.example.json)。

### 常用 CLI 参数

| 参数                                                 | 说明                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------------- |
| `--transport, -t <stdio\|http>`                      | 指定传输协议（默认 `stdio`，`start:http` / `start:ui` 传入 `http`） |
| `--mode, -m <full\|restricted>`                      | 指定访问权限模式（默认 `full`）                                     |
| `--allow-root <dir>`                                 | 添加允许访问的根目录白名单（可重复传入多个）                        |
| `--port, -p <port>`                                  | HTTP 监听端口（默认 `3000`）                                        |
| `--host <host>`                                      | HTTP 监听地址（默认 `127.0.0.1`）                                   |
| `--config, -c <path>`                                | 指定配置文件路径                                                    |
| `--manage-services` / `--no-manage-services`         | 显式开启或关闭系统服务/进程控制权限                                 |
| `daemon <install\|uninstall\|status\|restart\|logs>` | 管理 macOS `launchd` 后台守护服务                                   |

### 常用环境变量

| 分类         | 环境变量                                                                                                                                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 基础与安全   | `MCP_TRANSPORT`、`MCP_ACCESS_MODE`、`MCP_CONFIG_PATH`、`MCP_ALLOWED_ROOTS`（冒号分隔）、`MCP_BLOCKED_PATHS`（冒号分隔）、`MCP_ALLOW_CONFIG_UPDATE`                                                                                                       |
| HTTP 与鉴权  | `MCP_HTTP_HOST`、`MCP_HTTP_PORT`、`MCP_HTTP_PATH`、`MCP_HTTP_AUTH_TOKEN`、`MCP_HTTP_ALLOW_QUERY_TOKEN`、`MCP_HTTP_STATELESS`                                                                                                                             |
| 隧道与控制台 | `MCP_UI_ENABLED`、`MCP_UI_TITLE`、`MCP_UI_REQUIRE_CONFIRM`、`MCP_PUBLIC_URL`、`MCP_CLOUDFLARE_TOKEN`、`MCP_AUTO_TUNNEL`                                                                                                                                  |
| 模块开关     | `MCP_FS_READ` / `WRITE` / `DELETE` / `CHMOD` / `CHOWN` / `MAX_READ_BYTES` / `MAX_WRITE_BYTES`、`MCP_TERMINAL_ENABLED` / `TIMEOUT_MS` / `MAX_OUTPUT_BYTES`、`MCP_SERVICES_ENABLED` / `MANAGE`、`MCP_GIT_ENABLED`、`MCP_MYSQL_ENABLED`、`MCP_APPS_ENABLED` |
| MySQL 与审计 | `MYSQL_HOST`、`MYSQL_PORT`、`MYSQL_USER`、`MYSQL_PASSWORD`、`MYSQL_DATABASE`、`MCP_AUDIT_ENABLED`、`MCP_AUDIT_RECORD_READS`、`MCP_AUDIT_MAX_ENTRIES`、`MCP_AUDIT_PERSIST`、`MCP_AUDIT_LOG_FILE`、`MCP_AUDIT_RETENTION_DAYS`                              |

### 配置热更新与跨进程同步

- **运行时热更新**：通过 Web 控制台更新配置或调用 `system_update_policy` 会立即在当前进程原子生效。
- **跨进程自动同步**：将配置保存到 `mcp-config.json`（或手动编辑该文件）后，所有运行中的 `stdio` 与 `HTTP` 进程会通过文件监听（每秒轮询）自动检测变更并热重载配置，无需重启服务。

---

## 目录结构

```text
├── src/
│   ├── config.ts               # 配置加载、CLI/环境变量解析、ConfigStore 热更新与文件监听
│   ├── index.ts                # stdio / Streamable HTTP / Legacy SSE 入口、REST API 与 Daemon CLI
│   ├── server.ts               # McpServer 与 ToolRegistry 装配工厂
│   ├── tools/
│   │   ├── filesystem.ts       # 文件读写、代码大纲、行号编辑、高速搜索与权限统计（21 个工具）
│   │   ├── terminal.ts         # 终端命令执行与系统环境信息（2 个工具）
│   │   ├── services.ts         # 系统守护服务、进程、端口与 Homebrew/Docker 控制（9 个工具）
│   │   ├── git.ts              # Git 状态、日志、Diff、分支、提交与同步（6 个工具）
│   │   ├── mysql.ts            # MySQL 多档案查询、表结构查看与备份（6 个工具）
│   │   ├── apps.ts             # 本机开发工具/应用探测与自定义快捷预设（4 个工具）
│   │   ├── logs.ts             # 本地日志文件扫描与批量清理（2 个工具）
│   │   └── system.ts           # 运行时策略热更新与操作审计日志（4 个工具）
│   └── utils/
│       ├── audit.ts            # 分类审计记录、统计与 JSONL 持久化
│       ├── codeOutline.ts      # 多语言代码符号骨架与行号提取
│       ├── daemon.ts           # macOS launchd 守护服务安装、重启与日志读取
│       ├── exec.ts             # 子进程同步/流式执行、超时控制与输出限制
│       ├── logger.ts           # 内存环形缓冲与 SSE 实时运行日志发布
│       ├── security.ts         # realpath 路径防越权、黑白名单与命令安全策略校验
│       ├── toolRegistry.ts     # MCP 与 Web UI 统一工具注册、参数元数据解析与审计分发
│       └── tunnel.ts           # cloudflared 公网隧道管理与自动安装
├── web/
│   ├── index.html              # Web 控制台 HTML 入口
│   ├── tsconfig.json           # 前端 TypeScript 配置
│   └── src/
│       ├── App.tsx             # 应用外壳、导航、三态主题、全局一键总控、Cmd+K 与实时日志订阅
│       ├── main.tsx            # React 入口
│       ├── types.ts            # 前端共享类型定义
│       ├── components/ui.tsx   # 通用 UI 组件（弹窗、徽章、卡片、分段标签、Toast 等）
│       ├── lib/                # API 封装、SSE 流消费、防抖 Hook
│       ├── styles/app.css      # Tailwind CSS 4 主题与样式
│       └── views/              # 6 大工作区视图（Overview / Files / Terminal / Ops / Logs / Settings）
├── mcp-config.example.json     # 完整配置文件示例
├── vite.config.ts              # Vite 前端构建与开发代理配置
├── tsconfig.json               # 后端 TypeScript 配置
├── package.json
└── LICENSE
```

---

## 安全提示

默认配置以本机个人开发效率优先（`accessMode: "full"`、免二次确认）。如果你计划将 HTTP 端点暴露到局域网或通过公网隧道接入云端客户端，强烈建议：

1. **务必启用鉴权**：设置强随机 `MCP_HTTP_AUTH_TOKEN`（或通过 Web 控制台一键生成），不要在无 Token 状态下开放公网隧道；
2. **按需收紧访问范围**：切换为 `--mode restricted`，明确配置 `allowedRoots` 目录白名单，并将 `~/.ssh`、钥匙串、凭据目录等敏感路径加入 `blockedPaths`；
3. **最小权限原则**：在不需要远程执行命令或控制服务时，关闭 `terminal.enabled`、`services.manage` 或 `filesystem.delete`；
4. **用完即停**：使用临时公网隧道后，通过 Web 控制台「一键关闭」及时停止隧道并清理活跃会话。

---

## License

[MIT](./LICENSE)
