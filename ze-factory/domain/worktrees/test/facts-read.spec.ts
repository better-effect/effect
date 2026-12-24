import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { GitError, StateError } from '@better-effect/zf-model';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { factsReadOf } from '../src/facts-read.ts';
import type { WorktreeFacts } from '../src/worktree-plan.ts';

const FACTS: WorktreeFacts = {
  state: 'green',
  issue: 7,
  branch: 'issue-7',
  root: '/repo/.worktrees',
  local: undefined,
  remoteSha: undefined,
  pull: undefined,
  taken: new Set<string>(),
  continued: undefined,
};

function reading(
  outcome: 'facts' | GitError | StateError,
): Op<WorktreeFacts, GitError | StateError> {
  return op<{ errors: GitError | StateError }>('reading')(async (ctx) =>
    outcome === 'facts' ? Promise.resolve(FACTS) : Promise.resolve(ctx.fail(outcome)),
  );
}

describe('facts read: unit tests generated from this BDD description: Given a read of the facts of a worktree that may fail with a git error or a state error, When the read is turned into an answer, Then facts that were read come back as ok with the same facts, a git error gives not ok with its stderr, or its message when the stderr is empty, a state error gives not ok with its message, and no error leaves the answer as a failure', () => {
  it('[ADFR-01] facts that were read come back as ok with the same value (valid)', async () => {
    const answer = valueOf(await run(factsReadOf(reading('facts'))));
    expect(answer).toStrictEqual({ ok: true, value: FACTS });
  });

  it('[ADFR-02] a git error gives its stderr as the detail (invalid)', async () => {
    const error = new GitError({
      message: 'git failed',
      args: ['fetch'],
      stderr: 'fatal: no remote',
    });
    const answer = valueOf(await run(factsReadOf(reading(error))));
    expect(answer).toStrictEqual({ ok: false, detail: 'fatal: no remote' });
  });

  it('[ADFR-03] a git error with an empty stderr gives its message as the detail (exceptional)', async () => {
    const error = new GitError({ message: 'git failed', args: [], stderr: '' });
    const answer = valueOf(await run(factsReadOf(reading(error))));
    expect(answer).toStrictEqual({ ok: false, detail: 'git failed' });
  });

  it('[ADFR-04] a state error gives its message as the detail (invalid)', async () => {
    const error = new StateError({
      message: 'state.json: unreadable',
      file: 'state.json',
      problems: [],
    });
    const answer = valueOf(await run(factsReadOf(reading(error))));
    expect(answer).toStrictEqual({ ok: false, detail: 'state.json: unreadable' });
  });
});
