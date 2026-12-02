import dns from 'node:dns/promises';
import net from 'node:net';
import os from 'node:os';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ConfigStore } from '../config.js';
import { assertFeatureEnabled, formatErrorResult, formatJsonResult } from '../utils/security.js';
import type { ToolRegistry } from '../utils/toolRegistry.js';

export function registerNetworkTools(
  server: McpServer,
  registry: ToolRegistry,
  configStore: ConfigStore,
): void {
  registry.register(
    server,
    {
      name: 'net_http_request',
      title: 'Send HTTP/HTTPS Request',
      description:
        '从本机发起 HTTP/HTTPS 请求（支持 GET/POST/PUT/PATCH/DELETE/HEAD、自定义请求头与请求体），用于调试本地服务或远端 API。',
      category: 'network',
      auditCategory: 'exec',
      inputSchema: {
        url: z.string().min(1).describe('目标 URL（须以 http:// 或 https:// 开头）'),
        method: z
          .enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])
          .optional()
          .default('GET')
          .describe('HTTP 请求方法'),
        headers: z.record(z.string()).optional().describe('可选请求头键值对'),
        body: z.string().optional().describe('可选请求体字符串（JSON 或文本）'),
        timeoutMs: z
          .number()
          .int()
          .min(500)
          .max(60_000)
          .optional()
          .default(15_000)
          .describe('请求超时时间（毫秒）'),
        maxResponseBytes: z
          .number()
          .int()
          .min(1024)
          .max(2 * 1024 * 1024)
          .optional()
          .default(262_144)
          .describe('响应体最大读取字节数'),
      },
    },
    async ({ url, method, headers, body, timeoutMs, maxResponseBytes }) => {
      const startedAt = Date.now();
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.network.enabled, 'network');

        const parsedUrl = new URL(url.trim());
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          throw new Error('Only http:// and https:// protocols are supported.');
        }

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          const resp = await fetch(parsedUrl, {
            method,
            headers,
            body: method === 'GET' || method === 'HEAD' ? undefined : body,
            signal: ctrl.signal,
          });
          const buf = Buffer.from(await resp.arrayBuffer());
          const truncated = buf.length > maxResponseBytes;
          const sliced = truncated ? buf.subarray(0, maxResponseBytes) : buf;
          const respHeaders: Record<string, string> = {};
          resp.headers.forEach((v, k) => {
            respHeaders[k] = v;
          });

          return formatJsonResult({
            url: resp.url || parsedUrl.toString(),
            method,
            status: resp.status,
            statusText: resp.statusText,
            ok: resp.ok,
            durationMs: Date.now() - startedAt,
            headers: respHeaders,
            byteLength: buf.length,
            truncated,
            body: sliced.toString('utf8'),
          });
        } finally {
          clearTimeout(timer);
        }
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'net_check_port',
      title: 'Check TCP Port Reachability',
      description: '探测本机或指定主机的 TCP 端口是否连通开放，并测量建连延迟（毫秒）。',
      category: 'network',
      auditCategory: 'read',
      inputSchema: {
        host: z.string().min(1).optional().default('127.0.0.1').describe('目标主机或 IP'),
        port: z.number().int().min(1).max(65535).describe('目标 TCP 端口号'),
        timeoutMs: z
          .number()
          .int()
          .min(200)
          .max(30_000)
          .optional()
          .default(3000)
          .describe('连接超时时间（毫秒）'),
      },
    },
    async ({ host, port, timeoutMs }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.network.enabled, 'network');

        const startedAt = Date.now();
        const result = await new Promise<{
          reachable: boolean;
          latencyMs: number;
          error?: string;
        }>((resolve) => {
          const socket = new net.Socket();
          let settled = false;
          const finish = (reachable: boolean, error?: string) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            resolve({ reachable, latencyMs: Date.now() - startedAt, error });
          };
          socket.setTimeout(timeoutMs);
          socket.once('connect', () => finish(true));
          socket.once('timeout', () => finish(false, `Connection timed out (${timeoutMs}ms)`));
          socket.once('error', (err) => finish(false, err.message));
          socket.connect(port, host.trim());
        });

        return formatJsonResult({
          host: host.trim(),
          port,
          ...result,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'net_dns_lookup',
      title: 'DNS Record Lookup',
      description: '查询指定域名的 DNS 解析记录（支持 A、AAAA、CNAME、MX、TXT、NS、SRV）。',
      category: 'network',
      auditCategory: 'read',
      inputSchema: {
        hostname: z.string().min(1).describe('要查询的主机名或域名'),
        recordType: z
          .enum(['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV'])
          .optional()
          .default('A')
          .describe('DNS 记录类型'),
      },
    },
    async ({ hostname, recordType }) => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.network.enabled, 'network');

        const host = hostname.trim();
        let records: unknown;
        if (recordType === 'A' && (host === 'localhost' || net.isIP(host))) {
          const res = await dns.lookup(host, { all: true });
          records = res;
        } else {
          switch (recordType) {
            case 'A':
              records = await dns
                .resolve4(host)
                .catch(async () => dns.lookup(host, { family: 4, all: true }));
              break;
            case 'AAAA':
              records = await dns
                .resolve6(host)
                .catch(async () => dns.lookup(host, { family: 6, all: true }));
              break;
            case 'CNAME':
              records = await dns.resolveCname(host);
              break;
            case 'MX':
              records = await dns.resolveMx(host);
              break;
            case 'TXT':
              records = await dns.resolveTxt(host);
              break;
            case 'NS':
              records = await dns.resolveNs(host);
              break;
            case 'SRV':
              records = await dns.resolveSrv(host);
              break;
          }
        }

        return formatJsonResult({
          hostname: host,
          recordType,
          records,
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );

  registry.register(
    server,
    {
      name: 'net_interfaces',
      title: 'List Local Network Interfaces & Proxy Env',
      description: '获取本机全部网卡地址（IPv4/IPv6/MAC）及当前进程的代理环境变量配置。',
      category: 'network',
      auditCategory: 'read',
      inputSchema: {},
    },
    async () => {
      try {
        const config = configStore.get();
        assertFeatureEnabled(config.network.enabled, 'network');

        const raw = os.networkInterfaces();
        const interfaces: Array<{
          name: string;
          family: string;
          address: string;
          netmask: string;
          mac: string;
          internal: boolean;
        }> = [];
        for (const [name, addrs] of Object.entries(raw)) {
          if (!addrs) continue;
          for (const item of addrs) {
            interfaces.push({
              name,
              family: item.family,
              address: item.address,
              netmask: item.netmask,
              mac: item.mac,
              internal: item.internal,
            });
          }
        }

        return formatJsonResult({
          hostname: os.hostname(),
          interfaces,
          proxyEnv: {
            HTTP_PROXY: process.env.HTTP_PROXY || process.env.http_proxy || null,
            HTTPS_PROXY: process.env.HTTPS_PROXY || process.env.https_proxy || null,
            ALL_PROXY: process.env.ALL_PROXY || process.env.all_proxy || null,
            NO_PROXY: process.env.NO_PROXY || process.env.no_proxy || null,
          },
        });
      } catch (error) {
        return formatErrorResult(error);
      }
    },
  );
}
