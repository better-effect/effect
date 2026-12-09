import path from 'node:path';
import { causeOf } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { argv } from 'node:process';
import { realPath } from './airlocks/file-system.ts';
import { BOOTSTRAP_FLAG, EXIT_FAILURE, EXIT_PASS, EXIT_USAGE, USAGE } from './constants.ts';
import { bootstrapAlpha, releaseVersion } from './release.ts';

const ROOT_FROM_SOURCE = '../../../..';

function runCommand(root: string, args: readonly string[]): number {
  const [flag, ...rest] = args;
  if (rest.length > 0 || (flag !== undefined && flag !== BOOTSTRAP_FLAG)) {
    console.error(USAGE);
    return EXIT_USAGE;
  }
  const outcome = flag === undefined ? releaseVersion(root) : bootstrapAlpha(root);
  if (outcome.kind !== 'ok') {
    console.error(errorMessage(causeOf(outcome)));
    return EXIT_FAILURE;
  }
  console.log(typeof outcome.value === 'string' ? outcome.value : outcome.value.join('\n'));
  return EXIT_PASS;
}

function isThisFile(entry: string | undefined): boolean {
  if (entry === undefined) return false;
  const real = realPath(entry);
  return real.kind === 'ok' && real.value === import.meta.filename;
}

if (isThisFile(argv[1])) {
  process.exitCode = runCommand(path.resolve(import.meta.dirname, ROOT_FROM_SOURCE), argv.slice(2));
}
