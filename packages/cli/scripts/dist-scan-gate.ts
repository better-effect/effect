import { causeOf } from '@better-effect/core';
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { attempt } from '../src/airlocks/attempt.ts';
import { notImplemented } from '@better-effect/kernel';

const PACKAGES_DIR = 'packages';
const MANIFEST_FILE = 'package.json';
const USAGE = 'usage: dist-scan-gate.ts <project>';
const EXIT_NOT_SCANNED = 2;

function chainOf(failure: unknown): readonly string[] {
  if (!(failure instanceof Error)) return [String(failure)];
  return [failure.message, ...(failure.cause === undefined ? [] : chainOf(failure.cause))];
}

export function messagesOf(failure: unknown): readonly string[] {
  const shown: string[] = [];
  for (const message of chainOf(failure)) {
    if (!shown.some((outer) => outer === message || outer.endsWith(`: ${message}`))) {
      shown.push(message);
    }
  }
  return shown;
}

const report: (project: string, folder: string) => Promise<number> = notImplemented;

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const [project, ...rest] = args;
  if (project === undefined || rest.length > 0) {
    console.error(USAGE);
    return EXIT_NOT_SCANNED;
  }
  const folder = join(cwd, PACKAGES_DIR, project);
  if (!existsSync(join(folder, MANIFEST_FILE))) {
    console.error(`${project}: no ${PACKAGES_DIR}/${project}/${MANIFEST_FILE}`);
    return EXIT_NOT_SCANNED;
  }
  const scanned = await attempt(async () => report(project, folder));
  if (scanned.kind === 'ok') return scanned.value;
  console.error(messagesOf(causeOf(scanned)).join('\n'));
  return EXIT_NOT_SCANNED;
}

function startedAs(entry: string | undefined): boolean {
  return entry !== undefined && existsSync(entry) && realpathSync(entry) === import.meta.filename;
}

if (startedAs(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2), process.cwd());
}
