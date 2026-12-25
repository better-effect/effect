import { map, recover } from '@better-effect/core';
import type { Op } from '@better-effect/kernel';
import type { GitError, StateError } from '@better-effect/zf-model';
import type { WorktreeFacts } from './worktree-plan.ts';

export type FactsRead =
  | { readonly ok: true; readonly value: WorktreeFacts }
  | { readonly ok: false; readonly detail: string };

export function factsReadOf(read: Op<WorktreeFacts, GitError | StateError>): Op<FactsRead> {
  return recover(
    map(read, (value): FactsRead => ({ ok: true, value })),
    {
      GitError: (error: GitError): FactsRead => ({
        ok: false,
        detail: error.stderr === '' ? error.message : error.stderr,
      }),
      StateError: (error: StateError): FactsRead => ({ ok: false, detail: error.message }),
    },
  );
}
