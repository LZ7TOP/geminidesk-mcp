import React from 'react';
import { Badge, Card } from '../../../components/ui';

export function ConfigDocsCard() {
  return (
    <Card className="p-4 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          配置文件与热更新说明
        </h3>
        <Badge tone="ok">自动热重载 (~1s)</Badge>
      </div>
      <div className="grid gap-2.5 md:grid-cols-3 text-slate-600 dark:text-slate-300">
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-1">
          <div className="font-semibold text-slate-800 dark:text-slate-100">加载优先级</div>
          <p className="leading-relaxed text-[11px] text-slate-500 dark:text-slate-400">
            CLI 参数 &gt; 环境变量（MCP_* / MYSQL_*）&gt; 本地配置文件（mcp-config.json）&gt;
            系统默认值。
          </p>
        </div>
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-1">
          <div className="font-semibold text-slate-800 dark:text-slate-100">查找顺序与同步</div>
          <p className="leading-relaxed text-[11px] text-slate-500 dark:text-slate-400">
            按 --config → MCP_CONFIG_PATH → ./mcp-config.json → ~/.local-system-mcp/mcp-config.json
            顺序加载；保存后所有运行中的 stdio/HTTP 进程自动热重载。
          </p>
        </div>
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-1">
          <div className="font-semibold text-slate-800 dark:text-slate-100">开源防泄漏保护</div>
          <p className="leading-relaxed text-[11px] text-slate-500 dark:text-slate-400">
            mcp-config.json 与审计日志均已加入 .gitignore，你的数据库密码、路径白名单与鉴权 Token
            仅存于本机，不会随 Git 提交泄漏。
          </p>
        </div>
      </div>
    </Card>
  );
}
