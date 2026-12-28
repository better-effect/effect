import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { ActInput } from './finish-stage.ts';
import type { Held, Step } from './finish-common.ts';
import { allowedDiffStep } from './proposal-allowed.ts';
import { stagedAttributesStep } from './proposal-attributes.ts';
import { commitRecorded, retry, stop } from './proposal-common.ts';
import type { CommitInput } from './proposal-common.ts';

const LISTED_FILES = 10;
const NOTHING_LEFT_TEXT =
  'Your files and the generators of the director left no change to commit: the files hold the text of the last commit again. A generator writes its file from the sources, so an edit of that file by hand does not stay. Change a source, or go on with no `change`.';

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

function nothingStaged(a: ActInput, path: string): Op<boolean> {
  return op('nothing-staged')(async (inner) => {
    if (a.d.faults?.keepMainOutputs !== true) return false;
    const staged = await inner.use(attempt(a.d.git.stagedPaths(path)));
    return staged.kind === 'ok' && staged.value.length === 0;
  });
}

export function commitChecked(a: ActInput, held: Held, input: CheckedCommit): Op<Step, StateError> {
  return op<{ errors: StateError }>('commit-checked')(async (inner) => {
    const problem = await inner.use(indexProblem(a, held, input));
    if (problem !== undefined) return problem;
    const refused = await inner.use(allowedDiffStep(a, held, input.path));
    if (refused !== undefined) return refused;
    const unfit = await inner.use(stagedAttributesStep(a, held, input));
    if (unfit !== undefined) return unfit;
    const step = await inner.use(commitRecorded(a, held, input));
    if (step.kind === 'go') return { ...step, extra: input.notes };
    const at = await inner.use(attempt(a.d.git.head(input.path)));
    const unmoved = at.kind === 'ok' && at.value === input.head;
    return unmoved && (await inner.use(nothingStaged(a, input.path)))
      ? inner.use(retry(a, held, [NOTHING_LEFT_TEXT, ...input.notes].join(' ')))
      : step;
  });
}
