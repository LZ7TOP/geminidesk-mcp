import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ConfigStore } from '../config.js';
import { browserManager } from '../utils/browserManager.js';
import {
  assertFeatureEnabled,
  formatErrorResult,
  formatJsonResult,
  resolveAuthorizedPath,
} from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

export function registerBrowserTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  const ensureEnabled = () => {
    const cfg = configStore.get();
    assertFeatureEnabled(cfg.browser.enabled, 'browser');
    return cfg;
  };

  registry.register(
    server,
    {
      name: 'browser_status',
      title: 'Browser Status',
      description:
        '探测本机可用的 Chrome / Edge / Chromium 浏览器，并查看当前托管或连接的浏览器会话、打开的标签页、视口大小及错误统计。',
      category: 'browser',
      auditCategory: 'read',
      inputSchema: {},
    },
    async () => {
      try {
        const cfg = ensureEnabled();
        const status = await browserManager.getStatus(cfg.browser.executablePath);
        return formatJsonResult(status);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'browser_open',
      title: 'Open URL in Browser',
      description:
        '启动或连接本机 Chrome/Edge（基于零依赖 CDP 协议）并打开指定网址，支持无头模式、连接已有调试端口、新建标签页及指定视口尺寸。',
      category: 'browser',
      auditCategory: 'write',
      inputSchema: {
        url: z
          .string()
          .min(1)
          .describe(
            '目标网页 URL（支持 http://、https:// 或 about:blank，如 http://127.0.0.1:3000）',
          ),
        headless: z.boolean().optional().describe('是否以无头模式运行（默认读取配置 true）'),
        cdpUrl: z
          .string()
          .optional()
          .describe('可选：连接已开启远程调试的浏览器地址，如 http://127.0.0.1:9222'),
        width: z.number().int().min(320).max(3840).optional().describe('视口宽度（默认 1440）'),
        height: z.number().int().min(240).max(2160).optional().describe('视口高度（默认 900）'),
        waitAfterMs: z
          .number()
          .int()
          .min(100)
          .max(10_000)
          .optional()
          .default(800)
          .describe('页面加载完成后额外等待渲染的毫秒数（默认 800）'),
        newTab: z.boolean().optional().default(false).describe('是否新建标签页打开'),
        clearLogs: z
          .boolean()
          .optional()
          .default(true)
          .describe('打开前是否清空此前累计的控制台与网络日志'),
      },
    },
    async ({ url, headless, cdpUrl, width, height, waitAfterMs, newTab, clearLogs }) => {
      try {
        const cfg = ensureEnabled();
        const res = await browserManager.openUrl({
          url,
          executablePath: cfg.browser.executablePath,
          headless: headless ?? cfg.browser.headless,
          cdpUrl: cdpUrl ?? cfg.browser.cdpUrl,
          width: width ?? cfg.browser.defaultViewportWidth,
          height: height ?? cfg.browser.defaultViewportHeight,
          waitAfterMs,
          newTab,
          clearLogs,
          timeoutMs: cfg.browser.defaultTimeoutMs,
        });
        return formatJsonResult(res);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'browser_inspect',
      title: 'Inspect Running Web Project',
      description:
        '一键检查浏览器中运行项目的健康状况：抓取页面标题、可见文本、标题结构、Vite/Webpack/Next 错误浮层、损坏图片、控制台错误、未捕获 JS 异常与失败/4xx/5xx 网络请求；可选附带实时截图。',
      category: 'browser',
      auditCategory: 'read',
      inputSchema: {
        url: z.string().optional().describe('可选：先导航到此 URL 再检查；留空则检查当前活动页面'),
        includeScreenshot: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否在结果中同时附带当前页面的 PNG 截图内容块'),
        includeHtml: z.boolean().optional().default(false).describe('是否附带页面 HTML 片段'),
        maxTextLength: z
          .number()
          .int()
          .min(500)
          .max(20_000)
          .optional()
          .default(4000)
          .describe('返回页面可见文本的最大字符数'),
      },
    },
    async ({ url, includeScreenshot, includeHtml, maxTextLength }) => {
      try {
        const cfg = ensureEnabled();
        const report = await browserManager.inspectPage({
          url,
          executablePath: cfg.browser.executablePath,
          headless: cfg.browser.headless,
          cdpUrl: cfg.browser.cdpUrl,
          includeHtml,
          maxTextLength,
        });
        if (!includeScreenshot) {
          return formatJsonResult(report);
        }
        const shot = await browserManager.screenshot({ format: 'png' });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  ...report,
                  screenshot: {
                    mimeType: shot.mimeType,
                    bytes: shot.bytes,
                    width: shot.width,
                    height: shot.height,
                  },
                },
                null,
                2,
              ),
            },
            {
              type: 'image',
              data: shot.base64,
              mimeType: shot.mimeType,
            },
          ],
        };
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'browser_screenshot',
      title: 'Capture Browser Screenshot',
      description:
        '对当前浏览器页面（或指定 URL）进行截图，支持全页截图（fullPage）、指定 CSS 元素截图及保存到本地文件，并在返回值中附带可直接查看的图像内容块。',
      category: 'browser',
      auditCategory: 'read',
      inputSchema: {
        url: z.string().optional().describe('可选：先打开该 URL 再截图；留空则截取当前页面'),
        fullPage: z.boolean().optional().default(false).describe('是否截取完整可滚动长页面'),
        selector: z.string().optional().describe('可选：仅截取匹配该 CSS 选择器的区域'),
        format: z
          .enum(['png', 'jpeg', 'webp'])
          .optional()
          .default('png')
          .describe('图片格式（png / jpeg / webp）'),
        quality: z
          .number()
          .int()
          .min(10)
          .max(100)
          .optional()
          .default(85)
          .describe('jpeg / webp 压缩质量（10-100）'),
        savePath: z
          .string()
          .optional()
          .describe('可选：将截图同步保存到本地路径（受 allowedRoots 安全策略校验）'),
      },
    },
    async ({ url, fullPage, selector, format, quality, savePath }) => {
      try {
        const cfg = ensureEnabled();
        const resolvedSavePath = savePath?.trim()
          ? await resolveAuthorizedPath(savePath.trim(), cfg)
          : undefined;
        const shot = await browserManager.screenshot({
          url,
          executablePath: cfg.browser.executablePath,
          headless: cfg.browser.headless,
          cdpUrl: cfg.browser.cdpUrl,
          fullPage,
          selector,
          format,
          quality,
          savePath: resolvedSavePath,
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  url: shot.url,
                  title: shot.title,
                  mimeType: shot.mimeType,
                  bytes: shot.bytes,
                  width: shot.width,
                  height: shot.height,
                  fullPage: shot.fullPage,
                  ...(shot.selector ? { selector: shot.selector } : {}),
                  ...(shot.savedPath ? { savedPath: shot.savedPath } : {}),
                },
                null,
                2,
              ),
            },
            {
              type: 'image',
              data: shot.base64,
              mimeType: shot.mimeType,
            },
          ],
        };
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'browser_interact',
      title: 'Interact With Browser Page',
      description:
        '控制当前浏览器页面执行点击、表单输入（兼容 React/Vue 受控组件）、键盘按键、下拉选择、悬停、滚动或等待选择器出现。',
      category: 'browser',
      auditCategory: 'write',
      inputSchema: {
        action: z
          .enum([
            'click',
            'fill',
            'type',
            'press',
            'hover',
            'scroll',
            'select',
            'wait_for_selector',
          ])
          .describe('要执行的页面交互动作'),
        selector: z.string().optional().describe('目标元素的 CSS 选择器'),
        text: z
          .string()
          .optional()
          .describe('click/hover 时可按可见文本匹配，或 type/fill 的输入文本'),
        value: z.string().optional().describe('fill / select 要填入的值'),
        key: z.string().optional().describe('press 动作的按键名称（如 Enter、Escape、Tab）'),
        x: z.number().optional().describe('click/hover 指定横坐标（像素）'),
        y: z.number().optional().describe('click/hover 指定纵坐标（像素）'),
        deltaY: z.number().optional().describe('scroll 动作的垂直滚动像素（默认 600）'),
        timeoutMs: z.number().int().min(500).max(30_000).optional().describe('等待超时毫秒数'),
      },
    },
    async (args) => {
      try {
        ensureEnabled();
        const result = await browserManager.interact(args);
        return formatJsonResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'browser_evaluate',
      title: 'Evaluate JS in Browser Page',
      description: '在当前活动浏览器页面上下文中执行一段 JavaScript 表达式并序列化返回执行结果。',
      category: 'browser',
      auditCategory: 'exec',
      inputSchema: {
        expression: z.string().min(1).describe('要执行的 JavaScript 表达式或 IIFE'),
        awaitPromise: z
          .boolean()
          .optional()
          .default(true)
          .describe('当表达式返回 Promise 时是否自动 await 结果'),
      },
    },
    async ({ expression, awaitPromise }) => {
      try {
        ensureEnabled();
        const res = await browserManager.evaluate({ expression, awaitPromise });
        return formatJsonResult(res);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'browser_console_logs',
      title: 'Get Browser Console Logs',
      description:
        '获取浏览器捕获的 Console 日志（log/info/warn/error）及未捕获的 JS 页面异常堆栈。',
      category: 'browser',
      auditCategory: 'read',
      inputSchema: {
        onlyErrors: z.boolean().optional().default(false).describe('是否仅返回 error 级别日志'),
        level: z
          .enum(['all', 'log', 'info', 'warn', 'error', 'debug'])
          .optional()
          .default('all')
          .describe('按日志级别过滤'),
        limit: z.number().int().min(1).max(300).optional().default(100).describe('最大返回条数'),
        clear: z.boolean().optional().default(false).describe('读取后是否清空缓冲区'),
      },
    },
    async ({ onlyErrors, level, limit, clear }) => {
      try {
        ensureEnabled();
        const res = browserManager.getConsoleLogs({ onlyErrors, level, limit, clear });
        return formatJsonResult(res);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'browser_network_requests',
      title: 'Get Browser Network Requests',
      description: '获取页面运行期间发出的网络请求列表、状态码、耗时及失败/4xx/5xx 请求诊断信息。',
      category: 'browser',
      auditCategory: 'read',
      inputSchema: {
        onlyErrors: z
          .boolean()
          .optional()
          .default(false)
          .describe('是否仅返回加载失败或状态码 >= 400 的请求'),
        urlContains: z.string().optional().describe('按 URL 关键字过滤'),
        limit: z.number().int().min(1).max(300).optional().default(100).describe('最大返回条数'),
        clear: z.boolean().optional().default(false).describe('读取后是否清空网络请求记录'),
      },
    },
    async ({ onlyErrors, urlContains, limit, clear }) => {
      try {
        ensureEnabled();
        const res = browserManager.getNetworkRequests({ onlyErrors, urlContains, limit, clear });
        return formatJsonResult(res);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'browser_close',
      title: 'Close Browser or Tab',
      description: '关闭指定浏览器标签页，或彻底退出当前托管浏览器实例并释放后台进程与临时目录。',
      category: 'browser',
      auditCategory: 'control',
      inputSchema: {
        targetId: z
          .string()
          .optional()
          .describe('可选：仅关闭指定标签页 ID；留空则关闭整个托管浏览器'),
      },
    },
    async ({ targetId }) => {
      try {
        ensureEnabled();
        const res = await browserManager.close(targetId);
        return formatJsonResult(res);
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
