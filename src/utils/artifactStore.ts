import { randomBytes } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export interface ArtifactEntry {
  token: string;
  filePath: string;
  fileName: string;
  mimeType: string;
  bytes: number;
  disposition: 'inline' | 'attachment';
  downloads: number;
  maxDownloads: number;
  createdAt: string;
  expiresAtMs: number;
}

export interface RegisteredArtifactInfo {
  token: string;
  fileName: string;
  filePath: string;
  mimeType: string;
  bytes: number;
  expiresAt: string;
  localUrl: string;
  publicUrl: string | null;
  url: string;
  downloadUrl: string;
  markdownLink: string;
  markdownImage?: string;
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.tsx': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.zip': 'application/zip',
  '.tar': 'application/x-tar',
  '.gz': 'application/gzip',
};

const MAX_ENTRIES = 200;
const DEFAULT_TTL_MINUTES = 10;
const DEFAULT_MAX_DOWNLOADS = 10;

export function getMimeTypeForFile(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function isImageMimeType(mimeType: string): boolean {
  return mimeType.toLowerCase().startsWith('image/');
}

export function getDefaultScreenshotsDir(): string {
  const dir = path.join(os.homedir(), '.local-system-mcp', 'screenshots');
  fsSync.mkdirSync(dir, { recursive: true });
  return dir;
}

let resolveLocalBaseUrl: () => string = () => 'http://127.0.0.1:3000';
let resolvePublicBaseUrl: () => string | null = () => null;

export function setArtifactLocalBaseResolver(fn: () => string): void {
  resolveLocalBaseUrl = fn;
}

export function setArtifactPublicBaseResolver(fn: () => string | null): void {
  resolvePublicBaseUrl = fn;
}

class ArtifactStore {
  private readonly entries = new Map<string, ArtifactEntry>();

  private prune(): void {
    const now = Date.now();
    for (const [token, entry] of this.entries.entries()) {
      if (entry.expiresAtMs <= now) {
        this.entries.delete(token);
      }
    }
    while (this.entries.size > MAX_ENTRIES) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      this.entries.delete(oldestKey);
    }
  }

  async registerFile(
    filePath: string,
    opts?: {
      fileName?: string;
      mimeType?: string;
      disposition?: 'inline' | 'attachment';
      ttlMinutes?: number;
      maxDownloads?: number;
    },
  ): Promise<RegisteredArtifactInfo> {
    this.prune();

    const resolvedPath = path.resolve(filePath);
    const stat = await fs.stat(resolvedPath);
    if (!stat.isFile()) {
      throw new Error(`Artifact target is not a regular file: ${resolvedPath}`);
    }

    const fileName = opts?.fileName?.trim() || path.basename(resolvedPath);
    const mimeType = opts?.mimeType?.trim() || getMimeTypeForFile(resolvedPath);
    const disposition = opts?.disposition ?? (isImageMimeType(mimeType) ? 'inline' : 'attachment');
    const ttlMinutes = Math.max(1, Math.min(60, opts?.ttlMinutes ?? DEFAULT_TTL_MINUTES));
    const maxDownloads = Math.max(1, Math.min(100, opts?.maxDownloads ?? DEFAULT_MAX_DOWNLOADS));
    const token = randomBytes(24).toString('hex');
    const expiresAtMs = Date.now() + ttlMinutes * 60_000;

    const entry: ArtifactEntry = {
      token,
      filePath: resolvedPath,
      fileName,
      mimeType,
      bytes: stat.size,
      disposition,
      downloads: 0,
      maxDownloads,
      createdAt: new Date().toISOString(),
      expiresAtMs,
    };
    this.entries.set(token, entry);

    const encodedName = encodeURIComponent(fileName);
    const relPath = `/artifacts/${token}/${encodedName}`;
    const localBase = resolveLocalBaseUrl().replace(/\/+$/, '');
    const publicBaseRaw = resolvePublicBaseUrl();
    const publicBase = publicBaseRaw ? publicBaseRaw.replace(/\/+$/, '') : null;

    const localUrl = `${localBase}${relPath}`;
    const publicUrl = publicBase ? `${publicBase}${relPath}` : null;
    const preferredUrl = publicUrl || localUrl;
    const downloadUrl = `${preferredUrl}?download=1`;

    return {
      token,
      fileName,
      filePath: resolvedPath,
      mimeType,
      bytes: stat.size,
      expiresAt: new Date(expiresAtMs).toISOString(),
      localUrl,
      publicUrl,
      url: preferredUrl,
      downloadUrl,
      markdownLink: `[${fileName}](${preferredUrl})`,
      ...(isImageMimeType(mimeType) ? { markdownImage: `![${fileName}](${preferredUrl})` } : {}),
    };
  }

  resolve(token: string): ArtifactEntry | null {
    const entry = this.entries.get(token);
    if (!entry) return null;
    if (entry.expiresAtMs <= Date.now() || entry.downloads >= entry.maxDownloads) {
      this.entries.delete(token);
      return null;
    }
    return entry;
  }

  consume(token: string): ArtifactEntry | null {
    const entry = this.resolve(token);
    if (!entry) return null;
    entry.downloads += 1;
    if (entry.downloads >= entry.maxDownloads) {
      this.entries.delete(token);
    }
    return entry;
  }

  revokeAll(): number {
    const count = this.entries.size;
    this.entries.clear();
    return count;
  }

  listActive(): Array<Omit<ArtifactEntry, 'expiresAtMs'> & { expiresAt: string }> {
    this.prune();
    return Array.from(this.entries.values()).map(({ expiresAtMs, ...rest }) => ({
      ...rest,
      expiresAt: new Date(expiresAtMs).toISOString(),
    }));
  }
}

export const artifactStore = new ArtifactStore();
