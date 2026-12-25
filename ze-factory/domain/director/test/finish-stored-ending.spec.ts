import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { sampleRun, SAMPLE_ISSUE, SAMPLE_RUN } from '@better-effect/zf-testkit';
import { endingOf } from '../src/finish-common.ts';
import { ENDING_FILE, endingText, storedEndingOf } from '../src/finish-close-ending.ts';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const FULL = endingOf({
  outcome: 'failed',
  releaseReason: 'stopped',
  cause: 'effect-refused',
  routeLine: 'a route',
  made: false,
  noWrite: false,
  kept: true,
  moved: true,
  toPlan: false,
  modelCause: true,
  retry: 'retry in x: outage add-label attempt 3 of 3',
  stop: 'effect 1 was refused',
  reason: 'why',
  extra: ['note one', 'note two'],
  keepWorktree: true,
  read: ['ai-sdlc/a.md'],
  offPath: [{ kind: 'search', file: 'b.md', missing: 'the rule' }],
  summary: 'A summary.',
});

function traceOf(bench: FinishBench): string {
  return (
    bench.tracker
      .commentsOf(SAMPLE_ISSUE)
      .map((comment) => comment.body)
      .find((body) => body.startsWith('TRACE')) ?? ''
  );
}

async function crashedThenFinished(seed: FinishSeed): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed);
  let fired = false;
  bench.tracker.before('postComment', () => {
    if (!fired) {
      fired = true;
      panic('crash');
    }
  });
  await runFinish(bench);
  expect(fired).toBe(true);
  for (let again = 0; again < 3; again += 1) {
    const end = await runFinish(bench);
    if (end.kind === 'finished') break;
  }
  return bench;
}

describe('finish stored ending: unit tests generated from this BDD description: Given a run whose finish crashed after the ending was chosen, When the finish runs again, Then the ending comes back from ending.json with its class, read list, stop line and retry line (STE-01, STE-02); Given an ending.json of another run or a broken file, Then the file is ignored and the stored outcome, cause and reason are used (STE-03, STE-04)', () => {
  it('[STE-01] a crash after the ending was written keeps a model cause "stopped" as model-reported, not stopped-by-person (valid)', async () => {
    const bench = await crashedThenFinished({
      state: 'plan',
      effects: [],
      result: {
        outcome: 'failed',
        releaseReason: 'stopped',
        cause: 'stopped',
        trace: { read: ['ai-sdlc/a.md'], offPath: [] },
      },
    });
    expect(traceOf(bench)).toContain('class=model-reported');
    expect(traceOf(bench)).toContain('read: a.md');
  });

  it('[STE-02] the text of an ending restores every field, with the text fields cut at 500 characters (valid)', () => {
    const run = sampleRun({ outcome: 'failed' });
    const back = storedEndingOf(endingText(run.runId, FULL), run);
    expect(back).toStrictEqual(FULL);
    const long = storedEndingOf(endingText(run.runId, { ...FULL, cause: 'c'.repeat(900) }), run);
    expect(long?.cause).toHaveLength(500);
  });

  it('[STE-03] an ending of another run id, or of another outcome, is ignored (invalid)', () => {
    const run = sampleRun({ outcome: 'failed' });
    expect(storedEndingOf(endingText('other-run', FULL), run)).toBeUndefined();
    expect(
      storedEndingOf(endingText(SAMPLE_RUN, FULL), sampleRun({ outcome: 'stopped' })),
    ).toBeUndefined();
    expect(
      storedEndingOf(endingText(SAMPLE_RUN, FULL), sampleRun({ outcome: null })),
    ).toBeUndefined();
  });

  it('[STE-04] a broken file, a file with the wrong version and a missing file are ignored (exceptional)', () => {
    const run = sampleRun({ outcome: 'failed' });
    expect(storedEndingOf('{not json', run)).toBeUndefined();
    expect(storedEndingOf('[]', run)).toBeUndefined();
    expect(storedEndingOf(JSON.stringify({ version: 2, runId: run.runId }), run)).toBeUndefined();
    expect(storedEndingOf(undefined, run)).toBeUndefined();
    expect(ENDING_FILE).toBe('ending.json');
  });
});
