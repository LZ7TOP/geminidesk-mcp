import React, { useState } from 'react';
import { Activity, Play, TerminalSquare } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import type { ToolDescriptor } from '../../../types';
import { btnPrimary, btnSecondary, Card, inputCls, Select } from '../../../components/ui';
import { TOOL_CATEGORY_LABELS } from '../types';

export interface ToolsPlaygroundTabProps {
  tools: ToolDescriptor[];
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function ToolsPlaygroundTab({ tools, notify }: ToolsPlaygroundTabProps) {
  const [selftestOut, setSelftestOut] = useState('');
  const [selectedToolName, setSelectedToolName] = useState(tools[0]?.name || 'system_get_policy');
  const [toolArgsJson, setToolArgsJson] = useState('{}');
  const [toolResult, setToolResult] = useState('');

  const handleSelfTest = async () => {
    try {
      const res = await apiFetch<{
        streamableHttp?: { ok: boolean };
        sseEndpoint?: { ok: boolean; status: number };
      }>('/api/mcp/selftest', { method: 'POST', body: '{}' });
      setSelftestOut(JSON.stringify(res, null, 2));
      const passed = Boolean(res.streamableHttp?.ok && res.sseEndpoint?.ok);
      notify(
        passed
          ? '双协议 MCP 自检通过'
          : `自检完成，但存在未通过项（Streamable HTTP: ${res.streamableHttp?.ok ? 'ok' : 'fail'}，SSE: ${res.sseEndpoint?.ok ? 'ok' : `HTTP ${res.sseEndpoint?.status ?? '-'}`}）`,
        passed ? 'ok' : 'err',
      );
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const handleInvokeTool = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const parsed = JSON.parse(toolArgsJson || '{}') as Record<string, unknown>;
      const res = await apiFetch<{ ok: true; data: unknown }>(
        `/api/tools/${encodeURIComponent(selectedToolName)}`,
        { method: 'POST', body: JSON.stringify(parsed) },
      );
      setToolResult(JSON.stringify(res.data, null, 2));
      notify(`工具 ${selectedToolName} 执行成功`, 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  };

  const activeTool = tools.find((t) => t.name === selectedToolName);

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card className="p-4 lg:col-span-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <Activity className="h-4 w-4 text-indigo-500" />
            <span>双协议连通性自检</span>
          </h3>
          <button type="button" onClick={() => void handleSelfTest()} className={btnPrimary}>
            运行自检
          </button>
        </div>
        <pre className="h-36 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
          {selftestOut || '点击“运行自检”验证 /mcp (Streamable HTTP) 与 /sse。'}
        </pre>

        <form
          onSubmit={handleInvokeTool}
          className="space-y-2.5 border-t border-slate-100 dark:border-slate-800 pt-3"
        >
          <div className="space-y-1.5 text-xs">
            <span className="font-semibold flex items-center gap-1.5">
              <TerminalSquare className="h-3.5 w-3.5 text-indigo-500" />
              <span>工具调试 ({tools.length})</span>
            </span>
            <Select
              value={selectedToolName}
              onChange={(val) => {
                setSelectedToolName(val);
                setToolArgsJson('{}');
              }}
              searchable
              searchPlaceholder="搜索工具名、分类或中文说明..."
              ariaLabel="选择调试工具"
              className="w-full"
              menuClassName="w-full max-w-[440px]"
              options={tools.map((t) => ({
                value: t.name,
                label: t.name,
                badge: TOOL_CATEGORY_LABELS[t.category] || t.category,
                description: t.description,
              }))}
            />
          </div>
          {activeTool && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {activeTool.description}
            </p>
          )}
          <textarea
            rows={5}
            value={toolArgsJson}
            onChange={(e) => setToolArgsJson(e.target.value)}
            className={`${inputCls} font-mono`}
            placeholder='输入 JSON 参数，例如 {"path": "."}'
          />
          <button type="submit" className={btnSecondary}>
            <Play className="h-3.5 w-3.5" />
            <span>执行工具</span>
          </button>
        </form>
      </Card>

      <Card className="p-4 lg:col-span-7">
        <h3 className="mb-2 text-xs font-semibold">工具调用输出</h3>
        <pre className="h-[440px] overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
          {toolResult || '选择任意 MCP 工具并输入 JSON 参数后在此显示返回值。'}
        </pre>
      </Card>
    </div>
  );
}
