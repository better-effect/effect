import { causeOf, panic, run } from '@better-effect/core';
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { attempt } from '../src/airlocks/attempt.ts';
import { scanDist } from '../src/dist-scan.ts';
import type { DistFinding } from '../src/dist-scan.ts';
import { nodeDistFs } from '../src/node-host.ts';

const PACKAGES_DIR = 'packages';
const MANIFEST_FILE = 'package.json';
const USAGE = 'usage: dist-scan-gate.ts <project>';
const EXIT_CLEAN = 0;
const EXIT_FINDINGS = 1;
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

function lineOf(project: string, finding: DistFinding): string {
  const place = `${PACKAGES_DIR}/${project}/${finding.file}:${String(finding.line)}`;
  return `${place}: ${finding.id}: ${finding.message}`;
}

async function report(project: string, folder: string): Promise<number> {
  const scan = await run(scanDist(folder, nodeDistFs));
  if (scan.kind !== 'ok') return panic(causeOf(scan));
  const findings = scan.value;
  for (const finding of findings) console.error(lineOf(project, finding));
  console.log(`dist scan ${project}: ${String(findings.length)} findings`);
  return findings.length === 0 ? EXIT_CLEAN : EXIT_FINDINGS;
}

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
