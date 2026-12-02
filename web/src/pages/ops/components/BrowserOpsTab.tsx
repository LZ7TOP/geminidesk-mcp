import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
  MousePointerClick,
  Network,
  Play,
  PowerOff,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import { apiFetch, callTool } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import {
  Badge,
  btnDanger,
  btnPrimary,
  btnSecondary,
  Card,
  inputCls,
  Select,
} from '../../../components/ui';

interface BrowserStatusData {
  detected: Array<{ name: string; path: string }>;
  defaultExecutable: string | null;
  running: boolean;
  connected: boolean;
  mode: 'managed' | 'attached' | 'idle';
  headless: boolean;
  pid: number | null;
  cdpUrl: string | null;
  viewport: { width: number; height: number };
  pages: Array<{ id: string; title: string; url: string; active: boolean }>;
  counts: {
    consoleLogs: number;
    consoleErrors: number;
    pageErrors: number;
    networkRequests: number;
    failedRequests: number;
  };
}

interface InspectData {
  health: {
    healthy: boolean;
    issueCount: number;
    issues: string[];
  };
  page: {
    url: string;
    title: string;
    readyState: string;
    viewport: {
      innerWidth: number;
      innerHeight: number;
      scrollWidth: number;
      scrollHeight: number;
    };
    counts: {
      headings: number;
      links: number;
      buttons: number;
      inputs: number;
      images: number;
      brokenImages: number;
    };
    headings: Array<{ tag: string; text: string }>;
    overlays: Array<{ type: string; message: string }>;
    textExcerpt: string;
  };
  console: {
    total: number;
    errorCount: number;
    warningCount: number;
    entries: Array<{
      timestamp: string;
      level: string;
      text: string;
      url?: string;
      lineNumber?: number;
    }>;
  };
  pageErrors: Array<{ timestamp: string; message: string; stack?: string }>;
  network: {
    total: number;
    failedCount: number;
    entries?: unknown[];
    recent: Array<{
      requestId: string;
      method: string;
      url: string;
      resourceType?: string;
      status?: number;
      statusText?: string;
      failed: boolean;
      errorText?: string;
      durationMs?: number;
    }>;
  };
}

