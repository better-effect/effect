import { fakeClock, op, panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { allowedEffectsOf } from '@better-effect/zf-effects';
import type { Gate } from '@better-effect/zf-effects';
import type { Marker } from '@better-effect/zf-process-rules';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import {
  SAMPLE_ISSUE,
  SAMPLE_RUN_DIR,
  SAMPLE_TIME,
  fakeExec,
  fakeGit,
  fakeLog,
  fakeTracker,
  sampleIssue,
  sampleResult,
} from '@better-effect/zf-testkit';
import type { GitSeed } from '@better-effect/zf-testkit';
import type { PlanRefreshed } from '@better-effect/zf-work-order';
import { MADE_FILE, madeText } from '../src/finish-made.ts';
import { madeOf } from '../src/loop-base.ts';
import { PLAN_DRIFT_BODY, planRefreshOf } from '../src/plan-refresh.ts';
import { PLAN_REFRESH_FILE, planRefreshLines } from '../src/plan-refresh-record.ts';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BASE = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const SPAN = { base: BASE, main: MAIN };
const PLAN = `Base: ${BASE}\n`;
const MOVED = `Base: ${MAIN}\n`;
const NONE = { case: 'none', ...SPAN };
const MECHANICAL = {
  case: 'mechanical',
  ...SPAN,
  notes: ['note: src/a.ts:3 is now src/a.ts:4 (same text).'],
  body: MOVED,
};
const REAL = {
  case: 'real',
  ...SPAN,
  files: ['src/a.ts', 'src/b.ts'],
  details: ['src/a.ts (changed in #7)', 'src/b.ts (gone from main)'],
};
const PLAN_RUN = 'octo/mbp/w-9@20261201T100000Z';
const PATCH = 'diff --git a/src/a.ts b/src/a.ts\n';
const HANDOFF = `RELEASED stage=plan worker=w lease-until=none reason=handoff run=${PLAN_RUN}`;
const MARKERS: readonly Marker[] = [
  {
    key: 'released',
    firstLine: HANDOFF,
    body: HANDOFF,
    url: 'https://x/1',
    createdAt: '2026-12-01T00:00:00Z',
    id: 1,
    on: 'issue',
    kind: 'comment',
  },
];

interface World {
  readonly tool?: unknown;
  readonly code?: number;
  readonly gate?: Gate;
  readonly onTracker?: string;
  readonly git?: GitSeed;
  readonly markers?: readonly Marker[];
  readonly aborted?: boolean;
  readonly crash?: boolean;
  readonly baseReturns?: number;
  readonly texts?: Readonly<Record<string, string>>;
}

async function refreshed(world: World) {
  const files = memoryFolder(world.texts ?? {});
  const issues = [sampleIssue({ number: SAMPLE_ISSUE, body: world.onTracker ?? PLAN })];
  const tracker = fakeTracker(
    { repository: 'octo/repo', login: 'octo', issues },
    fakeClock({ now: SAMPLE_TIME }),
  );
  const log = fakeLog();
  const stdout = JSON.stringify(world.tool ?? NONE);
  const exec = fakeExec([{ match: ['tool'], output: { code: world.code ?? 0, stdout } }]);
  const git = fakeGit(world.git);
  const refresh = planRefreshOf({
    files,
    git,
    tracker,
    log: {
      ...log,
      event: (e) => {
        if (world.crash === true) panic('crash');
        log.event(e);
      },
    },
    baseReturns: world.baseReturns ?? 2,
    aborted: () => world.aborted === true,
    check: (file, more) =>
      exec({ command: 'tool', args: [file, ...more], cwd: '/clone', timeout: 1 }),
    owner: () => op('owner')(async () => Promise.resolve(world.gate ?? { kind: 'verified' })),
  });
  const claimed = sampleClaimed({ issue: SAMPLE_ISSUE, state: 'plan-review' });
  const work = run(refresh({ claimed, body: PLAN, markers: world.markers ?? [] }));
  const crashed: PlanRefreshed = { kind: 'kept', report: 'crashed' };
  const got = world.crash === true ? await work.then(() => crashed) : valueOf(await work);
  const read = async (name: string): Promise<string> =>
    valueOf(await run(files.readText(`${SAMPLE_RUN_DIR}/${name}`))) ?? '';
  const issue = valueOf(await run(tracker.issue(SAMPLE_ISSUE)));
  return { got, body: issue.body, read, words: exec.calls[0]?.args ?? [], events: log.events };
}

async function lineOf(record: string, state: 'plan-review' | 'red' = 'plan-review') {
  const bench = finishBench({ state: 'plan-review' });
  await run(bench.files.runs.write(SAMPLE_RUN_DIR, PLAN_REFRESH_FILE, record));
  return valueOf(await run(planRefreshLines(bench.deps, { state, runDir: SAMPLE_RUN_DIR })));
}

const SEED: FinishSeed = { state: 'plan-review', labels: ['stage:plan-review'], noOrder: true };

async function finishedReturn(resume = false): Promise<FinishBench> {
  const { got, read } = await refreshed({ tool: REAL });
  const bench = finishBench(SEED);
  await prepareFiles(bench, SEED, {
    [PLAN_DRIFT_BODY]: await read(PLAN_DRIFT_BODY),
    [PLAN_REFRESH_FILE]: await read(PLAN_REFRESH_FILE),
  });
  const made = got.kind === 'returned' ? madeOf(got.result) : undefined;
  if (made === undefined) return bench;
  if (resume) {
    await run(bench.files.runs.remove(`${SAMPLE_RUN_DIR}/result.json`));
    const text = madeText(bench.input.result.runId, made);
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, MADE_FILE, text));
    await runFinish(bench);
  } else await runFinish(bench, { from: 'made', made });
  return bench;
}

