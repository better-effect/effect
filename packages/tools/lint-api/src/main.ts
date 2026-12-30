import path from 'node:path';
import { argv } from 'node:process';
import { outcomeMessage } from '@better-effect/kernel/guards';
import { checkRepository, formatFinding } from './lint-api.ts';
import type { ApiRepository } from './lint-api-types.ts';

const ROOT_FROM_SOURCE = '../../../..';
const EXIT_PASS = 0;
const EXIT_FAILED = 1;

export function runCommand(repository: ApiRepository): number {
  const checked = checkRepository(repository);
  if (checked.kind !== 'ok') {
    console.error(outcomeMessage(checked));
    return EXIT_FAILED;
  }
  const lines = checked.value.findings.map(formatFinding);
  for (const line of lines) {
    console.log(line);
  }
  return lines.length === 0 ? EXIT_PASS : EXIT_FAILED;
}

if (argv[1] === import.meta.filename) {
  const [, packages = '', root = path.resolve(import.meta.dirname, ROOT_FROM_SOURCE)] =
    argv.slice(2);
  process.exitCode = runCommand({ root, packages });
}
