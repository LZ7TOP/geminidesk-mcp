import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  Play,
  TerminalSquare,
  Wand2,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import type { ToolDescriptor } from '../../../types';
import { Badge, btnPrimary, btnSecondary, Card, inputCls, Select } from '../../../components/ui';
import { TOOL_CATEGORY_LABELS } from '../types';

export interface ToolsPlaygroundTabProps {
  tools: ToolDescriptor[];
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

function buildSampleArgs(tool: ToolDescriptor | undefined): Record<string, unknown> {
  if (!tool) return {};
  const sample: Record<string, unknown> = {};
  for (const p of tool.params) {
    if (!p.required && p.defaultValue === undefined) continue;
    if (p.defaultValue !== undefined) {
      sample[p.name] = p.defaultValue;
    } else if (p.enumValues && p.enumValues.length > 0) {
      sample[p.name] = p.enumValues[0];
    } else if (p.type === 'boolean') {
      sample[p.name] = true;
    } else if (p.type === 'number') {
      sample[p.name] = 10;
    } else if (p.type === 'array') {
      sample[p.name] = [];
    } else if (p.type === 'object') {
      sample[p.name] = {};
    } else {
      sample[p.name] = p.name.toLowerCase().includes('path')
        ? '.'
        : p.name.toLowerCase().includes('url')
          ? 'http://127.0.0.1:3000'
          : '';
    }
  }
  return sample;
}

export function ToolsPlaygroundTab({ tools, notify }: ToolsPlaygroundTabProps) {
  const [selftestOut, setSelftestOut] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedToolName, setSelectedToolName] = useState(tools[0]?.name || 'system_get_policy');
  const [toolArgsJson, setToolArgsJson] = useState('{}');
  const [toolResult, setToolResult] = useState('');
  const [toolImages, setToolImages] = useState<Array<{ data: string; mimeType: string }>>([]);
  const [executing, setExecuting] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);

  const filteredTools = useMemo(
    () => (categoryFilter === 'all' ? tools : tools.filter((t) => t.category === categoryFilter)),
    [tools, categoryFilter],
  );

  useEffect(() => {
    if (filteredTools.length > 0 && !filteredTools.some((t) => t.name === selectedToolName)) {
      setSelectedToolName(filteredTools[0].name);
      setToolArgsJson('{}');
    }
  }, [filteredTools, selectedToolName]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tools) {
      map.set(t.category, (map.get(t.category) || 0) + 1);
    }
    return map;
  }, [tools]);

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
    setExecuting(true);
    setToolImages([]);
    try {
      const parsed = JSON.parse(toolArgsJson || '{}') as Record<string, unknown>;
      const res = await apiFetch<{
        ok: true;
        data: unknown;
        raw?: {
          content?: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
        };
      }>(`/api/tools/${encodeURIComponent(selectedToolName)}`, {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      const imgs = (res.raw?.content ?? [])
        .filter(
          (c): c is { type: 'image'; data: string; mimeType: string } =>
            c.type === 'image' && typeof c.data === 'string' && typeof c.mimeType === 'string',
        )
        .map((c) => ({ data: c.data, mimeType: c.mimeType }));
      setToolImages(imgs);
      setToolResult(JSON.stringify(res.data, null, 2));
      notify(`工具 ${selectedToolName} 执行成功`, 'ok');
    } catch (err) {
      const msg = (err as Error).message;
      setToolImages([]);
      setToolResult(`[错误] ${msg}`);
      notify(msg, 'err');
    } finally {
      setExecuting(false);
    }
  };

  const handleCopyOutput = async () => {
    if (!toolResult) return;
    try {
      await navigator.clipboard.writeText(toolResult);
      setCopiedOutput(true);
      setTimeout(() => setCopiedOutput(false), 1800);
      notify('已复制工具输出结果', 'ok');
    } catch {
      // ignore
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
        <pre className="h-32 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
          {selftestOut || '点击“运行自检”验证 /mcp (Streamable HTTP) 与 /sse。'}
        </pre>

        <form
          onSubmit={handleInvokeTool}
          className="space-y-2.5 border-t border-slate-100 dark:border-slate-800 pt-3"
        >
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <TerminalSquare className="h-3.5 w-3.5 text-indigo-500" />
                <span>
                  工具调试 ({filteredTools.length}/{tools.length})
                </span>
              </span>
              <button
                type="button"
                onClick={() =>
                  setToolArgsJson(JSON.stringify(buildSampleArgs(activeTool), null, 2))
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] hover:border-indigo-400 cursor-pointer"
                title="根据参数 Schema 自动生成示例 JSON"
              >
                <Wand2 className="h-3 w-3 text-indigo-500" />
                <span>填充示例 JSON</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`rounded-md px-2 py-0.5 text-[11px] border cursor-pointer transition ${
                  categoryFilter === 'all'
                    ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-medium'
                    : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:border-slate-300'
                }`}
              >
                全部 ({tools.length})
              </button>
              {Object.entries(TOOL_CATEGORY_LABELS).map(([cat, label]) => {
                const cnt = categoryCounts.get(cat) || 0;
                if (cnt === 0) return null;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded-md px-2 py-0.5 text-[11px] border cursor-pointer transition ${
                      categoryFilter === cat
                        ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-medium'
                        : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:border-slate-300'
                    }`}
                  >
                    {label} ({cnt})
                  </button>
                );
              })}
            </div>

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
              options={filteredTools.map((t) => ({
                value: t.name,
                label: t.name,
                badge: TOOL_CATEGORY_LABELS[t.category] || t.category,
                description: t.description,
              }))}
            />
          </div>

          {activeTool && (
            <div className="space-y-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-2.5 text-[11px]">
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                {activeTool.description}
              </p>
              {activeTool.params.length > 0 && (
                <div className="max-h-36 overflow-y-auto space-y-1 border-t border-slate-200/70 dark:border-slate-800 pt-1.5">
                  {activeTool.params.map((p) => (
                    <div key={p.name} className="flex flex-wrap items-baseline gap-1.5">
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {p.name}
                      </span>
                      <Badge tone={p.required ? 'warn' : 'neutral'}>
                        {p.required ? '必填' : '可选'} · {p.type}
                      </Badge>
                      {p.enumValues && (
                        <span className="font-mono text-[10px] text-indigo-500">
                          [{p.enumValues.join('|')}]
                        </span>
                      )}
                      {p.defaultValue !== undefined && (
                        <span className="font-mono text-[10px] text-slate-400">
                          默认={JSON.stringify(p.defaultValue)}
                        </span>
                      )}
                      {p.description && (
                        <span className="text-slate-500 dark:text-slate-400">{p.description}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <textarea
            rows={5}
            value={toolArgsJson}
            onChange={(e) => setToolArgsJson(e.target.value)}
            className={`${inputCls} font-mono`}
            placeholder='输入 JSON 参数，例如 {"path": "."}'
          />
          <button type="submit" disabled={executing} className={btnSecondary}>
            {executing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            <span>{executing ? '执行中...' : '执行工具'}</span>
          </button>
        </form>
      </Card>

      <Card className="p-4 lg:col-span-7 flex flex-col">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold">工具调用输出</h3>
          <button
            type="button"
            disabled={!toolResult}
            onClick={() => void handleCopyOutput()}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-800 px-2 py-0.5 text-[11px] text-slate-500 hover:text-slate-700 disabled:opacity-40 dark:hover:text-slate-200 cursor-pointer"
          >
            {copiedOutput ? (
              <Check className="h-3 w-3 text-emerald-500" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>{copiedOutput ? '已复制' : '复制输出'}</span>
          </button>
        </div>
        {toolImages.length > 0 && (
          <div className="mb-3 space-y-2">
            {toolImages.map((img, idx) => {
              const dataUrl = `data:${img.mimeType};base64,${img.data}`;
              const ext = img.mimeType.split('/')[1] || 'png';
              return (
                <div
                  key={`tool-img-${idx}`}
                  className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5 text-[11px] text-slate-300">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <ImageIcon className="h-3.5 w-3.5 text-indigo-400" />
                      截图预览 #{idx + 1} ({img.mimeType})
                    </span>
                    <a
                      href={dataUrl}
                      download={`${selectedToolName}-${idx + 1}.${ext}`}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[10.5px] hover:border-indigo-400"
                    >
                      <Download className="h-3 w-3" />
                      下载图片
                    </a>
                  </div>
                  <div className="max-h-80 overflow-auto p-2">
                    <img
                      src={dataUrl}
                      alt={`${selectedToolName} screenshot ${idx + 1}`}
                      className="mx-auto max-w-full rounded border border-slate-800 object-contain"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <pre className="flex-1 min-h-[440px] max-h-[600px] overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200 whitespace-pre-wrap">
          {toolResult || '选择任意 MCP 工具并输入 JSON 参数后在此显示返回值。'}
        </pre>
      </Card>
    </div>
  );
}
