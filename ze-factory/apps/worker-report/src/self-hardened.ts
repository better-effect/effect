import { dirname } from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CONFIG_LIST_ARGS, configFindingsOf, listedAdminOf } from '@better-effect/zf-git';
import { realpathOf } from './airlocks/git.ts';
import { gitRunOf } from './airlocks/git-run.ts';
import { inspectOne } from './git-facts.ts';
import { selfText } from './render.ts';

const FAILURE = 1;
const PASS = 0;
const PREFIX = 'worker-report:';

export interface SelfInput {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly mainClone: string;
  readonly trackedOnly: boolean;
}

export interface SelfOutcome {
  readonly code: number;
  readonly text: string;
}

function realpathOr(folder: string): string {
  const real = realpathOf(folder);
  return real.kind === 'ok' ? real.value : folder;
}

function placeOf(
  common: string,
  main: string,
  cwd: string,
): { readonly root: string; readonly admin: string } | undefined {
  const start = realpathOr(cwd);
  let folder = start;
  for (;;) {
    const admin = folder === main && folder === start ? common : listedAdminOf(common, folder);
    if (admin !== undefined) return { root: folder, admin };
    const parent = dirname(folder);
    if (parent === folder) return undefined;
    folder = parent;
  }
}

export const hardenedSelf = (input: SelfInput): Op<SelfOutcome> =>
  op('hardenedSelf')(async (ctx) => {
    const open = gitRunOf(input.env);
    const clone = realpathOr(input.mainClone);
    const listedNone = {
      code: FAILURE,
      text: `${PREFIX} the main clone lists no git folder for ${input.cwd}`,
    };
    const answer = await open(clone, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    const common = answer.failed ? undefined : realpathOr(answer.stdout.trim());
    const place = common === undefined ? undefined : placeOf(common, clone, input.cwd);
    if (place === undefined) return listedNone;
    const pinned = gitRunOf(input.env, { admin: place.admin, worktree: place.root });
    const config = await pinned(place.root, CONFIG_LIST_ARGS);
    if (config.failed) return { code: FAILURE, text: `${PREFIX} the worktree cannot be read` };
    const found = configFindingsOf(config.stdout)[0];
    if (found !== undefined) {
      return {
        code: FAILURE,
        text: `${PREFIX} the git config of ${place.root} holds ${found.scope} ${found.key}, a key that can run code`,
      };
    }
    const worktree = await ctx.use(
      inspectOne({ path: place.root, branch: undefined }, pinned, input.trackedOnly, place.admin),
    );
    if (worktree === undefined) {
      return { code: FAILURE, text: `${PREFIX} the worktree cannot be read` };
    }
    const clean =
      worktree.changed.length === 0 && worktree.unpushed === 0 && worktree.broken === undefined;
    return { code: clean ? PASS : FAILURE, text: selfText(worktree) };
  });