export interface BrowserOpsTabProps {
  config: SanitizedConfig | null;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

type DiagnosticSubTab = 'health' | 'console' | 'network' | 'interact';

export function BrowserOpsTab({ config, notify }: BrowserOpsTabProps) {
  const defaultPort = config?.http?.port || 3000;
  const [targetUrl, setTargetUrl] = useState(`http://127.0.0.1:${defaultPort}`);
  const [viewportPreset, setViewportPreset] = useState<'1440x900' | '1280x800' | '390x844'>(
    '1440x900',
  );
  const [headless, setHeadless] = useState(config?.browser?.headless ?? true);
  const [fullPage, setFullPage] = useState(false);
  const [persistentProfile, setPersistentProfile] = useState(false);

  const [status, setStatus] = useState<BrowserStatusData | null>(null);
  const [inspectData, setInspectData] = useState<InspectData | null>(null);
  const [screenshotSrc, setScreenshotSrc] = useState<string | null>(null);
  const [screenshotMeta, setScreenshotMeta] = useState<{
    width?: number;
    height?: number;
    bytes: number;
    mimeType: string;
    savedPath?: string;
    localUrl?: string;
    publicUrl?: string | null;
    url?: string;
  } | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<DiagnosticSubTab>('health');
  const [onlyErrors, setOnlyErrors] = useState(false);

  // Interactive & JS debug controls
  const [interactAction, setInteractAction] = useState<
    'click' | 'fill' | 'scroll' | 'press' | 'wait_for_selector'
  >('click');
  const [selector, setSelector] = useState('');
  const [actionValue, setActionValue] = useState('');
  const [evalExpr, setEvalExpr] = useState('({ title: document.title, url: location.href })');
  const [evalResult, setEvalResult] = useState('');

  const refreshStatus = useCallback(async () => {
    try {
      const data = await callTool<BrowserStatusData>('browser_status', {});
      setStatus(data);
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [notify]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const parseViewport = () => {
    const [w, h] = viewportPreset.split('x').map(Number);
    return { width: w || 1440, height: h || 900 };
  };

  const captureScreenshot = async (urlOverride?: string) => {
    const res = await apiFetch<{
      ok: true;
      data: {
        width?: number;
        height?: number;
        bytes: number;
        mimeType: string;
        savedPath?: string;
        localUrl?: string;
        publicUrl?: string | null;
        url?: string;
      };
      raw?: { content?: Array<{ type: string; data?: string; mimeType?: string }> };
    }>('/api/tools/browser_screenshot', {
      method: 'POST',
      body: JSON.stringify({
        ...(urlOverride ? { url: urlOverride } : {}),
        fullPage,
        format: 'png',
      }),
    });
    const img = res.raw?.content?.find((c) => c.type === 'image' && c.data && c.mimeType);
    if (img?.data && img.mimeType) {
      setScreenshotSrc(`data:${img.mimeType};base64,${img.data}`);
      setScreenshotMeta(res.data);
    }
  };

  const handleDesktopScreenshot = async () => {
    setBusy('desktop');
    try {
      const res = await apiFetch<{
        ok: true;
        data: {
          capturedTarget?: string;
          width?: number;
          height?: number;
          bytes: number;
          mimeType: string;
          savedPath?: string;
          localUrl?: string;
          publicUrl?: string | null;
          url?: string;
        };
        raw?: { content?: Array<{ type: string; data?: string; mimeType?: string }> };
      }>('/api/tools/desktop_screenshot', {
        method: 'POST',
        body: JSON.stringify({ format: 'png' }),
      });
      const img = res.raw?.content?.find((c) => c.type === 'image' && c.data && c.mimeType);
      if (img?.data && img.mimeType) {
        setScreenshotSrc(`data:${img.mimeType};base64,${img.data}`);
        setScreenshotMeta(res.data);
      }
      notify('已截取本机桌面画面并生成分享链接', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const handleOpenAndInspect = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!targetUrl.trim()) return;
    setBusy('inspect');
    try {
      const vp = parseViewport();
      await callTool('browser_open', {
        url: targetUrl.trim(),
        headless,
        persistentProfile,
        width: vp.width,
        height: vp.height,
        clearLogs: true,
      });
      const report = await callTool<InspectData>('browser_inspect', {
        includeScreenshot: false,
      });
      setInspectData(report);
      await captureScreenshot();
      await refreshStatus();
      notify(
        report.health.healthy
          ? '页面运行健康，已完成巡检与截图'
          : `巡检发现 ${report.health.issueCount} 个问题`,
        report.health.healthy ? 'ok' : 'info',
      );
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const handleScreenshotOnly = async () => {
    setBusy('screenshot');
    try {
      const vp = parseViewport();
      if (!status?.running && targetUrl.trim()) {
        await callTool('browser_open', {
          url: targetUrl.trim(),
          headless,
          persistentProfile,
          width: vp.width,
          height: vp.height,
        });
      }
      await captureScreenshot();
      const report = await callTool<InspectData>('browser_inspect', { includeScreenshot: false });
      setInspectData(report);
      await refreshStatus();
      notify('已更新页面截图与运行状态', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const handleCloseBrowser = async () => {
    setBusy('close');
    try {
      await callTool('browser_close', {});
      await refreshStatus();
      notify('已关闭托管浏览器实例', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const handleInteract = async () => {
    setBusy('interact');
    try {
      await callTool('browser_interact', {
        action: interactAction,
        ...(selector.trim() ? { selector: selector.trim() } : {}),
        ...(interactAction === 'click' && !selector.trim() && actionValue.trim()
          ? { text: actionValue.trim() }
          : {}),
        ...(interactAction === 'fill' ? { value: actionValue } : {}),
        ...(interactAction === 'press' ? { key: actionValue || 'Enter' } : {}),
        ...(interactAction === 'scroll' ? { deltaY: Number(actionValue) || 600 } : {}),
      });
      const report = await callTool<InspectData>('browser_inspect', {});
      setInspectData(report);
      await captureScreenshot();
      notify('交互动作已执行并刷新截图', 'ok');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(null);
    }
  };

  const handleEvaluate = async () => {
    if (!evalExpr.trim()) return;
    setBusy('eval');
    try {
      const res = await callTool<{ type: string; value: unknown }>('browser_evaluate', {
        expression: evalExpr,
      });
      setEvalResult(JSON.stringify(res, null, 2));
      notify('JS 表达式执行完成', 'ok');
    } catch (err) {
      const msg = (err as Error).message;
      setEvalResult(`[Error] ${msg}`);
      notify(msg, 'err');
    } finally {
      setBusy(null);
    }
  };

  const disabled = config?.browser?.enabled === false;
  const filteredConsole = (inspectData?.console.entries || []).filter(
    (c) => !onlyErrors || c.level === 'error',
  );
  const filteredRequests = (inspectData?.network.recent || []).filter(
    (r) => !onlyErrors || r.failed,
  );

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-indigo-500" />
            <h3 className="text-sm font-semibold">浏览器项目巡检与远程控制 (CDP)</h3>
            {status?.running ? (
              <Badge tone="ok">
                {status.mode === 'attached' ? '已连接外部 CDP' : '运行中'} · PID {status.pid ?? '-'}
              </Badge>
            ) : (
              <Badge tone="neutral">未启动</Badge>
            )}
            {status?.defaultExecutable && (
              <span className="hidden sm:inline font-mono text-[11px] text-slate-400">
                {status.detected[0]?.name || 'Chromium'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshStatus()}
              className={btnSecondary}
              disabled={busy !== null}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>刷新状态</span>
            </button>
            {status?.running && (
              <button
                type="button"
                onClick={() => void handleCloseBrowser()}
                className={btnDanger}
                disabled={busy !== null}
              >
                <PowerOff className="h-3.5 w-3.5" />
                <span>关闭浏览器</span>
              </button>
            )}
          </div>
        </div>

        {disabled && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
            浏览器控制模块当前已禁用，请在「系统概览」开关或配置文件中启用 browser.enabled。
          </div>
        )}

        <form onSubmit={handleOpenAndInspect} className="grid gap-2.5 lg:grid-cols-12 items-center">
          <div className="lg:col-span-5">
            <input
              type="text"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="输入要检查的项目地址，如 http://127.0.0.1:3000"
              className={`${inputCls} font-mono`}
            />
          </div>
          <div className="lg:col-span-2">
            <Select
              value={viewportPreset}
              onChange={(v) => setViewportPreset(v as '1440x900' | '1280x800' | '390x844')}
              ariaLabel="选择视口分辨率"
              options={[
                { value: '1440x900', label: '桌面 1440×900' },
                { value: '1280x800', label: '笔记本 1280×800' },
                { value: '390x844', label: '移动端 390×844' },
              ]}
            />
          </div>
          <div className="lg:col-span-3 flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={headless}
                onChange={(e) => setHeadless(e.target.checked)}
              />
              <span>无头模式</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={fullPage}
                onChange={(e) => setFullPage(e.target.checked)}
              />
              <span>长截图</span>
            </label>
            <label
              className="inline-flex items-center gap-1.5 cursor-pointer"
              title="复用本地持久化配置目录，保留登录 Cookie（配合取消无头模式可交互登录）"
            >
              <input
                type="checkbox"
                checked={persistentProfile}
                onChange={(e) => setPersistentProfile(e.target.checked)}
              />
              <span>保留登录态</span>
            </label>
          </div>
          <div className="lg:col-span-2 flex flex-wrap items-center justify-end gap-2">
            <button type="submit" disabled={busy !== null || disabled} className={btnPrimary}>
              {busy === 'inspect' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>打开并巡检</span>
            </button>
            <button
              type="button"
              onClick={() => void handleScreenshotOnly()}
              disabled={busy !== null || disabled}
              className={btnSecondary}
            >
              {busy === 'screenshot' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
              <span>截图</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDesktopScreenshot()}
              disabled={busy !== null}
              className={btnSecondary}
              title="直接截取当前桌面或浏览器窗口（无需 CDP 端口）"
            >
              {busy === 'desktop' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Monitor className="h-3.5 w-3.5" />
              )}
              <span>截桌面</span>
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-400">快捷地址：</span>
          {[
            `http://127.0.0.1:${defaultPort}`,
            'http://localhost:5173',
            'http://localhost:3000',
            'http://localhost:8080',
          ].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setTargetUrl(preset)}
              className="rounded-md border border-slate-200 dark:border-slate-800 px-2 py-0.5 font-mono text-slate-600 dark:text-slate-300 hover:border-indigo-400 cursor-pointer"
            >
              {preset}
            </button>
          ))}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="p-4 lg:col-span-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Camera className="h-4 w-4 text-indigo-500 shrink-0" />
              <span className="text-sm font-semibold truncate">
                {inspectData?.page.title || '页面实时截图预览'}
              </span>
              {inspectData && (
                <Badge tone={inspectData.health.healthy ? 'ok' : 'err'}>
                  {inspectData.health.healthy
                    ? '运行健康'
                    : `${inspectData.health.issueCount} 项异常`}
                </Badge>
              )}
            </div>
            {screenshotSrc && (
              <div className="flex items-center gap-2 shrink-0">
                {(screenshotMeta?.publicUrl || screenshotMeta?.localUrl) && (
                  <a
                    href={screenshotMeta.publicUrl || screenshotMeta.localUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={btnSecondary}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>打开链接</span>
                  </a>
                )}
                <a
                  href={screenshotSrc}
                  download={`browser-screenshot-${Date.now()}.png`}
                  className={btnSecondary}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>下载 PNG</span>
                </a>
              </div>
            )}
          </div>

          {screenshotMeta && (
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
              <span>{inspectData?.page.url || targetUrl}</span>
              {screenshotMeta.width && screenshotMeta.height && (
                <span>
                  {screenshotMeta.width}×{screenshotMeta.height}px
                </span>
              )}
              <span>{(screenshotMeta.bytes / 1024).toFixed(1)} KB</span>
              {screenshotMeta.savedPath && (
                <span className="truncate max-w-[260px]" title={screenshotMeta.savedPath}>
                  已存: {screenshotMeta.savedPath}
                </span>
              )}
            </div>
          )}

          <div className="min-h-[360px] max-h-[560px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950/90 flex items-center justify-center p-2">
            {screenshotSrc ? (
              <img
                src={screenshotSrc}
                alt="Browser preview"
                className="max-w-full rounded border border-slate-800 object-contain"
              />
            ) : (
              <div className="text-center text-xs text-slate-400 px-6 py-12">
                输入项目地址并点击「打开并巡检」或「截图」，系统将自动拉起本地 Chrome/Edge
                捕获页面画面与运行时错误。
              </div>
            )}
          </div>
        </Card>

        <Card className="p-4 lg:col-span-6 space-y-3 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['health', '健康与内容'],
                  [
                    'console',
                    `控制台 (${inspectData?.console.errorCount ?? 0} err / ${inspectData?.console.total ?? 0})`,
                  ],
                  [
                    'network',
                    `网络 (${inspectData?.network.failedCount ?? 0} fail / ${inspectData?.network.total ?? 0})`,
                  ],
                  ['interact', '交互与 JS'],
                ] as Array<[DiagnosticSubTab, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubTab(key)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                    subTab === key
                      ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/40'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {(subTab === 'console' || subTab === 'network') && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyErrors}
                  onChange={(e) => setOnlyErrors(e.target.checked)}
                />
                <span>仅看异常</span>
              </label>
            )}
          </div>

          {subTab === 'health' && (
            <div className="space-y-3 text-xs flex-1 overflow-y-auto max-h-[500px]">
              {!inspectData ? (
                <div className="py-12 text-center text-slate-400">
                  暂无巡检结果，点击「打开并巡检」开始检查项目页面。
                </div>
              ) : (
                <>
                  <div
                    className={`rounded-xl border p-3 ${
                      inspectData.health.healthy
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'border-rose-500/30 bg-rose-500/10 text-rose-500'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {inspectData.health.healthy ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <AlertTriangle className="h-4 w-4" />
                      )}
                      <span>
                        {inspectData.health.healthy
                          ? '未检测到编译错误浮层、未捕获 JS 异常或失败请求'
                          : `检测到 ${inspectData.health.issueCount} 项运行异常`}
                      </span>
                    </div>
                    {inspectData.health.issues.length > 0 && (
                      <ul className="mt-1.5 list-disc pl-5 space-y-0.5 text-[11.5px]">
                        {inspectData.health.issues.map((issue, idx) => (
                          <li key={idx}>{issue}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {inspectData.page.overlays.length > 0 && (
                    <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-rose-300 font-mono text-[11px] whitespace-pre-wrap">
                      {inspectData.page.overlays.map((o, i) => (
                        <div key={i}>
                          [{o.type}] {o.message}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 font-mono text-center">
                    {[
                      ['标题', inspectData.page.counts.headings],
                      ['链接', inspectData.page.counts.links],
                      ['按钮', inspectData.page.counts.buttons],
                      ['输入框', inspectData.page.counts.inputs],
                      ['图片', inspectData.page.counts.images],
                      ['断图', inspectData.page.counts.brokenImages],
                    ].map(([k, v]) => (
                      <div
                        key={String(k)}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-2"
                      >
                        <div className="text-[10px] text-slate-400">{k}</div>
                        <div className="text-sm font-semibold">{v}</div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <div className="mb-1 text-[11px] font-semibold text-slate-500">
                      页面可见文本摘要
                    </div>
                    <pre className="max-h-60 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] text-slate-200 whitespace-pre-wrap">
                      {inspectData.page.textExcerpt || '(页面正文为空)'}
                    </pre>
                  </div>
                </>
              )}
            </div>
          )}

          {subTab === 'console' && (
            <div className="space-y-2 flex-1 overflow-y-auto max-h-[500px] font-mono text-[11px]">
              {(inspectData?.pageErrors || []).map((err, i) => (
                <div
                  key={`pe-${i}`}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-400"
                >
                  <div className="font-semibold">[Uncaught Exception] {err.message}</div>
                  {err.stack && (
                    <pre className="mt-1 whitespace-pre-wrap text-[10px] opacity-85">
                      {err.stack}
                    </pre>
                  )}
                </div>
              ))}
              {filteredConsole.map((entry, idx) => (
                <div
                  key={`cl-${idx}`}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 flex items-start gap-2"
                >
                  <Badge
                    tone={
                      entry.level === 'error' ? 'err' : entry.level === 'warn' ? 'warn' : 'neutral'
                    }
                  >
                    {entry.level}
                  </Badge>
                  <span className="break-all text-slate-700 dark:text-slate-200 flex-1">
                    {entry.text}
                  </span>
                </div>
              ))}
              {filteredConsole.length === 0 && (inspectData?.pageErrors.length || 0) === 0 && (
                <div className="py-12 text-center text-slate-400">暂无符合条件的控制台输出</div>
              )}
            </div>
          )}

          {subTab === 'network' && (
            <div className="space-y-1.5 flex-1 overflow-y-auto max-h-[500px] font-mono text-[11px]">
              {filteredRequests.map((req) => (
                <div
                  key={req.requestId}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Network className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="font-semibold text-indigo-500 shrink-0">{req.method}</span>
                    <Badge
                      tone={req.failed ? 'err' : req.status && req.status < 300 ? 'ok' : 'neutral'}
                    >
                      {req.status ?? (req.failed ? 'FAIL' : 'PENDING')}
                    </Badge>
                    <span className="truncate text-slate-700 dark:text-slate-200" title={req.url}>
                      {req.url}
                    </span>
                  </div>
                  <span className="shrink-0 text-slate-400">
                    {req.durationMs !== undefined ? `${req.durationMs}ms` : ''}
                  </span>
                </div>
              ))}
              {filteredRequests.length === 0 && (
                <div className="py-12 text-center text-slate-400">暂无符合条件的网络请求记录</div>
              )}
            </div>
          )}

          {subTab === 'interact' && (
            <div className="space-y-3 text-xs">
              <div className="grid gap-2 sm:grid-cols-3">
                <Select
                  value={interactAction}
                  onChange={(v) =>
                    setInteractAction(
                      v as 'click' | 'fill' | 'scroll' | 'press' | 'wait_for_selector',
                    )
                  }
                  ariaLabel="选择页面动作"
                  options={[
                    { value: 'click', label: '点击 (click)' },
                    { value: 'fill', label: '输入 (fill)' },
                    { value: 'scroll', label: '滚动 (scroll)' },
                    { value: 'press', label: '按键 (press)' },
                    { value: 'wait_for_selector', label: '等待元素' },
                  ]}
                />
                <input
                  type="text"
                  value={selector}
                  onChange={(e) => setSelector(e.target.value)}
                  placeholder="CSS 选择器（如 button[type=submit]）"
                  className={`${inputCls} font-mono`}
                />
                <input
                  type="text"
                  value={actionValue}
                  onChange={(e) => setActionValue(e.target.value)}
                  placeholder="文本 / 输入值 / 滚动像素 / 按键名"
                  className={`${inputCls} font-mono`}
                />
              </div>
              <button
                type="button"
                onClick={() => void handleInteract()}
                disabled={busy !== null}
                className={btnPrimary}
              >
                <MousePointerClick className="h-3.5 w-3.5" />
                <span>执行动作并刷新截图</span>
              </button>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Terminal className="h-3.5 w-3.5 text-indigo-500" />
                    页面 JS 控制台求值
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleEvaluate()}
                    disabled={busy !== null}
                    className={btnSecondary}
                  >
                    运行 JS
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={evalExpr}
                  onChange={(e) => setEvalExpr(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
                <pre className="h-36 overflow-auto rounded-xl bg-slate-950 p-2.5 font-mono text-[11px] text-slate-200 whitespace-pre-wrap">
                  {evalResult || '执行后的 JS 返回结果将显示在这里。'}
                </pre>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
