import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, WorkState } from '@better-effect/zf-model';
import { allowedEffectsOf } from '@better-effect/zf-process-rules';
import { checkResult } from '../src/result.ts';
import type { ResultContext } from '../src/result.ts';
import type { FileFact } from '../src/result-files.ts';
import { SAMPLE_RUN, SAMPLE_RUN_DIR, sampleResult } from '@better-effect/zf-testkit';

const BODY = `${SAMPLE_RUN_DIR}/bodies/reply.md`;

function contextOf(state: WorkState, size = 100): ResultContext {
  const fact: FileFact = { kind: 'ok', size };
  return {
    runId: SAMPLE_RUN,
    state,
    issue: 3562,
    vendor: 'claude',
    runDir: SAMPLE_RUN_DIR,
    allowed: allowedEffectsOf(state),
    done: [],
    pickPosted: false,
    facts: new Map([[BODY, fact]]),
  };
}

function problemsOf(state: WorkState, effect: ResultEffect, size = 100): readonly string[] {
  const result = sampleResult({
    outcome: 'handed-off',
    releaseReason: 'handoff',
    effects: [effect],
  });
  return checkResult(result, contextOf(state, size)).map(
    (problem) => `${problem.path}: ${problem.message}`,
  );
}

const reply: ResultEffect = {
  kind: 'reply-thread',
  pr: 7,
  thread: 'PRRT_a',
  bodyFile: 'bodies/reply.md',
};
const resolve: ResultEffect = { kind: 'resolve-thread', pr: 7, thread: 'PRRT_a' };
const reopen: ResultEffect = { kind: 'reopen-thread', pr: 7, thread: 'PRRT_a' };
const draft: ResultEffect = { kind: 'convert-pr-to-draft' };

describe('thread effects in a result file: unit tests generated from this BDD description: Given the allowed effects of a state and the body file of a reply, When the result file with a thread effect is checked, Then the effect passes in the states that allow it and is refused by name in each other state, and the body file of a reply follows the rules of every body file', () => {
  it('[EFTH-30] a reply and a resolve pass in green, a resolve and a reopen pass in code review, a conversion passes in red (valid)', () => {
    expect(problemsOf('green', reply)).toStrictEqual([]);
    expect(problemsOf('green', resolve)).toStrictEqual([]);
    expect(problemsOf('code-review', resolve)).toStrictEqual([]);
    expect(problemsOf('code-review', reopen)).toStrictEqual([]);
    expect(problemsOf('red', draft)).toStrictEqual([]);
  });

  it('[EFTH-31] a thread effect in a state that does not allow it is refused by its kind and state (invalid)', () => {
    expect(problemsOf('plan', reply)).toStrictEqual([
      '/effects/0/kind: reply-thread is not allowed in plan',
    ]);
    expect(problemsOf('code-review', reply)).toStrictEqual([
      '/effects/0/kind: reply-thread is not allowed in code-review',
    ]);
    expect(problemsOf('green', reopen)).toStrictEqual([
      '/effects/0/kind: reopen-thread is not allowed in green',
    ]);
    expect(problemsOf('merge', draft)).toStrictEqual([
      '/effects/0/kind: convert-pr-to-draft is not allowed in merge',
    ]);
  });

  it('[EFTH-32] a reply with an empty body file is refused like any body file (exceptional)', () => {
    expect(problemsOf('green', reply, 0)).toStrictEqual([
      '/effects/0/bodyFile: bodies/reply.md must hold 1 to 65536 bytes, it holds 0',
    ]);
  });
});
