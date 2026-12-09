import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { err, ok } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { GlobalProbeError, globalChanges, packageEntries } from './global-changes.ts';
import { outcomeMessage } from '@better-effect/kernel/guards';

export const PACKAGES_DIR = 'packages';
export const NODE_OPTIONS_VARIABLE = 'NODE_OPTIONS';
export const EXIT_FINDINGS = 1;
export const EXIT_ERROR = 2;

const EXIT_CLEAN = 0;
const USAGE = 'usage: check-built-globals.ts (no arguments)';
const CLOSING = 'built-globals: importing a built entry must change no global (G8 PC-056)';

const shownPath = (cwd: string, url: string): string =>
  path.relative(cwd, fileURLToPath(url)).split(path.sep).join('/');

function builtEntries(cwd: string): Result<readonly string[], GlobalProbeError> {
  const found = packageEntries(path.resolve(cwd, PACKAGES_DIR), { published: true });
  if (found.kind !== 'ok') return found;
  const entries = found.value;
  if (entries.length === 0) {
    return err(new GlobalProbeError(`no published entry under ${PACKAGES_DIR}`));
  }
  const missing = entries.filter((url) => !existsSync(fileURLToPath(url)));
  if (missing.length > 0) {
    const lines = missing.map((url) => `${shownPath(cwd, url)} not found; run the build first`);
    return err(new GlobalProbeError(lines.join('\n')));
  }
  return ok(entries);
}

const builtEnvironment = (): Readonly<Record<string, string | undefined>> =>
  Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name !== NODE_OPTIONS_VARIABLE),
  );

function findingsOf(cwd: string, url: string): Result<readonly string[], GlobalProbeError> {
  const changes = globalChanges(url, { conditions: [], env: builtEnvironment() });
  if (changes.kind !== 'ok') return changes;
  return ok(changes.value.map((change) => `${shownPath(cwd, url)}: ${change}`));
}

function report(count: number, findings: readonly string[]): number {
  if (findings.length === 0) {
    console.log(`built-globals: entries checked: ${String(count)}, no global changed`);
    return EXIT_CLEAN;
  }
  console.error([...findings, CLOSING].join('\n'));
  return EXIT_FINDINGS;
}

function failed(result: Result<unknown, GlobalProbeError>): number {
  console.error(outcomeMessage(result));
  return EXIT_ERROR;
}

export function main(args: readonly string[], cwd: string): number {
  if (args.length > 0) {
    console.error(USAGE);
    return EXIT_ERROR;
  }
  const entries = builtEntries(cwd);
  if (entries.kind !== 'ok') return failed(entries);
  const findings: string[] = [];
  for (const url of entries.value) {
    const found = findingsOf(cwd, url);
    if (found.kind !== 'ok') return failed(found);
    findings.push(...found.value);
  }
  return report(entries.value.length, findings);
}

if (process.argv[1] === import.meta.filename) {
  process.exitCode = main(process.argv.slice(2), process.cwd());
}
