import { causeOf, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { BOOTSTRAP_FLAG, EXIT_FAILURE, EXIT_PASS, EXIT_USAGE, USAGE } from './constants.ts';
import { bootstrapAlpha, releaseVersion } from './release.ts';
import { startCommand } from './start-command.ts';
import { TREE_USAGE, treeArgs, treeOf } from './tree-args.ts';

const runCommand = (root: string, args: readonly string[]): Op<number> =>
  op('release-version-command')(async (ctx) => {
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
    const outcome = flag === undefined ? await ctx.use(releaseVersion(tree)) : bootstrapAlpha(tree);
    if (outcome.kind !== 'ok') {
      console.error(errorMessage(causeOf(outcome)));
      return EXIT_FAILURE;
    }
    console.log(typeof outcome.value === 'string' ? outcome.value : outcome.value.join('\n'));
    return EXIT_PASS;
  });

startCommand(import.meta.filename, runCommand);
