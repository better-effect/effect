import { ok, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { PullCheck, WorkOrder } from '@better-effect/zf-model';
import { runFilesOf } from '@better-effect/zf-state';
import {
  SAMPLE_ISSUE,
  SAMPLE_RUN_DIR,
  SAMPLE_SHA,
  fakeFiles,
  fakeLog,
  sampleOrder,
} from '@better-effect/zf-testkit';
import type { Prepared } from '@better-effect/zf-work-order';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { madeOf } from '../src/loop-base.ts';
import { MADE_FILE, madeText } from '../src/finish-made.ts';
import { RED_CHECKS_STEP, withRedChecks } from '../src/red-checks.ts';
import { rerunBody } from '../src/red-check-text.ts';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const RUN = 55;
const LINK = `https://github.com/o/r/actions/runs/${String(RUN)}/job/9`;
const AT = '2026-12-26T10:00:00.1234567Z';
const FAILED_LOG = `Tests\tRun tests\t${AT} FAIL test/a.spec.ts`;
const LOST_LOG = `Tests\tSet up job\t${AT} The runner has received a shutdown signal.`;
const CHECK: PullCheck = { name: 'Tests', status: 'failure', link: LINK, runId: RUN };
const PULL = {
  number: 7,
  branch: `issue-${String(SAMPLE_ISSUE)}`,
  headSha: SAMPLE_SHA,
  draft: false,
};

function orderedOf(patch: Partial<WorkOrder> = {}, running = 0, step = RED_CHECKS_STEP): Prepared {
  const base = sampleOrder({ state: 'code-review', pull: PULL, ...patch });
  return {
    kind: 'ordered',
    order: {
      ...base,
      facts: { ...base.facts, failedChecks: ['Tests'], runningChecks: running },
    },
    targetBranch: PULL.branch,
    step,
    note: undefined,
    stageSince: null,
  };
}

interface Inputs {
  readonly log?: string;
  readonly checks?: string;
  readonly comments?: string;
  readonly onMain?: readonly string[];
}

async function returned(prepared: Prepared, inputs: Inputs = {}) {
  const files = fakeFiles();
  const port = runFilesOf(files.runs);
  const checks = { checks: [{ name: 'Tests', state: 'failure', link: LINK }] };
  const texts = {
    'pr-checks.json': inputs.checks ?? JSON.stringify(checks),
    'files-changed.txt': 'packages/kernel/src/a.ts\n',
    'issue-comments.json': inputs.comments ?? '[]',
    ...(inputs.log === undefined ? {} : { [`failed-logs/${String(RUN)}.log`]: inputs.log }),
  };
  for (const [name, text] of Object.entries(texts)) {
    await run(port.writeText(`${SAMPLE_RUN_DIR}/inputs/${name}`, text));
  }
  const log = fakeLog();
  const { onMain } = inputs;
  const main =
    onMain === undefined ? {} : { mainRed: () => async () => Promise.resolve(ok(onMain)) };
  const made = valueOf(await run(withRedChecks({ files: port, log, ...main }, prepared)));
  const body = async (name: string): Promise<string> =>
    valueOf(await run(port.readText(`${SAMPLE_RUN_DIR}/bodies/${name}`))) ?? '';
  return { made, body, events: log.events.map((event) => event.event) };
}

function benchSeed(): FinishSeed {
  return {
    state: 'code-review',
    labels: ['stage:code-review'],
    pulls: [
      {
        ...PULL,
        title: 't',
        url: 'https://github.com/b/e/pull/7',
        body: `Closes #${String(SAMPLE_ISSUE)}`,
        state: 'open',
        mergeable: 'MERGEABLE',
        mergeState: 'clean',
        headRepository: 'octo/repo',
        trusted: true,
        checks: [CHECK],
        reviews: [],
        reviewComments: [],
      },
    ],
  };
}

function commentsOf(bench: FinishBench): readonly string[] {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
}

async function finishedWith(inputs: Inputs, resume: boolean): Promise<FinishBench> {
  const { made, body } = await returned(orderedOf(), inputs);
  if (made.kind !== 'no-model') return finishBench(benchSeed());
  const result = madeOf(made.result);
  const bench = finishBench(benchSeed());
  await prepareFiles(bench, benchSeed(), {
    'bodies/ci-red.md': await body('ci-red.md'),
    'bodies/ci-rerun.md': await body('ci-rerun.md'),
  });
  await run(bench.files.runs.remove(`${SAMPLE_RUN_DIR}/result.json`));
  if (result === undefined) return bench;
  if (resume) {
    const text = madeText(bench.input.result.runId, result);
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, MADE_FILE, text));
    await runFinish(bench);
  } else await runFinish(bench, { from: 'made', made: result });
  return bench;
}

