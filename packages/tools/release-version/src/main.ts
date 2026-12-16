import { causeOf } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { argv, cwd } from 'node:process';
import { realPath } from '@better-effect/tools-io';
import { BOOTSTRAP_FLAG, EXIT_FAILURE, EXIT_PASS, EXIT_USAGE, USAGE } from './constants.ts';
import { bootstrapAlpha, releaseVersion } from './release.ts';
import { TREE_USAGE, treeArgs, treeOf } from './tree-args.ts';

function runCommand(root: string, args: readonly string[]): number {
  const parsed = treeArgs(args);
  if (parsed === undefined) {
    console.error(TREE_USAGE);
    return EXIT_USAGE;
  }
  const [flag, ...rest] = parsed.rest;
  if (rest.length > 0 || (flag !== undefined && flag !== BOOTSTRAP_FLAG)) {
    console.error(USAGE);
    return EXIT_USAGE;
  }
  const tree = treeOf(root, parsed);
  const outcome = flag === undefined ? releaseVersion(tree) : bootstrapAlpha(tree);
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
  process.exitCode = runCommand(cwd(), argv.slice(2));
}
