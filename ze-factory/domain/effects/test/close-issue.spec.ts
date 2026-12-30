import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { ResultEffect } from '@better-effect/zf-model';
import type { WriteJob } from '../src/effect-types.ts';
import { writeRetrying } from '../src/effect-retry.ts';
import { seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';

const URL_0 = 'https://example.test/c/1';
const TEXT = `Verified: ${URL_0}`;
const CLOSE: ResultEffect = {
  kind: 'close-issue',
  reason: 'completed',
  comment: 'Verified: {{url:0}}',
};

function jobOf(bench: Bench): WriteJob {
  return {
    d: bench.deps,
    i: bench.input,
    index: 1,
    effect: CLOSE,
    body: '',
    refs: { issues: new Map(), urls: new Map([[0, URL_0]]) },
    pull: undefined,
    prHead: undefined,
  };
}

function benchOf(): Bench {
  return seedBench({ state: 'plan-review' });
}

async function closed(bench: Bench): Promise<string> {
  const done = await run(writeRetrying(jobOf(bench), 'close-issue-1'));
  return done.kind === 'ok' ? done.value.kind : done.kind;
}

function writesOf(bench: Bench): readonly string[] {
  return bench.tracker.calls
    .map((call) => call.method)
    .filter((name) => name === 'postComment' || name === 'closeIssue');
}

function textsOf(bench: Bench): number {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).filter((each) => each.body === TEXT).length;
}

describe('close of an issue: unit tests generated from this BDD description: Given a close-issue effect with a comment, When the runner writes it, Then it posts the comment and closes in two writes, a close that is refused or a comment whose answer is lost is tried again with no second comment, a comment that fails leaves the issue open, and an issue that is closed already gets no write', () => {
  it('[CLI-01] the comment goes first with its url filled in, and then the issue is closed (valid)', async () => {
    const bench = benchOf();
    expect(await closed(bench)).toBe('ok');
    expect(writesOf(bench)).toStrictEqual(['postComment', 'closeIssue']);
    expect(textsOf(bench)).toBe(1);
    expect(bench.tracker.issueOf(SAMPLE_ISSUE)?.state).toBe('closed');
  });

  it('[CLI-02] a close that a limit refuses after the comment landed is sent again alone (exceptional)', async () => {
    const bench = benchOf();
    bench.tracker.failNext('closeIssue', 'rate-limited');
    expect(await closed(bench)).toBe('ok');
    expect(writesOf(bench)).toStrictEqual(['postComment', 'closeIssue', 'closeIssue']);
    expect(textsOf(bench)).toBe(1);
  });

  it('[CLI-03] a comment that landed with a lost answer is found and not posted again (exceptional)', async () => {
    const bench = benchOf();
    bench.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    expect(await closed(bench)).toBe('ok');
    expect(writesOf(bench)).toStrictEqual(['postComment', 'closeIssue']);
    expect(textsOf(bench)).toBe(1);
  });

  it('[CLI-04] a comment that is refused for good leaves the issue open (invalid)', async () => {
    const bench = benchOf();
    for (let each = 0; each < 20; each += 1) {
      bench.tracker.failNext('postComment', 'permission-denied');
    }
    expect(await closed(bench)).toBe('used-up');
    expect(writesOf(bench)).not.toContain('closeIssue');
    expect(bench.tracker.issueOf(SAMPLE_ISSUE)?.state).toBe('open');
  });

  it('[CLI-05] an issue that is closed already gets no comment and no close (invalid)', async () => {
    const bench = benchOf();
    await run(bench.tracker.closeIssue(SAMPLE_ISSUE, 'completed'));
    expect(await closed(bench)).toBe('ok');
    expect(writesOf(bench)).toStrictEqual(['closeIssue']);
    expect(textsOf(bench)).toBe(0);
  });
});
