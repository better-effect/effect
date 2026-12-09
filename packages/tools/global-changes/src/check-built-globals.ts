import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { pathExists } from './airlocks/global-changes-io.ts';
import { GlobalProbeError } from './errors.ts';
import { globalChanges, packageEntries } from './global-changes.ts';

export const PACKAGES_DIR = 'packages';
export const NODE_OPTIONS_VARIABLE = 'NODE_OPTIONS';
export const EXIT_FINDINGS = 1;
export const EXIT_ERROR = 2;

const EXIT_CLEAN = 0;
const USAGE = 'usage: check-built-globals.ts (no arguments)';
const CLOSING = 'built-globals: importing a built entry must change no global (G8 PC-056)';

const shownPath = (cwd: string, url: string): string =>
  path.relative(cwd, fileURLToPath(url)).split(path.sep).join('/');

function missingEntries(
  entries: readonly string[],
): SyncResult<readonly string[], GlobalProbeError> {
  const missing: string[] = [];
  for (const url of entries) {
    const exists = pathExists(fileURLToPath(url));
    if (exists.kind !== 'ok') return exists;
    if (!exists.value) missing.push(url);
  }
  return ok(missing);
}

function builtEntries(cwd: string): SyncResult<readonly string[], GlobalProbeError> {
  const entries = packageEntries(path.resolve(cwd, PACKAGES_DIR), { published: true });
  if (entries.kind !== 'ok') return entries;
  if (entries.value.length === 0) {
    return err(new GlobalProbeError(`no published entry under ${PACKAGES_DIR}`));
  }
  const missing = missingEntries(entries.value);
  if (missing.kind !== 'ok') return missing;
  if (missing.value.length > 0) {
    const lines = missing.value.map(
      (url) => `${shownPath(cwd, url)} not found; run the build first`,
    );
    return err(new GlobalProbeError(lines.join('\n')));
  }
  return entries;
}

const builtEnvironment = (): Readonly<Record<string, string | undefined>> =>
  Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name !== NODE_OPTIONS_VARIABLE),
  );

function findingsOf(cwd: string, url: string): SyncResult<readonly string[], GlobalProbeError> {
  const changes = globalChanges(url, { conditions: [], env: builtEnvironment() });
  if (changes.kind !== 'ok') return changes;
  return ok(changes.value.map((change) => `${shownPath(cwd, url)}: ${change}`));
}

function allFindings(
  cwd: string,
  entries: readonly string[],
): SyncResult<readonly string[], GlobalProbeError> {
  const findings: string[] = [];
  for (const url of entries) {
    const found = findingsOf(cwd, url);
    if (found.kind !== 'ok') return found;
    findings.push(...found.value);
  }
  return ok(findings);
}

function report(count: number, findings: readonly string[]): number {
  if (findings.length === 0) {
    console.log(`built-globals: entries checked: ${String(count)}, no global changed`);
    return EXIT_CLEAN;
  }
  console.error([...findings, CLOSING].join('\n'));
  return EXIT_FINDINGS;
}

function runGate(cwd: string): SyncResult<number, GlobalProbeError> {
  const entries = builtEntries(cwd);
  if (entries.kind !== 'ok') return entries;
  const findings = allFindings(cwd, entries.value);
  if (findings.kind !== 'ok') return findings;
  return ok(report(entries.value.length, findings.value));
}

function textOf(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

export function main(args: readonly string[], cwd: string): number {
  if (args.length > 0) {
    console.error(USAGE);
    return EXIT_ERROR;
  }
  const settled = runGate(cwd);
  if (settled.kind === 'ok') return settled.value;
  console.error(settled.kind === 'failure' ? settled.error.message : textOf(settled.defect));
  return EXIT_ERROR;
}
