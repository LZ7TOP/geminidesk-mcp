import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveExecutable } from '../config.js';
import { runProcess } from './exec.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

export interface UpdateCommitItem {
  hash: string;
  date: string;
  author: string;
  message: string;
}

export interface ProjectUpdateCheckResult {
  projectRoot: string;
  currentVersion: string;
  isGitRepo: boolean;
  branch: string | null;
  remoteUrl: string | null;
  currentCommit: string | null;
  remoteCommit: string | null;
  behindCount: number;
  aheadCount: number;
  dirty: boolean;
  dirtyFilesCount: number;
  hasUpdate: boolean;
  commits: UpdateCommitItem[];
  latestRelease: {
    tag: string;
    name: string;
    url: string;
    publishedAt: string;
  } | null;
  checkedAt: string;
  warning?: string;
}

export interface ProjectUpdateStep {
  key: string;
  label: string;
  ok: boolean;
  durationMs: number;
  detail: string;
}

export interface ProjectUpdateApplyResult {
  ok: boolean;
  previousCommit: string | null;
  currentCommit: string | null;
  previousVersion: string;
  currentVersion: string;
  steps: ProjectUpdateStep[];
  willRestartDaemon: boolean;
  error?: string;
}

async function readPackageVersion(): Promise<string> {
  try {
    const raw = await fs.readFile(path.join(PROJECT_ROOT, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: string };
    return parsed.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function parseGithubRepoSlug(remoteUrl: string | null): string | null {
  if (!remoteUrl) return null;
  const match = remoteUrl.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i);
  return match ? match[1] : null;
}

async function fetchLatestGithubRelease(
  repoSlug: string | null,
): Promise<ProjectUpdateCheckResult['latestRelease']> {
  if (!repoSlug) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`https://api.github.com/repos/${repoSlug}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'geminidesk-mcp-updater',
      },
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const data = (await res.json()) as {
      tag_name?: string;
      name?: string;
      html_url?: string;
      published_at?: string;
    };
    if (!data.tag_name) return null;
    return {
      tag: data.tag_name,
      name: data.name || data.tag_name,
      url: data.html_url || `https://github.com/${repoSlug}/releases`,
      publishedAt: data.published_at || '',
    };
  } catch {
    return null;
  }
}

