import type { Ran } from '@better-effect/zf-ports';

export const LOCKFILE = 'pnpm-lock.yaml';
export const LOCKFILE_ONLY_ARGS: readonly string[] = Object.freeze([
  'install',
  '--lockfile-only',
  '--offline',
  '--ignore-scripts',
]);
export const LINK_ARGS: readonly string[] = Object.freeze([
  'install',
  '--frozen-lockfile',
  '--offline',
  '--ignore-scripts',
]);
export const LOCKFILE_MISMATCH: readonly string[] = Object.freeze([
  'ERR_PNPM_PACKAGE_MANAGER_NO_IMPORTER',
  'ERR_PNPM_OUTDATED_LOCKFILE',
]);
export const LOCKFILE_STEP_MS = 5 * 60_000;
const STATUS_PATH_AT = 3;

export function lockfileMismatch(ran: Ran): boolean {
  if (ran.kind !== 'ran' || ran.output.code === 0) return false;
  const printed = `${ran.output.stdout}${ran.output.stderr}`;
  return LOCKFILE_MISMATCH.some((code) => printed.includes(code));
}

export function lockfileOnly(status: readonly string[]): boolean {
  return status.length > 0 && status.every((line) => line.slice(STATUS_PATH_AT) === LOCKFILE);
}
