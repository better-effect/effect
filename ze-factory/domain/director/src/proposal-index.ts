import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { ActInput } from './finish-stage.ts';
import type { Held, Step } from './finish-common.ts';
import { commitRecorded, stop } from './proposal-common.ts';
import type { CommitInput } from './proposal-common.ts';

const LISTED_FILES = 10;

export interface CheckedCommit extends CommitInput {
  readonly allowed: readonly string[];
  readonly notes: readonly string[];
}

function indexProblem(a: ActInput, held: Held, input: CheckedCommit): Op<Step | undefined> {
  return op('index-problem')(async (inner) => {
    const { d } = a;
    const { path, head, allowed } = input;
    const staged = await inner.use(attempt(d.git.stagedPaths(path)));
    const at = await inner.use(attempt(d.git.head(path)));
    if (staged.kind !== 'ok' || at.kind !== 'ok') return stop('director-commit-failed');
    const foreign = staged.value
      .filter((each) => !each.regular || !allowed.includes(each.path))
      .map((each) => each.path);
    const moved = at.value !== head;
    if (foreign.length === 0 && !moved) return undefined;
    d.log.event({
      slot: held.slot.slot,
      runId: held.run.runId,
      event: 'index-changed',
      detail: { files: foreign.slice(0, LISTED_FILES), count: foreign.length, moved },
    });
    return stop('worktree-changed-outside-director');
  });
}

export function commitChecked(a: ActInput, held: Held, input: CheckedCommit): Op<Step, StateError> {
  return op<{ errors: StateError }>('commit-checked')(async (inner) => {
    const problem = await inner.use(indexProblem(a, held, input));
    if (problem !== undefined) return problem;
    const step = await inner.use(commitRecorded(a, held, input));
    return step.kind === 'go' ? { ...step, extra: input.notes } : step;
  });
}