export async function checkProjectUpdate(gitBin?: string): Promise<ProjectUpdateCheckResult> {
  const git = gitBin?.trim() || resolveExecutable('git');
  const currentVersion = await readPackageVersion();
  const checkedAt = new Date().toISOString();

  const gitCheck = await runProcess(git, ['rev-parse', '--is-inside-work-tree'], {
    cwd: PROJECT_ROOT,
    timeoutMs: 5000,
    maxOutputBytes: 4096,
  }).catch(() => null);

  if (!gitCheck || gitCheck.exitCode !== 0) {
    return {
      projectRoot: PROJECT_ROOT,
      currentVersion,
      isGitRepo: false,
      branch: null,
      remoteUrl: null,
      currentCommit: null,
      remoteCommit: null,
      behindCount: 0,
      aheadCount: 0,
      dirty: false,
      dirtyFilesCount: 0,
      hasUpdate: false,
      commits: [],
      latestRelease: null,
      checkedAt,
      warning: '当前运行目录不是 Git 仓库，无法自动检查远程更新。',
    };
  }

  const [branchRes, commitRes, remoteRes, statusRes] = await Promise.all([
    runProcess(git, ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: PROJECT_ROOT,
      timeoutMs: 5000,
      maxOutputBytes: 4096,
    }),
    runProcess(git, ['rev-parse', '--short', 'HEAD'], {
      cwd: PROJECT_ROOT,
      timeoutMs: 5000,
      maxOutputBytes: 4096,
    }),
    runProcess(git, ['remote', 'get-url', 'origin'], {
      cwd: PROJECT_ROOT,
      timeoutMs: 5000,
      maxOutputBytes: 4096,
    }).catch(() => null),
    runProcess(git, ['status', '--porcelain'], {
      cwd: PROJECT_ROOT,
      timeoutMs: 5000,
      maxOutputBytes: 64 * 1024,
    }),
  ]);

  const branch = branchRes.exitCode === 0 ? branchRes.stdout.trim() : null;
  const currentCommit = commitRes.exitCode === 0 ? commitRes.stdout.trim() : null;
  const remoteUrl = remoteRes && remoteRes.exitCode === 0 ? remoteRes.stdout.trim() : null;
  const dirtyLines = statusRes.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let warning: string | undefined;
  let remoteCommit: string | null = null;
  let behindCount = 0;
  let aheadCount = 0;
  let commits: UpdateCommitItem[] = [];

  if (remoteUrl) {
    const fetchRes = await runProcess(git, ['fetch', '--tags', '--prune', 'origin'], {
      cwd: PROJECT_ROOT,
      timeoutMs: 20_000,
      maxOutputBytes: 64 * 1024,
    }).catch((err) => ({
      exitCode: 1,
      stderr: err instanceof Error ? err.message : String(err),
      stdout: '',
    }));

    if (fetchRes.exitCode !== 0) {
      warning = `拉取远程仓库信息失败：${fetchRes.stderr.trim() || '请检查网络连接'}`;
    } else if (branch) {
      const upstreamRef = `origin/${branch}`;
      const remoteCommitRes = await runProcess(git, ['rev-parse', '--short', upstreamRef], {
        cwd: PROJECT_ROOT,
        timeoutMs: 5000,
        maxOutputBytes: 4096,
      });
      if (remoteCommitRes.exitCode === 0) {
        remoteCommit = remoteCommitRes.stdout.trim();
        const countRes = await runProcess(
          git,
          ['rev-list', '--left-right', '--count', `HEAD...${upstreamRef}`],
          { cwd: PROJECT_ROOT, timeoutMs: 5000, maxOutputBytes: 4096 },
        );
        if (countRes.exitCode === 0) {
          const [aheadRaw, behindRaw] = countRes.stdout.trim().split(/\s+/);
          aheadCount = Number(aheadRaw) || 0;
          behindCount = Number(behindRaw) || 0;
        }
        if (behindCount > 0) {
          const logRes = await runProcess(
            git,
            [
              'log',
              `HEAD..${upstreamRef}`,
              '--pretty=format:%h%x09%ad%x09%an%x09%s',
              '--date=short',
              '-n',
              '15',
            ],
            { cwd: PROJECT_ROOT, timeoutMs: 5000, maxOutputBytes: 64 * 1024 },
          );
          if (logRes.exitCode === 0) {
            commits = logRes.stdout
              .split(/\r?\n/)
              .filter(Boolean)
              .map((line) => {
                const [hash, date, author, ...msgParts] = line.split('\t');
                return {
                  hash: hash || '',
                  date: date || '',
                  author: author || '',
                  message: msgParts.join('\t'),
                };
              });
          }
        }
      }
    }
  } else {
    warning = '未配置 origin 远程仓库地址，无法检查远端更新。';
  }

  const latestRelease = await fetchLatestGithubRelease(parseGithubRepoSlug(remoteUrl));
  const normalizedLatest = latestRelease?.tag.replace(/^v/i, '');
  const releaseNewer = Boolean(normalizedLatest && normalizedLatest !== currentVersion);

  return {
    projectRoot: PROJECT_ROOT,
    currentVersion,
    isGitRepo: true,
    branch,
    remoteUrl,
    currentCommit,
    remoteCommit,
    behindCount,
    aheadCount,
    dirty: dirtyLines.length > 0,
    dirtyFilesCount: dirtyLines.length,
    hasUpdate: behindCount > 0 || releaseNewer,
    commits,
    latestRelease,
    checkedAt,
    warning,
  };
}