describe('a PR with red checks in code review: unit tests generated from this BDD description: Given an order of code review whose entry is the return of a PR with a failed check, When the runner reads the checks, Then it writes the marker with the failed step and returns the item to green with no model (RDCK-01), it returns also when the log is not readable (RDCK-02), it starts a run again once when only the CI machine failed and returns the item the second time (RDCK-03, RDCK-04), it waits for running checks before a rerun (RDCK-05), another entry, another state, no PR or no readable check keeps the session (RDCK-06), and the finish posts the marker and moves the label, also after a crash of the runner (RDCK-07, RDCK-08)', () => {
  it('[RDCK-01] a failed test returns the item to green with the check, the step and the log (valid)', async () => {
    const { made, body, events } = await returned(orderedOf(), { log: FAILED_LOG });
    expect(made).toMatchObject({
      kind: 'no-model',
      result: {
        outcome: 'handed-off',
        releaseReason: 'handoff',
        effects: [
          { kind: 'comment', marker: 'failed-check' },
          { kind: 'swap-state-label', to: 'green', row: 'code-failed-check' },
        ],
      },
    });
    const text = await body('ci-red.md');
    expect(text.startsWith('CI RED Tests\n')).toBe(true);
    expect(text).toContain('- Failed step: `Run tests`');
    expect(text).toContain('FAIL test/a.spec.ts');
    expect(events).toStrictEqual(['red-checks-returned']);
  });

  it('[RDCK-02] an unread log returns the item and says where green finds it (exceptional)', async () => {
    for (const log of ['request failed: outage: down\n', undefined]) {
      const { made, body } = await returned(orderedOf(), log === undefined ? {} : { log });
      expect(made).toMatchObject({ kind: 'no-model', result: { releaseReason: 'handoff' } });
      expect(await body('ci-red.md')).toContain('could not be read');
    }
  });

  it('[RDCK-03] a lost CI machine starts the run again and keeps the state (valid)', async () => {
    const { made, body } = await returned(orderedOf(), { log: LOST_LOG });
    expect(made).toMatchObject({
      kind: 'no-model',
      result: {
        releaseReason: 'waiting',
        effects: [
          { kind: 'rerun-failed-jobs', run: RUN },
          { kind: 'comment', marker: 'none' },
        ],
      },
    });
    expect(await body('ci-rerun.md')).toBe(rerunBody(RUN, SAMPLE_SHA));
  });

  it('[RDCK-04] the second time the item goes back, and only a trusted comment counts as the first time (invalid)', async () => {
    const said = (trusted: boolean): string =>
      JSON.stringify([{ body: rerunBody(RUN, SAMPLE_SHA), trusted }]);
    const again = await returned(orderedOf(), { log: LOST_LOG, comments: said(true) });
    expect(again.made).toMatchObject({ result: { releaseReason: 'handoff' } });
    expect(await again.body('ci-red.md')).toContain('started run 55 again once');
    const other = await returned(orderedOf(), { log: LOST_LOG, comments: said(false) });
    expect(other.made).toMatchObject({ result: { releaseReason: 'waiting' } });
  });

  it('[RDCK-05] a rerun waits for the checks that still run (valid)', async () => {
    const { made } = await returned(orderedOf({}, 2), { log: LOST_LOG });
    expect(made).toMatchObject({ result: { releaseReason: 'waiting', effects: [] } });
  });

  it('[RDCK-06] another entry, another state, no PR or no readable check keeps the order for a session (invalid, exceptional)', async () => {
    const kept: readonly (readonly [Prepared, Inputs])[] = [
      [orderedOf({}, 0, 'review-code'), { log: FAILED_LOG }],
      [orderedOf({ state: 'merge' }), { log: FAILED_LOG }],
      [orderedOf({ pull: null }), { log: FAILED_LOG }],
      [orderedOf(), { log: FAILED_LOG, checks: 'not json' }],
      [
        orderedOf(),
        { log: FAILED_LOG, checks: '{"checks":[3,{"name":"Tests","state":"success"}]}' },
      ],
      [{ kind: 'stopped', worktree: undefined }, {}],
    ];
    for (const [prepared, inputs] of kept) {
      const { made, events } = await returned(prepared, inputs);
      expect(made).toBe(prepared);
      expect(events).toStrictEqual([]);
    }
  });

  it('[RDCK-09] a check that fails on main too does not return the PR, and a check that fails only in the PR does (valid, invalid)', async () => {
    const waits = await returned(orderedOf(), { log: FAILED_LOG, onMain: ['Tests'] });
    expect(waits.made).toMatchObject({ result: { releaseReason: 'waiting', effects: [] } });
    expect(await waits.body('ci-red.md')).toBe('');
    const own = await returned(orderedOf(), { log: FAILED_LOG, onMain: [] });
    expect(own.made).toMatchObject({ result: { releaseReason: 'handoff' } });
  });

  it('[RDCK-07] the finish posts the marker and moves the label to green (valid)', async () => {
    const bench = await finishedWith({ log: FAILED_LOG }, false);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:green']);
    expect(commentsOf(bench).some((body) => body.startsWith('CI RED Tests'))).toBe(true);
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[RDCK-08] a runner that crashed before the effects goes on from made.json, although the order file is there (exceptional)', async () => {
    const bench = await finishedWith({ log: FAILED_LOG }, true);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:green']);
    const rerun = await finishedWith({ log: LOST_LOG }, true);
    expect(rerun.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:code-review']);
    expect(commentsOf(rerun).some((body) => body === rerunBody(RUN, SAMPLE_SHA))).toBe(true);
  });
});
