import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError, NOT_BUILT } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

type PlannedMembers = Pick<GitPort, 'configFindings' | 'pushSha' | 'mergeCheck' | 'listCommits'>;

function notBuilt(member: string): Op<never, GitError> {
  return op<{ errors: GitError }>(`git-${member}`)(async (ctx) =>
    Promise.resolve(
      ctx.fail(new GitError({ message: `${NOT_BUILT}: ${member}`, args: [], stderr: '' })),
    ),
  );
}

export function plannedMembers(): PlannedMembers {
  return {
    configFindings: () => notBuilt('configFindings'),
    pushSha: () => notBuilt('pushSha'),
    mergeCheck: () => notBuilt('mergeCheck'),
    listCommits: () => notBuilt('listCommits'),
  };
}
