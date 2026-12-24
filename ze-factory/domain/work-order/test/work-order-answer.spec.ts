import { describe, expect, it } from '@rstest/core';
import { renderOrder } from '../src/work-order-text.ts';
import { renderFollowUp } from '../src/follow-up-text.ts';
import { sampleOrder } from '@better-effect/zf-testkit';

const WORKTREE = {
  path: '/main/.worktrees/x',
  branch: null,
  detached: true,
  baseSha: 'b'.repeat(40),
} as const;

function textOf(patch: Parameters<typeof sampleOrder>[0]): string {
  return renderOrder(sampleOrder(patch));
}

describe('the state texts of a work order: unit tests generated from this BDD description: Given a work order of a state, When it is rendered, Then the last answer line names the gates of a red or green state and the shared follow-up budget (WOA-01), a green order leaves the preflight to CI (WOA-01B), a red order names red-proof in place of the preflight and leaves the full preflight to CI at GREEN (WOA-01C), an order whose prepare failed on the branch tells the model to fix the branch first (WOA-01D), a detached worktree is pushed only by an order that allows a push (WOA-02), an order with no PR in a state that expects one says so (WOA-03), the search request and the route line say what the tracker gave (WOA-04), a red order says what counts as a red failure (WOA-05), and a follow-up has a heading with its number (WOA-06), and an order of a workflow says what the field verification must hold, for which effects, and which evidence the kind of work asks for (WOA-08, WOA-09), and a plan order names the input that holds the sha of origin/main for the Base line (WOA-10)', () => {
  it('[WOA-01] a red or green order names its gates and the follow-ups that they share, and another state names only the refused effect and the wrong file (valid)', () => {
    const red = textOf({ state: 'red' });
    expect(red).toContain(
      'After your result the agent-director runs the gates of red: clean-tree, has-commits, remote-moved, red-scope, clean-room, vocabulary, red-proof, red-lint-types. A failed gate or a refused effect comes back to you as a follow-up. These share at most 3 follow-ups in one run. The gate red-proof runs only the specs that your RED commits change. Each new case must fail on a stub or on an assertion. The full preflight runs in CI at GREEN. A wrong result file has its own budget: at most 5 follow-ups in one run, which use up no round of the others.',
    );
    const green = textOf({ state: 'green' });
    expect(green).toContain(
      'runs the gates of green: clean-tree, has-commits, remote-moved, main-merge, frozen-paths',
    );
    const plan = textOf({ state: 'plan' });
    expect(plan).toContain(
      'A refused effect comes back to you as a follow-up, at most 3 times in one run. A wrong result file has its own budget: at most 5 follow-ups in one run, which use up no round of the others.',
    );
    expect(plan).not.toContain('runs the gates');
  });

  it('[WOA-01B] a green order lists the local gates without the preflight and says that CI runs the preflight on the pushed head and a red CI sends the item back to green (valid)', () => {
    const green = textOf({ state: 'green' });
    expect(green).toContain(
      'runs the gates of green: clean-tree, has-commits, remote-moved, main-merge, frozen-paths, clean-room, vocabulary, lint-types. A failed gate',
    );
    expect(green).toContain(
      'The preflight runs in CI on the pushed head, not in the runner. A red CI sends the item back to green.',
    );
    expect(textOf({ state: 'red' })).not.toContain('not in the runner');
  });

  it('[WOA-01C] a red order lists red-proof in place of the preflight and says that red-proof runs only the changed specs and the full preflight runs in CI at GREEN (valid)', () => {
    const red = textOf({ state: 'red' });
    expect(red).toContain(
      'runs the gates of red: clean-tree, has-commits, remote-moved, red-scope, clean-room, vocabulary, red-proof, red-lint-types. A failed gate',
    );
    expect(red).toContain(
      'The gate red-proof runs only the specs that your RED commits change. Each new case must fail on a stub or on an assertion. The full preflight runs in CI at GREEN.',
    );
    expect(red).not.toContain('vocabulary, preflight');
    expect(textOf({ state: 'green' })).not.toContain('red-proof');
  });

  it('[WOA-01D] an order with the prepare fault input tells the model to read it and fix the branch first, and an order without it says nothing of it (valid, invalid)', () => {
    const fault = {
      name: 'prepare-failed.md',
      path: 'inputs/prepare-failed.md',
      what: 'The prepare build of the worktree failed on files that your branch changes. Fix them first.',
    };
    const red = textOf({ state: 'red', worktree: WORKTREE, inputs: [fault] });
    expect(red).toContain(
      'The prepare failed on your branch: fix it. Read `inputs/prepare-failed.md` first.',
    );
    expect(textOf({ state: 'red', worktree: WORKTREE })).not.toContain('The prepare failed');
  });

  it('[WOA-02] a detached worktree is pushed by the agent-director only when the order allows a push (valid, invalid)', () => {
    const write = textOf({ state: 'red', worktree: WORKTREE, allowedEffects: ['push', 'comment'] });
    expect(write).toContain('detached (the agent-director pushes it to');
    const review = textOf({ state: 'red-review', worktree: WORKTREE, allowedEffects: ['comment'] });
    expect(review).toContain('detached; nothing in it is pushed');
    expect(review).not.toContain('the agent-director pushes it');
  });

  it('[WOA-03] an order with no PR in red, green, code review or merge says that no PR exists yet, and plan does not (valid, invalid)', () => {
    for (const state of ['red', 'green', 'code-review', 'merge'] as const) {
      expect(textOf({ state, pull: null })).toContain('No PR exists for this item yet.');
    }
    expect(textOf({ state: 'plan', pull: null })).not.toContain('No PR exists');
  });

  it('[WOA-04] the search request names GitHub search words and the route line says that the agent-director chose it (valid)', () => {
    const text = textOf({ state: 'plan' });
    expect(text).toContain(
      '`search` with `query` (GitHub search words, for example `is:pr head:issue-391`, at most 20 issues or PRs)',
    );
    expect(text).toContain(
      'The agent-director chose this route line from the data of the tracker:',
    );
    expect(text).toContain('Start at the entry file.');
  });

  it('[WOA-05] a red order says that a RED failure is a failure inside a case that the change adds (valid)', () => {
    expect(textOf({ state: 'red' })).toContain(
      'The gate then needs at least one failure inside a test case that your change adds. A spec that fails while it loads counts as RED when every error is `NotImplemented` from a stub of your change. Any other load error is refused. An old case may fail on a stub or on an assertion: it is accepted with this flag, and it is no RED failure by itself. Name it in the ready marker as "passed before, fails on the stub". An old case that fails with another error is refused: fix the change.',
    );
  });

  it('[WOA-06] a follow-up has the heading of its number (valid)', () => {
    const text = renderFollowUp(sampleOrder(), 3, {
      kind: 'refused',
      lines: ['x'],
      effectsDone: 0,
    });
    expect(text).toContain(`# Work order ${sampleOrder().runId}, follow-up 3`);
  });

  it('[WOA-07] a waived independence says that the review is no independent review, and another level says nothing of it (valid, invalid)', () => {
    const base = sampleOrder({ state: 'red-review' });
    const waived = renderOrder({ ...base, facts: { ...base.facts, independence: 'waived' } });
    expect(waived).toContain('Independence of your review: waived.');
    expect(waived).toContain('This review runs under --any-reviewer. It is no independent review.');
    const cross = renderOrder({ ...base, facts: { ...base.facts, independence: 'cross-vendor' } });
    expect(cross).not.toContain('--any-reviewer');
  });

  it('[WOA-08] [regression] the answer part of a workflow order names the field verification, the effects that need it, the words of the refusal and the evidence of the kind of work (valid)', () => {
    const text = textOf({
      state: 'plan',
      worktree: null,
      workflow: { name: 'Bug fixes', expedited: false },
      allowedEffects: ['comment', 'edit-issue-body', 'swap-state-label', 'close-issue'],
    });
    const part = text.slice(text.indexOf('## How you answer'));
    expect(part).toContain(
      '- `verification`: one text of 1 to 2000 characters at the top level of the file, next to `summary`. A result that holds one of these effects needs it: `swap-state-label`, `close-issue`. The agent-director refuses such a result when `verification` is missing or empty, with the words "Describe the evidence in verification". The check accepts any text that is not empty.',
    );
    expect(part).toContain(
      'Write the evidence that you checked: name each input file and each report of the director that you read, and what each showed. For the kind of work Bug fixes: Show how to reproduce the bug and the expected and actual behavior.',
    );
    expect(part).toContain('A result with none of these effects needs no `verification`.');
    expect(part.indexOf('- `verification`')).toBeLessThan(part.indexOf('- `effects`'));
    expect(text).toContain('include the field `verification` in the result file');
  });

  it('[WOA-09] the evidence follows the kind of the order, and an order with no workflow or with no effect that needs evidence has no verification line (valid, invalid, exceptional)', () => {
    const flow = { name: 'Delivery', expedited: false };
    const write = textOf({ state: 'green', worktree: WORKTREE, workflow: flow });
    expect(write).toContain('needs it: `swap-state-label`, `push`.');
    expect(write).toContain('name the commit that the director confirmed');
    const review = textOf({
      state: 'red-review',
      worktree: WORKTREE,
      workflow: flow,
      allowedEffects: ['comment', 'swap-state-label'],
    });
    expect(review).toContain('name what you compared with what');
    expect(textOf({ state: 'plan' })).not.toContain('- `verification`');
    expect(
      textOf({ state: 'decide', workflow: flow, allowedEffects: ['comment', 'add-label'] }),
    ).not.toContain('- `verification`');
    expect(
      textOf({ state: 'plan', workflow: { name: 'No such kind', expedited: false } }),
    ).not.toContain('- `verification`');
  });

  it('[WOA-10] [regression] a plan order says where the sha of origin/main for the Base line stands: the measurement index first, then the branch file; another state and a plan order with neither input say nothing of it (valid, invalid, exceptional)', () => {
    const index = { name: 'measurements.md', path: 'inputs/measurements.md', what: 'the index' };
    const branch = { name: 'branch.md', path: 'inputs/branch.md', what: 'the branch' };
    const both = textOf({ state: 'plan', worktree: null, inputs: [branch, index] });
    expect(both).toContain(
      'The `Base:` line of a plan holds the full sha of `origin/main`. Take it from the first paragraph of `inputs/measurements.md` ("The commit of `origin/main` is"), or when that names no sha from the line `origin/main:` of `inputs/branch.md`. Search no other file for it, and ask for no scratch worktree to learn it.',
    );
    expect(both.indexOf('The `Base:` line')).toBeLessThan(both.indexOf('## Your inputs'));
    expect(textOf({ state: 'plan', worktree: null, inputs: [branch] })).toContain(
      'Take it from the line `origin/main:` of `inputs/branch.md`. Search',
    );
    expect(textOf({ state: 'plan-review', worktree: null, inputs: [branch, index] })).not.toContain(
      'The `Base:` line',
    );
    expect(textOf({ state: 'plan', worktree: null, inputs: [] })).not.toContain('The `Base:` line');
  });
});
