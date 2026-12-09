import path from 'node:path';
import { argv } from 'node:process';
import { settleSync } from '@better-effect/core';
import { checkRepository, formatFinding } from './lint-api.ts';

const ROOT_FROM_SOURCE = '../../../..';
const EXIT_PASS = 0;
const EXIT_FAILED = 1;

function messageOf(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

export function runCommand(root: string): number {
  const checked = settleSync(() => checkRepository(root));
  if (checked.kind !== 'ok') {
    console.error(messageOf(checked.kind === 'defect' ? checked.defect : checked));
    return EXIT_FAILED;
  }
  const lines = checked.value.findings.map(formatFinding);
  for (const line of lines) {
    console.log(line);
  }
  return lines.length === 0 ? EXIT_PASS : EXIT_FAILED;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = runCommand(argv[2] ?? path.resolve(import.meta.dirname, ROOT_FROM_SOURCE));
}
