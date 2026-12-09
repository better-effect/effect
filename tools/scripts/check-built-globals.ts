import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { panic, settleSync } from '@better-effect/kernel';
import { GlobalProbeError, globalChanges, packageEntries } from './global-changes.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export const PACKAGES_DIR = 'packages';
export const NODE_OPTIONS_VARIABLE = 'NODE_OPTIONS';
export const EXIT_FINDINGS = 1;
export const EXIT_ERROR = 2;

const EXIT_CLEAN = 0;
const USAGE = 'usage: check-built-globals.ts (no arguments)';
const CLOSING = 'built-globals: importing a built entry must change no global (G8 PC-056)';

const shownPath = (cwd: string, url: string): string =>
  path.relative(cwd, fileURLToPath(url)).split(path.sep).join('/');

function builtEntries(cwd: string): readonly string[] {
  const entries = packageEntries(path.resolve(cwd, PACKAGES_DIR), { published: true });
  if (entries.length === 0) {
    return panic(new GlobalProbeError(`no published entry under ${PACKAGES_DIR}`));
  }
  const missing = entries.filter((url) => !existsSync(fileURLToPath(url)));
  if (missing.length > 0) {
    const lines = missing.map((url) => `${shownPath(cwd, url)} not found; run the build first`);
    return panic(new GlobalProbeError(lines.join('\n')));
  }
  return entries;
}

const builtEnvironment = (): Readonly<Record<string, string | undefined>> =>
  Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name !== NODE_OPTIONS_VARIABLE),
  );

function findingsOf(cwd: string, url: string): readonly string[] {
  return globalChanges(url, { conditions: [], env: builtEnvironment() }).map(
    (change) => `${shownPath(cwd, url)}: ${change}`,
  );
}

function report(count: number, findings: readonly string[]): number {
  if (findings.length === 0) {
    console.log(`built-globals: entries checked: ${String(count)}, no global changed`);
    return EXIT_CLEAN;
  }
  console.error([...findings, CLOSING].join('\n'));
  return EXIT_FINDINGS;
}

export function main(args: readonly string[], cwd: string): number {
  if (args.length > 0) {
    console.error(USAGE);
    return EXIT_ERROR;
  }
  const settled = settleSync(() => {
    const entries = builtEntries(cwd);
    return report(
      entries.length,
      entries.flatMap((url) => findingsOf(cwd, url)),
    );
  });
  if (settled.kind === 'ok') return settled.value;
  const thrown = settled.kind === 'defect' ? settled.defect : settled;
  console.error(errorMessage(thrown));
  return EXIT_ERROR;
}

if (process.argv[1] === import.meta.filename) {
  process.exitCode = main(process.argv.slice(2), process.cwd());
}
