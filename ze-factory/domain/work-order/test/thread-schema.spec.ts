import { describe, expect, it } from '@rstest/core';
import { resultProblems } from '../src/result-schema.ts';
import { sampleResult } from '@better-effect/zf-testkit';

const NO_MATCH = '#/effects/0: matches 0 of 19 alternatives of oneOf, expected exactly 1';

function problemsOf(effect: unknown): readonly string[] {
  return resultProblems({ ...sampleResult(), effects: [effect] });
}

describe('thread effect schema: unit tests generated from this BDD description: Given a result file with a reply-thread, resolve-thread, reopen-thread or convert-pr-to-draft effect, When the schema of the result checks it, Then an effect with all its fields passes and an effect with a missing field, a wrong type or an unknown kind is refused with the exact message', () => {
  it('[RSTH-01] a reply, a resolve, a reopen and a conversion to draft with all their fields pass (valid)', () => {
    expect(
      problemsOf({ kind: 'reply-thread', pr: 12, thread: 'PRRT_a', bodyFile: 'bodies/r.md' }),
    ).toStrictEqual([]);
    expect(problemsOf({ kind: 'resolve-thread', pr: 12, thread: 'PRRT_a' })).toStrictEqual([]);
    expect(problemsOf({ kind: 'reopen-thread', pr: 12, thread: 'PRRT_a' })).toStrictEqual([]);
    expect(problemsOf({ kind: 'convert-pr-to-draft' })).toStrictEqual([]);
  });

  it('[RSTH-02] a reply with no body file, a resolve with no thread and a reopen with no PR are refused with the exact message (invalid)', () => {
    expect(problemsOf({ kind: 'reply-thread', pr: 12, thread: 'PRRT_a' })).toStrictEqual([
      NO_MATCH,
    ]);
    expect(problemsOf({ kind: 'resolve-thread', pr: 12 })).toStrictEqual([NO_MATCH]);
    expect(problemsOf({ kind: 'reopen-thread', thread: 'PRRT_a' })).toStrictEqual([NO_MATCH]);
  });

  it('[RSTH-03] a PR number that is a string or a fraction, and a thread that is a number, are refused (invalid)', () => {
    expect(problemsOf({ kind: 'resolve-thread', pr: '12', thread: 'PRRT_a' })).toStrictEqual([
      NO_MATCH,
    ]);
    expect(problemsOf({ kind: 'resolve-thread', pr: 1.5, thread: 'PRRT_a' })).toStrictEqual([
      NO_MATCH,
    ]);
    expect(problemsOf({ kind: 'reopen-thread', pr: 12, thread: 7 })).toStrictEqual([NO_MATCH]);
  });

  it('[RSTH-04] a close cousin of a thread kind is no effect at all (exceptional)', () => {
    expect(problemsOf({ kind: 'resolve-threads', pr: 12, thread: 'PRRT_a' })).toStrictEqual([
      NO_MATCH,
    ]);
    expect(problemsOf({ kind: 'convert-to-draft' })).toStrictEqual([NO_MATCH]);
  });
});
