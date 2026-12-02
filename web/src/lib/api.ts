const TOKEN_STORAGE_KEY = 'mcp_auth_token';

export function getStoredToken(): string {
  try {
    const local = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (local) return local;
    const legacy = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (legacy) {
      localStorage.setItem(TOKEN_STORAGE_KEY, legacy);
      return legacy;
    }
    return '';
  } catch {
    try {
      return sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  }
}

export function setStoredToken(token: string): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400,
    public readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

let unauthorizedHandler: (() => void) | null = null;
let consoleLockedHandler: (() => void) | null = null;
export function registerUnauthorizedHandler(fn: () => void): void {
  unauthorizedHandler = fn;
}
export function registerConsoleLockedHandler(fn: () => void): void {
  consoleLockedHandler = fn;
}

export async function apiFetch<T = Record<string, unknown>>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers || {});
  const token = getStoredToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    let payload: { consoleLocked?: boolean; error?: string } | null = null;
    try {
      payload = (await res.json()) as { consoleLocked?: boolean; error?: string };
    } catch {
      payload = null;
    }
    if (payload?.consoleLocked) {
      consoleLockedHandler?.();
      throw new ApiError(payload.error || '控制台已锁定，请先通过安全验证', 401, payload);
    }
    unauthorizedHandler?.();
    throw new ApiError(payload?.error || '需要 Bearer Token 鉴权', 401, payload ?? undefined);
  }

  const data = (await res.json()) as { ok?: boolean; error?: string } & T;
  if (!res.ok || data.ok === false) {
    throw new ApiError(
      data.error || `请求失败 (${res.status})`,
      res.status,
      data as Record<string, unknown>,
    );
  }
  return data;
}

export async function callTool<T = Record<string, unknown>>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const res = await apiFetch<{ ok: true; data: T }>(`/api/tools/${encodeURIComponent(name)}`, {
    method: 'POST',
    body: JSON.stringify(args),
  });
  return res.data;
}

export async function consumeSseStream(
  url: string,
  options: RequestInit = {},
  onEvent: (event: string, data: unknown) => void,
): Promise<void> {
  const headers = new Headers(options.headers || {});
  const token = getStoredToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    unauthorizedHandler?.();
    throw new ApiError('需要 Bearer Token 鉴权', 401);
  }
  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const payload = (await res.json()) as { error?: string };
      if (payload.error) message = payload.error;
    } catch {
      // keep fallback
    }
    throw new ApiError(message, res.status);
  }
  if (!res.body) {
    throw new Error('当前浏览器不支持流式响应');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchFrame = (rawFrame: string) => {
    const lines = rawFrame.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    let parsed: unknown = rawData;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      // plain string
    }
    onEvent(eventName, parsed);
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      if (frame.trim()) dispatchFrame(frame);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) dispatchFrame(buffer);
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const marker = 'base64,';
      const idx = result.indexOf(marker);
      resolve(idx >= 0 ? result.slice(idx + marker.length) : '');
    };
    reader.onerror = () => reject(reader.error ?? new Error(`读取文件失败: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function confirmDangerous(requireConfirm: boolean | undefined, message: string): boolean {
  if (!requireConfirm) return true;
  return window.confirm(message);
}

export function formatBytes(bytes: number | undefined | null): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '-';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(1)} ${units[idx]}`;
}

export function formatUptime(seconds: number | undefined | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '-';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}天 ${hours}小时`;
  if (hours > 0) return `${hours}小时 ${mins}分`;
  return `${mins}分钟`;
}

export async function authorizedDownload(url: string, fallbackName: string): Promise<void> {
  const headers: Record<string, string> = {};
  const token = getStoredToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, { headers });
  if (res.status === 401) {
    unauthorizedHandler?.();
    throw new ApiError('需要 Bearer Token 鉴权', 401);
  }
  if (!res.ok) {
    throw new ApiError(`下载失败 (${res.status})`, res.status);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