function commentsOf(bench: FinishBench): readonly string[] {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
}

describe('the refresh of a plan before its review: unit tests generated from this BDD description: Given a claimed plan review, When the runner compares the plan with the newest main, Then no drift keeps the plan and writes nothing (PLRF-01), mechanical drift writes the plan of the tool to the issue and the review gets it (PLRF-02), a lost claim or a plan that changed meanwhile is not overwritten (PLRF-03), real drift gives the return with the changed files and no write of the plan (PLRF-04), the proof patch is tried on main first and its state goes to the tool (PLRF-05), a check with no verdict keeps the review as before (PLRF-06), the finish of a return posts the files, moves the item to plan and names the case in the TRACE (PLRF-07), the TRACE of a review names the case (PLRF-08), a reviewer can neither edit the plan nor use the row of the runner (PLRF-09), a runner that crashed before the return goes on with it (PLRF-10), a plan that went back often enough is reviewed as it is and the TRACE says so (PLRF-11), and a runner that crashed between the edit and the record still names the move (PLRF-12)', () => {
  it('[PLRF-01] a plan with no drift goes to the review as it is, after a fetch of main (valid)', async () => {
    const { got, body, read, words } = await refreshed({ tool: NONE });
    expect(got).toMatchObject({ kind: 'kept' });
    expect(body).toBe(PLAN);
    expect(words).toStrictEqual([`${SAMPLE_RUN_DIR}/logs/plan-refresh.md`, '--refresh', 'on']);
    expect(await read('logs/plan-refresh.md')).toBe(PLAN);
    expect(await read(PLAN_REFRESH_FILE)).toContain('"case":"no drift"');
  });

  it('[PLRF-02] mechanical drift writes the body of the tool to the issue and gives it to the review (valid)', async () => {
    const { got, body, read, events } = await refreshed({ tool: MECHANICAL });
    expect(got).toMatchObject({ kind: 'moved', body: MOVED });
    expect('report' in got && got.report).toContain('- note: src/a.ts:3 is now src/a.ts:4');
    expect(body).toBe(MOVED);
    expect(await read(PLAN_REFRESH_FILE)).toContain('from aaaaaaaaaaaa to bbbbbbbbbbbb');
    expect(events.map((event) => event.event)).toStrictEqual(['plan-refresh']);
  });

  it('[PLRF-03] a lost claim, an unknown owner and a plan that changed meanwhile keep the plan of the tracker (invalid)', async () => {
    const worlds: readonly World[] = [
      { gate: { kind: 'lost', holderState: undefined } },
      { gate: { kind: 'unknown-used-up', cls: 'outage' } },
      { onTracker: 'edited by a person\n' },
    ];
    for (const world of worlds) {
      const { got, body, read } = await refreshed({ tool: MECHANICAL, ...world });
      expect(got.kind).toBe('kept');
      expect(body).toBe(world.onTracker ?? PLAN);
      expect(await read(PLAN_REFRESH_FILE)).toContain('did not move the plan');
    }
  });

  it('[PLRF-04] real drift returns the item to plan with the changed files, and the plan stays (valid)', async () => {
    const { got, body, read } = await refreshed({ tool: REAL });
    expect(got).toMatchObject({
      kind: 'returned',
      result: {
        outcome: 'handed-off',
        releaseReason: 'handoff',
        effects: [
          { kind: 'comment', marker: 'plan-gap', bodyFile: PLAN_DRIFT_BODY },
          { kind: 'swap-state-label', from: 'plan-review', to: 'plan', row: 'plan-base-moved' },
        ],
      },
    });
    expect(body).toBe(PLAN);
    const text = await read(PLAN_DRIFT_BODY);
    expect(text.startsWith('PLAN GAP: `src/a.ts`, `src/b.ts` — ')).toBe(true);
    expect(text).toContain('- src/a.ts (changed in #7)\n- src/b.ts (gone from main)\n');
  });

  it('[PLRF-05] the proof patch of the plan run is tried on main, and its state goes to the tool (valid, invalid, exceptional)', async () => {
    const { releaseReason, ...rest } = sampleResult({
      outcome: 'needs-input',
      effects: [],
      requests: [{ kind: 'run-tests', specs: ['a.spec.ts'], patch: PATCH }],
    });
    expect(releaseReason).toBe('done');
    const folder = SAMPLE_RUN_DIR.slice(0, SAMPLE_RUN_DIR.indexOf('octo'));
    const texts = {
      [`${folder}${PLAN_RUN}/result-1.json`]: JSON.stringify(rest),
      [`${folder}${PLAN_RUN}/inputs/test-report-r1.md`]:
        'You asked for: run-tests a.spec.ts with a patch.\nwith the patch of your request applied\n',
    };
    const world = { tool: NONE, texts, markers: MARKERS };
    const applied = await refreshed(world);
    const file = `${SAMPLE_RUN_DIR}/logs/plan-refresh.patch`;
    expect(applied.words.slice(3)).toStrictEqual(['--proof', file, '--proof-state', 'applies']);
    const git: GitSeed = { treeCommit: { kind: 'refused', why: 'patch failed' } };
    expect((await refreshed({ ...world, git })).words.at(-1)).toBe('broken');
  });

  it('[PLRF-06] a check with no verdict keeps the review, and its reason stays in the log of the runner (exceptional)', async () => {
    const unreadable: readonly World[] = [
      { code: 2 },
      { tool: { case: 'unread', why: '/secret/path is broken' } },
      { tool: { case: 'mechanical', ...SPAN, body: 'no base' } },
      { tool: { case: 'real', ...SPAN, files: [] } },
      { tool: 3 },
    ];
    for (const world of unreadable) {
      const { got, body, read } = await refreshed(world);
      expect(got.kind).toBe('kept');
      expect(body).toBe(PLAN);
      const record = await read(PLAN_REFRESH_FILE);
      expect(record).toContain('"case":"not checked"');
      expect(record).not.toContain('/secret/path');
    }
    const stopped = await refreshed({ tool: MECHANICAL, aborted: true });
    expect([stopped.got.kind, stopped.body]).toStrictEqual(['kept', PLAN]);
  });

  it('[PLRF-07] the finish posts the marker, moves the label to plan and names real drift in the TRACE (valid)', async () => {
    const bench = await finishedReturn();
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan']);
    const bodies = commentsOf(bench);
    expect(bodies.some((body) => body.startsWith('PLAN GAP: `src/a.ts`, `src/b.ts`'))).toBe(true);
    const trace = bodies.find((body) => body.startsWith('TRACE')) ?? '';
    expect(trace).toContain('plan base: real drift: the runner returned the plan');
    expect(trace.split('plan base: ')).toHaveLength(2);
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[PLRF-08] the TRACE line has the case of the run, and only a plan review has one (valid, invalid)', async () => {
    for (const name of ['no drift', 'mechanical drift', 'real drift', 'not checked']) {
      expect(await lineOf(JSON.stringify({ case: name, line: 'x' }))).toStrictEqual([
        `plan base: ${name}: x`,
      ]);
    }
    for (const record of ['no json', '{"case":"other","line":"x"}', '{"case":"no drift"}']) {
      expect(await lineOf(record)).toStrictEqual([]);
    }
    expect(await lineOf('{"case":"no drift","line":"x"}', 'red')).toStrictEqual([]);
  });

  it('[PLRF-09] a session of a plan review can neither edit the plan nor swap with the row of the runner (invalid)', async () => {
    expect(allowedEffectsOf('plan-review')).not.toContain('edit-issue-body');
    const seed: FinishSeed = {
      state: 'plan-review',
      labels: ['stage:plan-review'],
      effects: [
        { kind: 'comment', on: 'issue', marker: 'plan-gap', bodyFile: PLAN_DRIFT_BODY },
        { kind: 'swap-state-label', from: 'plan-review', to: 'plan', row: 'plan-base-moved' },
      ],
    };
    const bench = finishBench(seed);
    await prepareFiles(bench, seed, { [PLAN_DRIFT_BODY]: 'PLAN GAP: x — y\n' });
    await runFinish(bench);
    expect(bench.followUps[0]?.lines.join('\n')).toMatch(
      /^effect 0 \(comment\) was refused: plan-/,
    );
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan-review']);
  });

  it('[PLRF-10] a runner that crashed before the effects returns the item from made.json (exceptional)', async () => {
    const bench = await finishedReturn(true);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan']);
    expect(commentsOf(bench).filter((body) => body.startsWith('PLAN GAP: '))).toHaveLength(1);
  });

  it('[PLRF-11] after the set number of base returns the review runs on the plan as it is (valid, exceptional)', async () => {
    const text = await (await refreshed({ tool: REAL })).read(PLAN_DRIFT_BODY);
    const gap = (id: number, body: string): Marker => ({
      key: 'plan-gap',
      firstLine: 'PLAN GAP: x',
      body,
      url: `https://x/${String(id)}`,
      createdAt: '2026-12-01T00:00:00Z',
      id,
      on: 'issue',
      kind: 'comment',
    });
    const one = [gap(1, text), gap(2, 'PLAN GAP: src/c.ts — a person asks')];
    expect((await refreshed({ tool: REAL, markers: one })).got.kind).toBe('returned');
    const { got, body, read } = await refreshed({ tool: REAL, markers: [...one, gap(3, text)] });
    expect([got.kind, body]).toStrictEqual(['kept', PLAN]);
    expect('report' in got && got.report).toContain('- src/a.ts (changed in #7)');
    expect(await lineOf(await read(PLAN_REFRESH_FILE))).toStrictEqual([
      'plan base: real drift: the review runs on the plan as it is, because the plan went back 2 times for a moved base and the limit is 2. Main changed `src/a.ts`, `src/b.ts`',
    ]);
    expect((await refreshed({ tool: REAL, baseReturns: 0 })).got.kind).toBe('kept');
  });

  it('[PLRF-12] a crash after the edit leaves the record of the move, and the next attempt keeps it with its report (exceptional)', async () => {
    const crashed = await refreshed({ tool: MECHANICAL, crash: true });
    expect(crashed.body).toBe(MOVED);
    const file = `${SAMPLE_RUN_DIR}/${PLAN_REFRESH_FILE}`;
    const texts = { [file]: await crashed.read(PLAN_REFRESH_FILE) };
    const moved = { case: 'none', base: MAIN, main: MAIN };
    const again = await refreshed({ tool: moved, texts });
    const [line] = await lineOf(await again.read(PLAN_REFRESH_FILE));
    expect(line).toContain('mechanical drift: the runner moved the plan from aaaaaaaaaaaa');
    expect('report' in again.got && again.got.report).toContain('src/a.ts:3 is now src/a.ts:4');
    const other = await refreshed({ tool: NONE, texts });
    expect(await other.read(PLAN_REFRESH_FILE)).toContain('"case":"no drift"');
  });
});
