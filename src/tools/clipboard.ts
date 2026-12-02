import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveExecutable, type ConfigStore } from '../config.js';
import { artifactStore, getDefaultScreenshotsDir } from '../utils/artifactStore.js';
import { runProcess } from '../utils/exec.js';
import {
  assertFeatureEnabled,
  formatErrorResult,
  formatJsonResult,
  resolveAuthorizedPath,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

function writeTextViaStdin(
  file: string,
  args: string[],
  text: string,
  timeoutMs = 8000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Process timed out (${timeoutMs}ms)`));
    }, timeoutMs);
    child.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `${file} exited with ${code}`));
    });
    child.stdin.write(text, 'utf8');
    child.stdin.end();
  });
}

export function registerClipboardTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'clipboard_read',
      title: 'Read System Clipboard Text',
      description: '读取本机系统剪贴板中的文本内容（跨平台支持 Windows / macOS / Linux）。',
      category: 'clipboard',
      auditCategory: 'read',
      inputSchema: {
        maxChars: z
          .number()
          .int()
          .min(100)
          .max(500_000)
          .optional()
          .default(50_000)
          .describe('最多返回字符数'),
      },
    },
    async ({ maxChars }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.clipboard.enabled, 'clipboard');

        let rawText = '';
        if (process.platform === 'win32') {
          const ps =
            '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $t = Get-Clipboard -Raw; if ($null -ne $t) { [Console]::Out.Write($t) }';
          const res = await runProcess(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', ps],
            { timeoutMs: 8000, maxOutputBytes: 2 * 1024 * 1024 },
          );
          if (res.exitCode !== 0) {
            throw new Error(res.stderr.trim() || `Get-Clipboard failed (${res.exitCode})`);
          }
          rawText = res.stdout;
        } else if (process.platform === 'darwin') {
          const res = await runProcess('pbpaste', [], {
            timeoutMs: 5000,
            maxOutputBytes: 2 * 1024 * 1024,
          });
          if (res.exitCode !== 0) {
            throw new Error(res.stderr.trim() || `pbpaste failed (${res.exitCode})`);
          }
          rawText = res.stdout;
        } else {
          const wl = resolveExecutable('wl-paste');
          const xclip = resolveExecutable('xclip');
          const xsel = resolveExecutable('xsel');
          const res =
            wl !== 'wl-paste'
              ? await runProcess(wl, ['--no-newline'], {
                  timeoutMs: 5000,
                  maxOutputBytes: 2 * 1024 * 1024,
                })
              : xclip !== 'xclip'
                ? await runProcess(xclip, ['-o', '-selection', 'clipboard'], {
                    timeoutMs: 5000,
                    maxOutputBytes: 2 * 1024 * 1024,
                  })
                : await runProcess(xsel, ['-ob'], {
                    timeoutMs: 5000,
                    maxOutputBytes: 2 * 1024 * 1024,
                  });
          if (res.exitCode !== 0) {
            throw new Error(
              res.stderr.trim() || 'No clipboard reader (wl-paste/xclip/xsel) succeeded.',
            );
          }
          rawText = res.stdout;
        }

        const truncated = rawText.length > maxChars;
        return formatJsonResult({
          length: rawText.length,
          truncated,
          text: truncated ? rawText.slice(0, maxChars) : rawText,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'clipboard_write',
      title: 'Write Text to System Clipboard',
      description: '将指定文本写入本机系统剪贴板（支持多行文本与中文 UTF-8 字符）。',
      category: 'clipboard',
      auditCategory: 'write',
      inputSchema: {
        text: z.string().describe('要写入剪贴板的文本内容'),
      },
    },
    async ({ text }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.clipboard.enabled, 'clipboard');

        if (process.platform === 'win32') {
          const b64 = Buffer.from(text, 'utf8').toString('base64');
          const ps = `$bytes = [Convert]::FromBase64String('${b64}'); $txt = [System.Text.Encoding]::UTF8.GetString($bytes); Set-Clipboard -Value $txt`;
          const res = await runProcess(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', ps],
            { timeoutMs: 8000, maxOutputBytes: 64 * 1024 },
          );
          if (res.exitCode !== 0) {
            throw new Error(res.stderr.trim() || `Set-Clipboard failed (${res.exitCode})`);
          }
        } else if (process.platform === 'darwin') {
          await writeTextViaStdin('pbcopy', [], text);
        } else {
          const wl = resolveExecutable('wl-copy');
          const xclip = resolveExecutable('xclip');
          if (wl !== 'wl-copy') {
            await writeTextViaStdin(wl, [], text);
          } else {
            await writeTextViaStdin(xclip, ['-selection', 'clipboard'], text);
          }
        }

        return formatJsonResult({
          success: true,
          length: text.length,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'desktop_notify',
      title: 'Send Native Desktop Notification',
      description: '向本机桌面发送一条系统原生通知弹窗（支持 Windows 气泡通知、macOS 与 Linux）。',
      category: 'clipboard',
      auditCategory: 'control',
      inputSchema: {
        title: z.string().min(1).max(120).describe('通知标题'),
        message: z.string().min(1).max(500).describe('通知正文内容'),
      },
    },
    async ({ title, message }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.clipboard.enabled, 'clipboard');

        if (process.platform === 'win32') {
          const titleB64 = Buffer.from(title, 'utf8').toString('base64');
          const msgB64 = Buffer.from(message, 'utf8').toString('base64');
          const ps = [
            'Add-Type -AssemblyName System.Windows.Forms;',
            'Add-Type -AssemblyName System.Drawing;',
            `$t = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${titleB64}'));`,
            `$m = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${msgB64}'));`,
            '$n = New-Object System.Windows.Forms.NotifyIcon;',
            '$n.Icon = [System.Drawing.SystemIcons]::Information;',
            '$n.Visible = $true;',
            '$n.ShowBalloonTip(3500, $t, $m, [System.Windows.Forms.ToolTipIcon]::Info);',
            'Start-Sleep -Milliseconds 1200;',
            '$n.Dispose()',
          ].join(' ');
          const res = await runProcess(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', ps],
            { timeoutMs: 10_000, maxOutputBytes: 64 * 1024 },
          );
          if (res.exitCode !== 0) {
            throw new Error(res.stderr.trim() || `Notification failed (${res.exitCode})`);
          }
        } else if (process.platform === 'darwin') {
          const safeTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          const safeMsg = message.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          const res = await runProcess(
            'osascript',
            ['-e', `display notification "${safeMsg}" with title "${safeTitle}"`],
            { timeoutMs: 5000, maxOutputBytes: 16 * 1024 },
          );
          if (res.exitCode !== 0) {
            throw new Error(res.stderr.trim() || `osascript failed (${res.exitCode})`);
          }
        } else {
          const notifySend = resolveExecutable('notify-send');
          const res = await runProcess(notifySend, [title, message], {
            timeoutMs: 5000,
            maxOutputBytes: 16 * 1024,
          });
          if (res.exitCode !== 0) {
            throw new Error(res.stderr.trim() || `notify-send failed (${res.exitCode})`);
          }
        }

        return formatJsonResult({
          success: true,
          title,
          message,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'desktop_screenshot',
      title: 'Capture Desktop or Window Screenshot',
      description:
        '截取当前本机屏幕或指定已打开软件窗口（如普通 Chrome/Edge 浏览器窗口）的真实画面，自动保存文件并生成 HTTP/HTTPS 访问链接与 MCP 图像内容块。',
      category: 'clipboard',
      auditCategory: 'read',
      inputSchema: {
        processName: z
          .string()
          .optional()
          .describe('可选：按进程名匹配要截取的窗口（如 chrome、msedge、Code）'),
        windowTitle: z
          .string()
          .optional()
          .describe('可选：按窗口标题关键字匹配（支持中文模糊匹配）'),
        activeWindow: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否仅截取当前焦点所在的前台窗口'),
        format: z
          .enum(['png', 'jpeg'])
          .optional()
          .default('png')
          .describe('图片格式（png / jpeg）'),
        savePath: z
          .string()
          .optional()
          .describe('可选：自定义保存路径（留空默认保存至 ~/.local-system-mcp/screenshots/）'),
        includeBase64: z
          .boolean()
          .optional()
          .default(true)
          .describe('是否在返回结果中附带原生 base64 image 块'),
      },
    },
    async ({ processName, windowTitle, activeWindow, format, savePath, includeBase64 }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.clipboard.enabled, 'clipboard');

        const ext = format === 'jpeg' ? 'jpg' : 'png';
        const targetFile = savePath?.trim()
          ? await resolveAuthorizedPath(savePath.trim(), config)
          : path.join(getDefaultScreenshotsDir(), `desktop-${Date.now()}.${ext}`);
        await fs.mkdir(path.dirname(targetFile), { recursive: true });

        let width = 0;
        let height = 0;
        let capturedTarget = 'desktop';

        if (process.platform === 'win32') {
          const paramsB64 = Buffer.from(
            JSON.stringify({
              outPath: targetFile,
              processName: (processName || '').replace(/\.exe$/i, '').trim(),
              windowTitle: (windowTitle || '').trim(),
              activeWindow: Boolean(activeWindow),
              format,
            }),
            'utf8',
          ).toString('base64');

          const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$cfg = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${paramsB64}')) | ConvertFrom-Json
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public struct WINRECT { public int Left; public int Top; public int Right; public int Bottom; }
public static class Win32Cap {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out WINRECT rect);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
"@
[Win32Cap]::SetProcessDPIAware() | Out-Null
$hwnd = [IntPtr]::Zero
$targetLabel = 'virtual-screen'
if ($cfg.processName -or $cfg.windowTitle) {
  $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowTitle }
  $matched = $procs | Where-Object {
    $ok = $true
    if ($cfg.processName) {
      $pn = $_.ProcessName
      $ok = $ok -and ($pn -ieq $cfg.processName -or $pn.IndexOf($cfg.processName, [StringComparison]::OrdinalIgnoreCase) -ge 0)
    }
    if ($cfg.windowTitle) {
      $wt = $_.MainWindowTitle
      $ok = $ok -and ($wt.IndexOf($cfg.windowTitle, [StringComparison]::OrdinalIgnoreCase) -ge 0)
    }
    $ok
  } | Select-Object -First 1
  if (-not $matched) {
    [Console]::Error.WriteLine("No visible window matched criteria.")
    exit 2
  }
  $hwnd = $matched.MainWindowHandle
  $targetLabel = "$($matched.ProcessName): $($matched.MainWindowTitle)"
} elseif ($cfg.activeWindow) {
  $hwnd = [Win32Cap]::GetForegroundWindow()
  $targetLabel = 'foreground-window'
}

if ($hwnd -ne [IntPtr]::Zero) {
  if ([Win32Cap]::IsIconic($hwnd)) {
    [Console]::Error.WriteLine("Target window is minimized.")
    exit 3
  }
  $rect = New-Object WINRECT
  [Win32Cap]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
  $x = $rect.Left
  $y = $rect.Top
  $w = $rect.Right - $rect.Left
  $h = $rect.Bottom - $rect.Top
  if ($w -lt 10 -or $h -lt 10) {
    [Console]::Error.WriteLine("Target window has invalid bounds ($w x $h).")
    exit 4
  }
} else {
  $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $x = $vs.Left
  $y = $vs.Top
  $w = $vs.Width
  $h = $vs.Height
}

$bmp = New-Object System.Drawing.Bitmap($w, $h)
$gfx = [System.Drawing.Graphics]::FromImage($bmp)
$gfx.CopyFromScreen($x, $y, 0, 0, (New-Object System.Drawing.Size($w, $h)))
$imgFmt = if ($cfg.format -eq 'jpeg') { [System.Drawing.Imaging.ImageFormat]::Jpeg } else { [System.Drawing.Imaging.ImageFormat]::Png }
$bmp.Save($cfg.outPath, $imgFmt)
$gfx.Dispose()
$bmp.Dispose()
@{ width = $w; height = $h; capturedTarget = $targetLabel } | ConvertTo-Json -Compress
`.trim();

          const encodedPs = Buffer.from(psScript, 'utf16le').toString('base64');
          const res = await runProcess(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodedPs],
            { timeoutMs: 15_000, maxOutputBytes: 64 * 1024 },
          );
          if (res.exitCode !== 0) {
            throw new Error(res.stderr.trim() || `Desktop capture failed (${res.exitCode})`);
          }
          try {
            const parsed = JSON.parse(res.stdout.trim()) as {
              width?: number;
              height?: number;
              capturedTarget?: string;
            };
            width = parsed.width ?? 0;
            height = parsed.height ?? 0;
            capturedTarget = parsed.capturedTarget || capturedTarget;
          } catch {
            // fallback metadata
          }
        } else if (process.platform === 'darwin') {
          const args = activeWindow ? ['-x', '-W', targetFile] : ['-x', targetFile];
          const res = await runProcess('screencapture', args, {
            timeoutMs: 10_000,
            maxOutputBytes: 16 * 1024,
          });
          if (res.exitCode !== 0) {
            throw new Error(res.stderr.trim() || `screencapture failed (${res.exitCode})`);
          }
        } else {
          const scrot = resolveExecutable('scrot');
          const gnomeShot = resolveExecutable('gnome-screenshot');
          const res =
            scrot !== 'scrot'
              ? await runProcess(scrot, [targetFile], {
                  timeoutMs: 10_000,
                  maxOutputBytes: 16 * 1024,
                })
              : await runProcess(gnomeShot, ['-f', targetFile], {
                  timeoutMs: 10_000,
                  maxOutputBytes: 16 * 1024,
                });
          if (res.exitCode !== 0) {
            throw new Error(res.stderr.trim() || 'Desktop screenshot failed on Linux.');
          }
        }

        const buf = await fs.readFile(targetFile);
        const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
        const artifact = await artifactStore.registerFile(targetFile, {
          mimeType,
          disposition: 'inline',
        });

        const payload = {
          capturedTarget,
          mimeType,
          bytes: buf.length,
          ...(width > 0 ? { width, height } : {}),
          savedPath: targetFile,
          localUrl: artifact.localUrl,
          publicUrl: artifact.publicUrl,
          url: artifact.url,
          downloadUrl: artifact.downloadUrl,
          expiresAt: artifact.expiresAt,
          markdownImage: artifact.markdownImage,
        };

        if (!includeBase64) {
          return formatJsonResult(payload);
        }
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(payload, null, 2),
            },
            {
              type: 'image',
              data: buf.toString('base64'),
              mimeType,
            },
          ],
        };
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
