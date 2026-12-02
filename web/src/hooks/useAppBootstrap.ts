import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  apiFetch,
  callTool,
  getStoredToken,
  registerConsoleLockedHandler,
  registerUnauthorizedHandler,
  setStoredToken,
} from '../lib/api';
import type { ConsoleAuthStatus } from '../layouts/ConsoleLockScreen';
import type {
  EnvInfo,
  QuickStartResult,
  QuickStartStep,
  SanitizedConfig,
  ToolDescriptor,
} from '../types';
import type { ToastItem } from '../components/ui';

export function useAppBootstrap(notify: (message: string, tone?: ToastItem['tone']) => void) {
  const [config, setConfig] = useState<SanitizedConfig | null>(null);
  const [tools, setTools] = useState<ToolDescriptor[]>([]);
  const [envInfo, setEnvInfo] = useState<EnvInfo | null>(null);
  const [online, setOnline] = useState(true);
  const [quickBusy, setQuickBusy] = useState<'start' | 'stop' | null>(null);
  const [lastQuickSteps, setLastQuickSteps] = useState<QuickStartStep[]>([]);
  const [authOpen, setAuthOpen] = useState(false);
  const [authInput, setAuthInput] = useState(getStoredToken());
  const [generatingToken, setGeneratingToken] = useState(false);
  const [sseEpoch, setSseEpoch] = useState(0);
  const [consoleStatus, setConsoleStatus] = useState<ConsoleAuthStatus | null>(null);
  const [checkingConsoleAuth, setCheckingConsoleAuth] = useState(true);

  const refreshConsoleStatus = useCallback(async (): Promise<ConsoleAuthStatus | null> => {
    try {
      const status = await apiFetch<{ ok: true } & ConsoleAuthStatus>('/api/console-auth/status');
      setConsoleStatus(status);
      return status;
    } catch {
      return null;
    } finally {
      setCheckingConsoleAuth(false);
    }
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setOnline(false);
      setAuthOpen(true);
    });
    registerConsoleLockedHandler(() => {
      setOnline(false);
      void refreshConsoleStatus();
    });
  }, [refreshConsoleStatus]);

  const bootstrap = useCallback(async () => {
    const status = await refreshConsoleStatus();
    if (status?.locked) {
      setOnline(false);
      return;
    }
    try {
      const [cfgRes, toolsRes] = await Promise.all([
        apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config'),
        apiFetch<{ ok: true; tools: ToolDescriptor[] }>('/api/tools'),
      ]);
      setConfig(cfgRes.config);
      setTools(toolsRes.tools);
      setOnline(true);
      setSseEpoch((n) => n + 1);

      const env = await callTool<EnvInfo>('terminal_env_info', {}).catch(() => null);
      if (env) setEnvInfo(env);
    } catch (err) {
      setOnline(false);
      notify((err as Error).message, 'err');
    }
  }, [notify, refreshConsoleStatus]);

  const lockConsole = useCallback(async () => {
    try {
      await apiFetch('/api/console-auth/logout', { method: 'POST', body: '{}' });
      await refreshConsoleStatus();
      notify('控制台已锁定', 'info');
    } catch (err) {
      notify((err as Error).message, 'err');
    }
  }, [notify, refreshConsoleStatus]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const handleQuickStart = useCallback(async () => {
    setQuickBusy('start');
    try {
      const res = await apiFetch<QuickStartResult>('/api/quick/start', {
        method: 'POST',
        body: '{}',
      });
      if (res.generatedToken) {
        setStoredToken(res.generatedToken);
        setAuthInput(res.generatedToken);
      }
      if (res.config) setConfig(res.config);
      setLastQuickSteps(res.steps || []);
      notify(
        res.cloudGemini?.hasPublicHttps
          ? `全部就绪：${res.cloudGemini.streamableUrl}`
          : '本地 HTTP 与 MCP 自检已就绪',
        'ok',
      );
    } catch (err) {
      if (err instanceof ApiError && err.data) {
        if (typeof err.data.generatedToken === 'string' && err.data.generatedToken) {
          setStoredToken(err.data.generatedToken);
          setAuthInput(err.data.generatedToken);
        }
        if (err.data.config) {
          setConfig(err.data.config as SanitizedConfig);
        }
        if (Array.isArray(err.data.steps)) {
          setLastQuickSteps(err.data.steps as QuickStartStep[]);
        }
      }
      notify((err as Error).message, 'err');
    } finally {
      setQuickBusy(null);
    }
  }, [notify]);

  const handleQuickStop = useCallback(async () => {
    setQuickBusy('stop');
    try {
      const res = await apiFetch<{
        ok: true;
        killedTerminals: number;
        closedSessions: number;
      }>('/api/quick/stop', {
        method: 'POST',
        body: '{}',
      });
      setLastQuickSteps([]);
      notify(
        `已关闭公网隧道，中止终端 ${res.killedTerminals} 个，断开会话 ${res.closedSessions} 个`,
        'ok',
      );
    } catch (err) {
      if (err instanceof ApiError && err.data) {
        if (typeof err.data.generatedToken === 'string' && err.data.generatedToken) {
          setStoredToken(err.data.generatedToken);
          setAuthInput(err.data.generatedToken);
        }
        if (err.data.config) {
          setConfig(err.data.config as SanitizedConfig);
        }
        if (Array.isArray(err.data.steps)) {
          setLastQuickSteps(err.data.steps as QuickStartStep[]);
        }
      }
      notify((err as Error).message, 'err');
    } finally {
      setQuickBusy(null);
    }
  }, [notify]);

  const submitAuth = useCallback(() => {
    setStoredToken(authInput.trim());
    setAuthOpen(false);
    void bootstrap();
  }, [authInput, bootstrap]);

  const generateAndApplyToken = useCallback(async () => {
    setGeneratingToken(true);
    try {
      const res = await apiFetch<{ ok: true; token: string; config: SanitizedConfig }>(
        '/api/auth/generate-token',
        { method: 'POST', body: JSON.stringify({ save: true }) },
      );
      setStoredToken(res.token);
      setAuthInput(res.token);
      setConfig(res.config);
      setAuthOpen(false);
      notify('已一键生成并保存新 Bearer Token，正在重连…', 'ok');
      await bootstrap();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setGeneratingToken(false);
    }
  }, [bootstrap, notify]);

  return {
    config,
    setConfig,
    tools,
    envInfo,
    online,
    quickBusy,
    lastQuickSteps,
    authOpen,
    setAuthOpen,
    authInput,
    setAuthInput,
    generatingToken,
    generateAndApplyToken,
    sseEpoch,
    consoleStatus,
    checkingConsoleAuth,
    refreshConsoleStatus,
    lockConsole,
    bootstrap,
    handleQuickStart,
    handleQuickStop,
    submitAuth,
  };
}
