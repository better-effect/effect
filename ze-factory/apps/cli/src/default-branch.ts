import { timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CHECK_LIMIT_MS } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';

const BRANCH_NAME: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/u);
const REPOSITORY_NAME: Readonly<RegExp> = Object.freeze(
  /^(?!\.+\/)[A-Za-z0-9._-]+\/(?!\.+$)[A-Za-z0-9._-]+$/u,
);

export function branchNameOf(text: string): string | undefined {
  const name = text.trim();
  return BRANCH_NAME.test(name) && !name.includes('..') && !name.endsWith('/') ? name : undefined;
}

export function branchPart(defaultBranch: string | undefined): {
  readonly defaultBranch?: string;
} {
  return defaultBranch === undefined ? {} : { defaultBranch };
}

export function startBranchOf(
  deps: { readonly defaultBranch?: (repository: string) => Op<string | undefined> },
  repository: string,
): Op<string | undefined> {
  return op('start-branch')(async (ctx) => {
    if (deps.defaultBranch === undefined) return undefined;
    const read = await ctx.use(deps.defaultBranch(repository));
    return read === undefined ? undefined : branchNameOf(read);
  });
}

export function readDefaultBranch(exec: Exec, repository: string): Op<string | undefined> {
  return op('read-default-branch')(async (ctx) => {
    if (!REPOSITORY_NAME.test(repository)) return undefined;
    const read = await ctx.use(
      settle(
        timeout(
          exec({
            command: 'gh',
            args: ['api', `repos/${repository}`, '--jq', '.default_branch'],
            timeout: CHECK_LIMIT_MS,
          }),
          CHECK_LIMIT_MS,
        ),
      ),
    );
    return read.kind === 'ok' && read.value.code === 0
      ? branchNameOf(read.value.stdout)
      : undefined;
  });
}
