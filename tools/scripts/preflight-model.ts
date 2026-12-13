import path from 'node:path';

export const DAEMON_OFF = 'false';
export const CACHE_SUBPATH = path.join('.nx', 'cache');
export const LOG_SUBPATH = path.join('.nx', 'preflight-logs');
export const GIT_DIR_NAME = '.git';
export const DEFAULT_TAIL_LINES = 40;
export const DEFAULT_BASE = 'origin/main';

export interface PreflightGroup {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export interface GroupResult {
  readonly name: string;
  readonly code: number;
  readonly seconds: number;
}

const NX = 'pnpm';

const AFFECTED_TARGETS = 'lint,typecheck,test,e2e,build,size,dist-scan,api-report';
const REPOSITORY_TARGETS = 'format-check,boundaries,clean-room,changed-lint,pr-size';

export function preflightGroups(base: string = DEFAULT_BASE): readonly PreflightGroup[] {
  return [
    {
      name: 'build-lint',
      command: NX,
      args: ['nx', 'run-many', '-t', 'build', '-p', 'lint'],
      env: {},
    },
    {
      name: 'affected',
      command: NX,
      args: ['nx', 'affected', '-t', AFFECTED_TARGETS, `--base=${base}`],
      env: {},
    },
    {
      name: 'repository',
      command: NX,
      args: ['nx', 'run-many', '-t', REPOSITORY_TARGETS, '-p', 'tools'],
      env: {},
    },
    {
      name: 'no-stubs',
      command: NX,
      args: ['nx', 'run', 'tools:no-stubs'],
      env: { STUBS: 'error' },
    },
  ];
}

export function mainCloneOf(gitCommonDir: string): string | undefined {
  const trimmed = gitCommonDir.trim();
  if (trimmed === '' || !path.isAbsolute(trimmed)) return undefined;
  const normal = path.normalize(trimmed);
  return path.basename(normal) === GIT_DIR_NAME ? path.dirname(normal) : undefined;
}

export function cacheDirOf(gitCommonDir: string): string | undefined {
  const main = mainCloneOf(gitCommonDir);
  return main === undefined ? undefined : path.join(main, CACHE_SUBPATH);
}

export function preflightEnv(
  env: Readonly<Record<string, string | undefined>>,
  input: { readonly root: string; readonly cacheDir: string | undefined },
): Record<string, string | undefined> {
  const configured = env['NX_CACHE_DIRECTORY'];
  const cache = configured === undefined || configured === '' ? input.cacheDir : configured;
  return {
    ...env,
    ...(cache === undefined ? {} : { NX_CACHE_DIRECTORY: cache }),
    NX_DAEMON: DAEMON_OFF,
    NX_WORKSPACE_ROOT_PATH: input.root,
  };
}

export function logFileOf(logDir: string, name: string): string {
  return path.join(logDir, `${name}.log`);
}

export function secondsOf(startMs: number, endMs: number): number {
  return Math.max(0, endMs - startMs) / 1000;
}

export function resultLine(result: GroupResult): string {
  const status = result.code === 0 ? 'ok' : 'FAIL';
  return `${result.name.padEnd(12)} ${result.seconds.toFixed(1).padStart(7)}s  ${status}`;
}

export function tailOf(log: string, lines: number = DEFAULT_TAIL_LINES): string {
  if (!Number.isInteger(lines) || lines <= 0) return '';
  const all = log.replace(/\n+$/, '').split('\n');
  return all.slice(-lines).join('\n');
}

export function exitCodeOf(results: readonly GroupResult[]): number {
  return results.every((result) => result.code === 0) ? 0 : 1;
}
