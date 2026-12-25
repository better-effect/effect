import path from 'node:path';

export const DAEMON_OFF = 'false';
export const CLOUD_OFF = 'true';
export const DEFAULT_TAIL_LINES = 40;

export interface EnvArgs {
  readonly variable: string;
  readonly values: Readonly<Record<string, readonly string[]>>;
}

export interface NarrowBy {
  readonly base: string;
  readonly lockfile: string;
}

export interface PreflightGroup {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly continueOnFail: boolean;
  readonly argsByEnv?: EnvArgs;
  readonly narrowBy?: NarrowBy;
}

export interface GroupResult {
  readonly name: string;
  readonly code: number;
  readonly seconds: number;
  readonly skippedAfter?: string;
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
    NX_NO_CLOUD: CLOUD_OFF,
    NX_WORKSPACE_ROOT_PATH: input.root,
  };
}

export function argsOf(
  group: PreflightGroup,
  env: Readonly<Record<string, string | undefined>>,
): readonly string[] {
  const rule = group.argsByEnv;
  const value = rule === undefined ? undefined : env[rule.variable];
  if (rule === undefined || value === undefined || !Object.hasOwn(rule.values, value)) {
    return group.args;
  }
  return [...group.args, ...(rule.values[value] ?? [])];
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

export function skippedNote(results: readonly GroupResult[]): string | undefined {
  const skipped = results.filter((result) => result.skippedAfter !== undefined);
  const first = skipped[0]?.skippedAfter;
  if (first === undefined) return undefined;
  return `skipped: ${skipped.map((result) => result.name).join(', ')} (not run: the group ${first} failed first)`;
}

export function tailOf(log: string, lines: number = DEFAULT_TAIL_LINES): string {
  if (!Number.isInteger(lines) || lines <= 0) return '';
  const all = log.replace(/\n+$/, '').split('\n');
  return all.slice(-lines).join('\n');
}

export function exitCodeOf(results: readonly GroupResult[]): number {
  return results.every((result) => result.code === 0) ? 0 : 1;
}

export async function runUntilFailure(
  groups: readonly PreflightGroup[],
  run: (group: PreflightGroup) => Promise<GroupResult>,
): Promise<readonly GroupResult[]> {
  const results: GroupResult[] = [];
  let stoppedBy: string | undefined;
  for (const group of groups) {
    if (stoppedBy !== undefined) {
      results.push({ name: group.name, code: 0, seconds: 0, skippedAfter: stoppedBy });
      continue;
    }
    const result = await run(group);
    results.push(result);
    if (result.code !== 0 && !group.continueOnFail) stoppedBy = group.name;
  }
  return results;
}