export async function applyProjectUpdate(options?: {
  gitBin?: string;
  installDeps?: boolean;
}): Promise<ProjectUpdateApplyResult> {
  const git = options?.gitBin?.trim() || resolveExecutable('git');
  const npm = resolveExecutable('npm');
  const previousVersion = await readPackageVersion();
  const steps: ProjectUpdateStep[] = [];

  const check = await checkProjectUpdate(git);
  if (!check.isGitRepo || !check.branch) {
    return {
      ok: false,
      previousCommit: check.currentCommit,
      currentCommit: check.currentCommit,
      previousVersion,
      currentVersion: previousVersion,
      steps,
      willRestartDaemon: false,
      error: check.warning || '当前目录不是有效的 Git 仓库。',
    };
  }
  if (check.dirty) {
    return {
      ok: false,
      previousCommit: check.currentCommit,
      currentCommit: check.currentCommit,
      previousVersion,
      currentVersion: previousVersion,
      steps,
      willRestartDaemon: false,
      error: `工作区存在 ${check.dirtyFilesCount} 个未提交改动，请先提交或暂存后再执行一键更新。`,
    };
  }

  // Step 1: git pull --ff-only
  const pullStart = Date.now();
  const pullRes = await runProcess(git, ['pull', '--ff-only', 'origin', check.branch], {
    cwd: PROJECT_ROOT,
    timeoutMs: 60_000,
    maxOutputBytes: 256 * 1024,
  });
  steps.push({
    key: 'pull',
    label: '拉取远程代码 (git pull --ff-only)',
    ok: pullRes.exitCode === 0,
    durationMs: Date.now() - pullStart,
    detail: (pullRes.stdout || pullRes.stderr).trim().slice(0, 300) || '完成',
  });
  if (pullRes.exitCode !== 0) {
    return {
      ok: false,
      previousCommit: check.currentCommit,
      currentCommit: check.currentCommit,
      previousVersion,
      currentVersion: previousVersion,
      steps,
      willRestartDaemon: false,
      error: pullRes.stderr.trim() || 'git pull 失败',
    };
  }

  // Step 2: npm install (optional, default true)
  if (options?.installDeps !== false) {
    const instStart = Date.now();
    const instRes = await runProcess(npm, ['install', '--no-audit', '--no-fund'], {
      cwd: PROJECT_ROOT,
      timeoutMs: 180_000,
      maxOutputBytes: 512 * 1024,
    });
    steps.push({
      key: 'install',
      label: '同步依赖 (npm install)',
      ok: instRes.exitCode === 0,
      durationMs: Date.now() - instStart,
      detail: (instRes.stdout || instRes.stderr).trim().slice(0, 300) || '完成',
    });
    if (instRes.exitCode !== 0) {
      return {
        ok: false,
        previousCommit: check.currentCommit,
        currentCommit: check.currentCommit,
        previousVersion,
        currentVersion: await readPackageVersion(),
        steps,
        willRestartDaemon: false,
        error: instRes.stderr.trim() || 'npm install 失败',
      };
    }
  }

  // Step 3: npm run build
  const buildStart = Date.now();
  const buildRes = await runProcess(npm, ['run', 'build'], {
    cwd: PROJECT_ROOT,
    timeoutMs: 180_000,
    maxOutputBytes: 512 * 1024,
  });
  steps.push({
    key: 'build',
    label: '编译前后端产物 (npm run build)',
    ok: buildRes.exitCode === 0,
    durationMs: Date.now() - buildStart,
    detail: (buildRes.stdout || buildRes.stderr).trim().slice(0, 300) || '完成',
  });

  const newCommitRes = await runProcess(git, ['rev-parse', '--short', 'HEAD'], {
    cwd: PROJECT_ROOT,
    timeoutMs: 5000,
    maxOutputBytes: 4096,
  });
  const currentCommit =
    newCommitRes.exitCode === 0 ? newCommitRes.stdout.trim() : check.currentCommit;
  const currentVersion = await readPackageVersion();

  if (buildRes.exitCode !== 0) {
    return {
      ok: false,
      previousCommit: check.currentCommit,
      currentCommit,
      previousVersion,
      currentVersion,
      steps,
      willRestartDaemon: false,
      error: buildRes.stderr.trim() || 'npm run build 失败',
    };
  }

  return {
    ok: true,
    previousCommit: check.currentCommit,
    currentCommit,
    previousVersion,
    currentVersion,
    steps,
    willRestartDaemon: false,
  };
}
