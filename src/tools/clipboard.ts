import { spawn } from 'node:child_process';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveExecutable, type ConfigStore } from '../config.js';
import { runProcess } from '../utils/exec.js';
import { assertFeatureEnabled, formatErrorResult, formatJsonResult } from '../utils/security.js';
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
}
