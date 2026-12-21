import path from 'node:path';

export const DAEMON_OFF = 'false';
export const DEFAULT_TAIL_LINES = 40;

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

export interface PreflightSettings {
  readonly cacheDir: string;
  readonly logDir: string;
  readonly gitDirName: string;
  readonly groups: readonly PreflightGroup[];
}

export function mainCloneOf(gitCommonDir: string, gitDirName: string): string | undefined {
  const trimmed = gitCommonDir.trim();
  if (trimmed === '' || !path.isAbsolute(trimmed)) return undefined;
  const normal = path.normalize(trimmed);
  return path.basename(normal) === gitDirName ? path.dirname(normal) : undefined;
}

export function cacheDirOf(
  gitCommonDir: string,
  settings: Pick<PreflightSettings, 'cacheDir' | 'gitDirName'>,
): string | undefined {
  const main = mainCloneOf(gitCommonDir, settings.gitDirName);
  return main === undefined ? undefined : path.join(main, settings.cacheDir);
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

export async function runInOrder<Item, Result>(
  items: readonly Item[],
  run: (item: Item) => Promise<Result>,
): Promise<readonly Result[]> {
  const results: Result[] = [];
  for (const item of items) results.push(await run(item));
  return results;
}
