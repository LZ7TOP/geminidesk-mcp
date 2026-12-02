import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { McpConfig } from '../config.js';

export function expandUserPath(inputPath: string): string {
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

function isWithinRoot(targetPath: string, rootPath: string): boolean {
  const relative = path.relative(rootPath, targetPath);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

async function resolveRealWithAncestors(candidate: string): Promise<string> {
  let probe = candidate;
  const missingSegments: string[] = [];
  let resolvedExisting: string | null = null;

  while (true) {
    try {
      resolvedExisting = await fs.realpath(probe);
      break;
    } catch {
      const parent = path.dirname(probe);
      if (parent === probe) {
        resolvedExisting = probe;
        break;
      }
      missingSegments.unshift(path.basename(probe));
      probe = parent;
    }
  }

  return path.resolve(resolvedExisting, ...missingSegments);
}

/**
 * Resolves a path and enforces blockedPaths + accessMode/allowedRoots boundaries.
 * Resolves symlinks on the nearest existing ancestor to prevent symlink escapes.
 */
export async function resolveAuthorizedPath(rawPath: string, config: McpConfig): Promise<string> {
  const expanded = expandUserPath(rawPath.trim());
  const candidate = path.isAbsolute(expanded)
    ? path.resolve(expanded)
    : path.resolve(config.allowedRoots[0] ?? process.cwd(), expanded);

  const finalPath = await resolveRealWithAncestors(candidate);

  // Blocked paths take precedence in both restricted and full modes
  if (config.blockedPaths.length > 0) {
    const realBlocked = await Promise.all(
      config.blockedPaths.map((p) => resolveRealWithAncestors(p)),
    );
    const hitBlocked = realBlocked.find((blocked) => isWithinRoot(finalPath, blocked));
    if (hitBlocked) {
      throw new Error(
        `Access denied for path "${finalPath}". It falls within blocked path "${hitBlocked}".`,
      );
    }
  }

  if (config.accessMode === 'full') {
    return finalPath;
  }

  const realRoots = await Promise.all(
    config.allowedRoots.map((root) => resolveRealWithAncestors(root)),
  );

  const allowed = realRoots.some((root) => isWithinRoot(finalPath, root));
  if (!allowed) {
    throw new Error(
      `Access denied for path "${finalPath}". Current accessMode is "restricted" and path is outside allowedRoots: [${realRoots.join(', ')}].`,
    );
  }

  return finalPath;
}

export function assertFeatureEnabled(enabled: boolean, featureName: string): void {
  if (!enabled) {
    throw new Error(`Feature "${featureName}" is disabled by server configuration.`);
  }
}

export function assertSafeDeleteTarget(targetPath: string): void {
  const normalized = path.resolve(targetPath);
  const root = path.parse(normalized).root;
  if (normalized === root) {
    throw new Error('Refusing to delete filesystem root directory.');
  }
}

export function assertCommandAllowed(command: string, config: McpConfig): void {
  assertFeatureEnabled(config.terminal.enabled, 'terminal');

  if (config.terminal.allowedCommands.length > 0) {
    const matchedAllow = config.terminal.allowedCommands.some((patternText) =>
      new RegExp(patternText, 'i').test(command),
    );
    if (!matchedAllow) {
      throw new Error(
        'Command denied: terminal.allowedCommands whitelist is configured and command did not match.',
      );
    }
  }

  for (const patternText of config.terminal.blockedPatterns) {
    const regex = new RegExp(patternText, 'i');
    if (regex.test(command)) {
      throw new Error(`Command blocked by security policy (matched pattern: ${patternText}).`);
    }
  }
}

export function formatErrorResult(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `Error: ${message}` }],
  };
}

export function formatJsonResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}
