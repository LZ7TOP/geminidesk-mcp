import type { IncomingMessage } from 'node:http';

const WINDOW_MS = 5 * 60_000;
const MAX_FAILURES = 8;
const LOCKOUT_MS = 15 * 60_000;

interface FailureBucket {
  count: number;
  firstFailedAt: number;
  lockedUntil: number;
}

function normalizeIp(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice('::ffff:'.length);
  }
  return trimmed;
}

export function getClientIp(req: IncomingMessage): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return normalizeIp(cfIp);
  }
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    const first = xff.split(',')[0];
    if (first?.trim()) return normalizeIp(first);
  }
  const xReal = req.headers['x-real-ip'];
  if (typeof xReal === 'string' && xReal.trim()) {
    return normalizeIp(xReal);
  }
  return normalizeIp(req.socket?.remoteAddress || 'unknown');
}

export function isIpAllowed(clientIp: string, allowedIps: string[], isLoopback: boolean): boolean {
  if (isLoopback) return true;
  if (!allowedIps || allowedIps.length === 0) return true;
  const normalizedClient = normalizeIp(clientIp).toLowerCase();
  for (const rawRule of allowedIps) {
    const rule = normalizeIp(rawRule).toLowerCase();
    if (!rule) continue;
    if (rule === '*' || rule === normalizedClient) return true;
    if (rule.endsWith('*') && normalizedClient.startsWith(rule.slice(0, -1))) return true;
    if (rule.endsWith('.') && normalizedClient.startsWith(rule)) return true;
  }
  return false;
}

class AuthRateLimiter {
  private readonly buckets = new Map<string, FailureBucket>();

  private prune(): void {
    const now = Date.now();
    for (const [ip, b] of this.buckets.entries()) {
      if (b.lockedUntil > 0 && b.lockedUntil <= now) {
        this.buckets.delete(ip);
      } else if (b.lockedUntil === 0 && now - b.firstFailedAt > WINDOW_MS) {
        this.buckets.delete(ip);
      }
    }
  }

  checkLocked(ip: string): { locked: boolean; retryAfterSec: number } {
    this.prune();
    const b = this.buckets.get(ip);
    if (!b || b.lockedUntil <= Date.now()) {
      return { locked: false, retryAfterSec: 0 };
    }
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((b.lockedUntil - Date.now()) / 1000)),
    };
  }

  recordFailure(ip: string): { locked: boolean; remainingAttempts: number; retryAfterSec: number } {
    this.prune();
    const now = Date.now();
    let b = this.buckets.get(ip);
    if (!b || (b.lockedUntil === 0 && now - b.firstFailedAt > WINDOW_MS)) {
      b = { count: 0, firstFailedAt: now, lockedUntil: 0 };
      this.buckets.set(ip, b);
    }
    if (b.lockedUntil > now) {
      return {
        locked: true,
        remainingAttempts: 0,
        retryAfterSec: Math.max(1, Math.ceil((b.lockedUntil - now) / 1000)),
      };
    }
    b.count += 1;
    if (b.count >= MAX_FAILURES) {
      b.lockedUntil = now + LOCKOUT_MS;
      return {
        locked: true,
        remainingAttempts: 0,
        retryAfterSec: Math.ceil(LOCKOUT_MS / 1000),
      };
    }
    return {
      locked: false,
      remainingAttempts: Math.max(0, MAX_FAILURES - b.count),
      retryAfterSec: 0,
    };
  }

  recordSuccess(ip: string): void {
    this.buckets.delete(ip);
  }

  getStatus(): {
    lockedIps: Array<{ ip: string; retryAfterSec: number }>;
    trackedCount: number;
  } {
    this.prune();
    const now = Date.now();
    const lockedIps: Array<{ ip: string; retryAfterSec: number }> = [];
    for (const [ip, b] of this.buckets.entries()) {
      if (b.lockedUntil > now) {
        lockedIps.push({
          ip,
          retryAfterSec: Math.max(1, Math.ceil((b.lockedUntil - now) / 1000)),
        });
      }
    }
    return { lockedIps, trackedCount: this.buckets.size };
  }

  clearAll(): void {
    this.buckets.clear();
  }
}

export const authRateLimiter = new AuthRateLimiter();
