import path from 'node:path';
import { panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import {
  ACCEPTED_FACTS_FILE,
  ADOPTED_BODIES_FOLDER,
  ADOPTED_FILE,
  ADOPTED_LEDGER_FILE,
  ADOPTED_RESULT_FILE,
  acceptedFactsOf,
  adoptedOf,
  adoptedText,
} from '@better-effect/zf-claims';
import type { AdoptedStatus } from '@better-effect/zf-claims';
import type { ResultEffect } from '@better-effect/zf-model';
import { activateAdopted, dropAdopted } from '../src/adopted-finish.ts';
import type { FinishRequest } from '../src/steps.ts';
import { TEXTS, build, drive } from './support/drive.ts';
import { testDeps } from './support/context.ts';
import { MERGE_MARK } from '@better-effect/zf-worktrees';
import { done, quietSteps } from './support/quiet-steps.ts';
import { MADE_FILE, madeOrderOf } from '../src/finish-made.ts';
import { heldOf } from '../src/finish-common.ts';
import { MAX_GATE_ROUNDS, MAX_INPUT_ROUNDS, isDirectorSideCause } from '@better-effect/zf-model';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import type { MadeResult } from '../src/finish-types.ts';

const MADE: MadeResult = {
  outcome: 'blocked',
  releaseReason: 'blocked',
  effects: [
    { kind: 'add-label', label: 'wait:owner' },
    { kind: 'add-label', label: 'picked-by:claude' },
  ],
  routeLine: 'blocked by a dependency',
  read: ['ai-sdlc/routes/x.md'],
};
const SEED: FinishSeed = { state: 'decide', labels: ['stage:decide'], noOrder: true };

function traces(bench: FinishBench): readonly string[] {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .filter((body) => body.startsWith('TRACE'));
}

async function started(
  seed: FinishSeed,
  bodies: Readonly<Record<string, string>> = {},
): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, bodies);
  return bench;
}

describe('finish made resume: unit tests generated from this BDD description: Given a run that a person or the runner finishes with a result that no model wrote, When the finish crashes after the first effect and starts again from the result, Then the made result comes back from made.json, the done effect is skipped and one TRACE is posted (MAD-01); When the finish does not crash, Then it writes made.json and ends as before (MAD-02); Given a made.json of another run, Then it is ignored and the run ends work-order-missing (MAD-03); Given a made.json or a work-order.json that is a link or a FIFO, Then the runner reads it as absent and the run ends work-order-missing (MAD-04, MAD-05)', () => {
  it('[MAD-01] a crash after effect 0 of a made result resumes from made.json at effect 1 and posts one TRACE (exceptional)', async () => {
    const bench = await started(SEED);
    let crashed = false;
    bench.tracker.before('addLabel', () => undefined);
    bench.tracker.before('addLabel', () => {
      crashed = true;
      panic('crash');
    });
    await runFinish(bench, { from: 'made', made: MADE });
    expect(crashed).toBe(true);
    for (let again = 0; again < 3; again += 1) {
      const end = await runFinish(bench);
      if (end.kind === 'finished') break;
    }
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual([
      'stage:decide',
      'wait:owner',
      'picked-by:claude',
    ]);
    expect(traces(bench)).toHaveLength(1);
    expect(traces(bench)[0]).toContain('route: blocked by a dependency');
  });

  it('[MAD-02] a made run with no crash writes made.json and ends as before (valid)', async () => {
    const bench = await started(SEED);
    const end = await runFinish(bench, { from: 'made', made: MADE });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'blocked' } });
    const text = await run(bench.files.runs.read(SAMPLE_RUN_DIR, MADE_FILE));
    expect(text).toStrictEqual({
      kind: 'ok',
      value: JSON.stringify({ version: 1, runId: SAMPLE_RUN, made: MADE }),
    });
    expect(traces(bench)).toHaveLength(1);
  });

  it('[MAD-03] a made.json of another run is ignored and the run ends work-order-missing (invalid)', async () => {
    const bench = await started(SEED);
    await run(
      bench.files.runs.write(
        SAMPLE_RUN_DIR,
        MADE_FILE,
        JSON.stringify({ version: 1, runId: 'other/run@1', made: MADE }),
      ),
    );
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(traces(bench)[0]).toContain('cause: work-order-missing');
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:decide']);
  });

  it('[MAD-04] a made.json that is a link is read as absent and the run ends work-order-missing (invalid)', async () => {
    const seed: FinishSeed = {
      ...SEED,
      special: { [path.join(SAMPLE_RUN_DIR, MADE_FILE)]: 'link' },
    };
    const bench = await started(seed);
    await run(
      bench.files.runs.write(
        SAMPLE_RUN_DIR,
        MADE_FILE,
        JSON.stringify({ version: 1, runId: SAMPLE_RUN, made: MADE }),
      ),
    );
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(traces(bench)[0]).toContain('cause: work-order-missing');
  });

  it('[MAD-05] a work-order.json that is a FIFO is read as absent and the run ends work-order-missing (exceptional)', async () => {
    const seed: FinishSeed = {
      state: 'decide',
      labels: ['stage:decide'],
      special: { [path.join(SAMPLE_RUN_DIR, 'work-order.json')]: 'fifo' },
    };
    const bench = await started(seed);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(traces(bench)[0]).toContain('cause: work-order-missing');
  });

  it('[MAD-06] the order made for a made result reads its round limits from the shared constants (valid)', async () => {
    const bench = await started(SEED);
    const held = heldOf(bench.deps, bench.input.slot) ?? panic(new Error('no held run'));
    const order = madeOrderOf(bench.deps, held, MADE);
    expect(order?.limits).toStrictEqual({
      inputRounds: MAX_INPUT_ROUNDS,
      gateRounds: MAX_GATE_ROUNDS,
    });
  });
});

const EARLIER = `${SAMPLE_AGENT}@20261218T083000Z`;
const READY_BODY = 'bodies/0.md';
const PLAN_READY = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const HANDOFF: readonly ResultEffect[] = [
  { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: READY_BODY },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
];
const HANDOFF_SEED: FinishSeed = {
  state: 'plan',
  effects: HANDOFF,
  result: { outcome: 'handed-off', releaseReason: 'handoff' },
};
const RUN = { slot: SAMPLE_SLOT, runId: SAMPLE_RUN, runDir: SAMPLE_RUN_DIR, issue: SAMPLE_ISSUE };

function doneLine(index: number, kind: string): string {
  const entry = { index, phase: 'done', kind, at: '2026-12-18T09:00:00Z', receipt: {} };
  return `${JSON.stringify(entry)}\n`;
}

function intentLine(index: number, kind: string): string {
  const entry = { index, phase: 'intent', kind, at: '2026-12-18T09:00:00Z', receipt: {} };
  return `${JSON.stringify(entry)}
`;
}

async function staged(ledger: string, status: AdoptedStatus = 'confirmed'): Promise<FinishBench> {
  const bench = await started(HANDOFF_SEED);
  const { runs } = bench.files;
  const record = { from: EARLIER, generation: 1, head: null, status, bodies: [READY_BODY] };
  await run(runs.write(SAMPLE_RUN_DIR, 'result.json', 'not a result'));
  await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_RESULT_FILE, JSON.stringify(bench.input.result)));
  await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_LEDGER_FILE, ledger));
  await run(runs.write(SAMPLE_RUN_DIR, `${ADOPTED_BODIES_FOLDER}/${READY_BODY}`, PLAN_READY));
  await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_FILE, adoptedText(record)));
  return bench;
}

async function activated(bench: FinishBench): Promise<unknown> {
  return run(activateAdopted({ files: bench.files.runs, log: bench.log }, RUN));
}

function posted(bench: FinishBench, start: string): number {
  return bench.tracker.commentsOf(SAMPLE_ISSUE).filter((comment) => comment.body.startsWith(start))
    .length;
}

describe('finish of an adopted result: unit tests generated from this BDD description: Given a new run whose folder holds a confirmed adoption record with the staged result, ledger and body files of an earlier run, When the order is ready, Then the runner writes result.json and the ledger from the staged files, starts no session and finishes the run, and each effect that the earlier run did not finish is written once (MAD-07, MAD-10); Given a ledger where each effect is done, Then no effect is written again and the run still ends (MAD-08); Given a record that is not confirmed, Then nothing is written and the session starts as before (MAD-09); and an accepted result stores the facts that a later claim checks (MAD-11)', () => {
  it('[MAD-07] an accepted result with an unfinished ledger: the done comment is not posted again, the open label swap is written once and one TRACE ends the run (valid)', async () => {
    const bench = await staged(doneLine(0, 'comment'));
    expect(await activated(bench)).toStrictEqual({ kind: 'ok', value: true });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(posted(bench, 'PLAN READY')).toBe(0);
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:plan-review']);
    expect(bench.tracker.calls.filter((call) => call.method === 'swapLabel')).toHaveLength(1);
    expect(traces(bench)).toHaveLength(1);
    expect(bench.followUps).toHaveLength(0);
    expect(
      bench.log.events.find((event) => event.event === 'result-adopted')?.detail,
    ).toStrictEqual({
      issue: SAMPLE_ISSUE,
      from: EARLIER,
      effectsDone: 1,
    });
  });

  it('[MAD-08] a ledger where each effect is done: nothing is replayed and the run ends as handed off (boundary)', async () => {
    const bench = await staged(doneLine(0, 'comment') + doneLine(1, 'swap-state-label'));
    expect(await activated(bench)).toStrictEqual({ kind: 'ok', value: true });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(posted(bench, 'PLAN READY')).toBe(0);
    expect(bench.tracker.calls.filter((call) => call.method === 'swapLabel')).toHaveLength(0);
    expect(traces(bench)).toHaveLength(1);
  });

  it('[MAD-09] a record that is only claimed or was refused activates nothing: result.json and the ledger stay as they were (invalid)', async () => {
    for (const status of ['claimed', 'refused'] as const) {
      const bench = await staged(doneLine(0, 'comment'), status);
      expect(await activated(bench)).toStrictEqual({ kind: 'ok', value: false });
      const files = bench.files.runFiles();
      expect(files[`${SAMPLE_RUN_DIR}/result.json`]).toBe('not a result');
      expect(files[`${SAMPLE_RUN_DIR}/effects.jsonl`]).toBeUndefined();
    }
  });

  it('[MAD-10] a claimed slot with a confirmed record starts no session: the loop goes to the finish from the result (valid)', async () => {
    const requests: FinishRequest[] = [];
    const parts = build(
      {
        finishRun: (request) => {
          requests.push(request);
          return done({ kind: 'wait' as const, why: 'test' });
        },
      },
      sampleState({ slots: [sampleSlot({ phase: 'claimed', run: sampleRun() })] }),
    );
    const { runs } = parts.deps.files;
    const record = {
      from: EARLIER,
      generation: 1,
      head: null,
      status: 'confirmed' as const,
      bodies: [],
    };
    await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_RESULT_FILE, '{}'));
    await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_LEDGER_FILE, ''));
    await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_FILE, adoptedText(record)));
    const driven = drive(parts);
    expect(await driven.until(() => requests.length > 0)).toBe(true);
    expect(requests[0]).toMatchObject({ slot: SAMPLE_SLOT, from: 'result' });
    expect(parts.steps.calls).not.toContain('sendOrder');
    expect(parts.cell.get().slots[0]?.phase).toBe('finishing');
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[MAD-11] an accepted result stores the run, the item, the stage, the worker, the time and the head of the worktree beside it (valid)', async () => {
    const bench = await started(HANDOFF_SEED, { [READY_BODY]: PLAN_READY });
    await runFinish(bench);
    const facts = acceptedFactsOf(
      bench.files.runFiles()[`${SAMPLE_RUN_DIR}/${ACCEPTED_FACTS_FILE}`],
    );
    expect(facts).toMatchObject({
      runId: SAMPLE_RUN,
      issue: SAMPLE_ISSUE,
      state: 'plan',
      agentId: SAMPLE_AGENT,
      at: '2026-12-18T10:00:00.000Z',
    });
    expect(facts?.head).toMatch(/^[0-9a-f]{40}$/u);
  });

  it('[MAD-12] [regression] an adopted finish that asks for a follow-up starts a normal session: the record is refused with needs-session, the staged result, the ledger and the follow-up files are removed, the order goes out as the first prompt and no follow-up is sent (exceptional)', async () => {
    const requests: FinishRequest[] = [];
    const stale = ['work-order-1.md', 'result-0.json'];
    const parts = build(
      {
        finishRun: (request) => {
          requests.push(request);
          if (requests.length > 1) return done({ kind: 'wait' as const, why: 'test' });
          return done({
            kind: 'follow-up' as const,
            followUp: {
              kind: 'gate' as const,
              runId: SAMPLE_RUN,
              round: 1,
              file: `${SAMPLE_RUN_DIR}/work-order-1.md`,
            },
          });
        },
      },
      sampleState({ slots: [sampleSlot({ phase: 'claimed', run: sampleRun() })] }),
    );
    const { runs } = parts.deps.files;
    const record = {
      from: EARLIER,
      generation: 1,
      head: null,
      status: 'confirmed' as const,
      bodies: [],
    };
    await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_RESULT_FILE, '{}'));
    await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_LEDGER_FILE, ''));
    await run(runs.write(SAMPLE_RUN_DIR, ACCEPTED_FACTS_FILE, '{}'));
    for (const name of stale) await run(runs.write(SAMPLE_RUN_DIR, name, 'x'));
    await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_FILE, adoptedText(record)));
    const driven = drive(parts);
    expect(await driven.until(() => parts.steps.calls.includes('sendOrder'))).toBe(true);
    expect(requests).toHaveLength(1);
    expect(parts.steps.calls).not.toContain('sendFollowUp');
    const text = await run(runs.read(SAMPLE_RUN_DIR, ADOPTED_FILE));
    expect(adoptedOf(text.kind === 'ok' ? text.value : undefined)).toMatchObject({
      status: 'refused',
      reason: 'needs-session',
    });
    const names = [...stale, 'result.json', 'effects.jsonl', ACCEPTED_FACTS_FILE];
    for (const name of names) {
      const read = await run(runs.readSafe(SAMPLE_RUN_DIR, name, 1000));
      expect([name, read.kind === 'ok' ? read.value.kind : 'failed']).toStrictEqual([
        name,
        'missing',
      ]);
    }
    const slot = parts.cell.get().slots[0];
    expect(slot?.phase).not.toBe('finishing');
    expect(slot?.run?.cause).toBeNull();
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[MAD-13] [regression] a dropped adoption keeps the done effects of a stage with no code so that nothing is written twice, and ends at once with a cause that is not director-side when a code stage holds done effects or the claim is released; a record that is not confirmed drops nothing (boundary, exceptional, invalid)', async () => {
    const drop = async (bench: FinishBench, patch: { state?: string; released?: boolean }) =>
      run(
        dropAdopted(
          { files: bench.files.runs, log: bench.log },
          { ...RUN, state: 'plan', released: false, merging: false, stale: [], ...patch },
        ),
      );
    const kept = await staged(doneLine(0, 'comment'));
    await activated(kept);
    expect(await drop(kept, {})).toStrictEqual({
      kind: 'ok',
      value: { kind: 'session', effectsDone: 1 },
    });
    const files = kept.files.runFiles();
    expect(files[`${SAMPLE_RUN_DIR}/effects.jsonl`]).toBe(doneLine(0, 'comment'));
    expect(files[`${SAMPLE_RUN_DIR}/result.json`]).toBeUndefined();
    expect(
      kept.log.events.find((event) => event.event === 'result-not-adopted')?.detail,
    ).toStrictEqual({ issue: SAMPLE_ISSUE, from: EARLIER, reason: 'needs-session' });
    const code = await staged(doneLine(0, 'comment'));
    await activated(code);
    expect(await drop(code, { state: 'green' })).toStrictEqual({
      kind: 'ok',
      value: { kind: 'end', cause: 'adopted-result-refused' },
    });
    expect(isDirectorSideCause('adopted-result-refused')).toBe(false);
    const released = await staged('');
    await activated(released);
    expect(await drop(released, { released: true })).toMatchObject({ value: { kind: 'end' } });
    const clean = await staged('');
    await activated(clean);
    expect(await drop(clean, { state: 'green' })).toStrictEqual({
      kind: 'ok',
      value: { kind: 'session', effectsDone: 0 },
    });
    expect(clean.files.runFiles()[`${SAMPLE_RUN_DIR}/effects.jsonl`]).toBeUndefined();
    const claimed = await staged('', 'claimed');
    expect(await drop(claimed, {})).toStrictEqual({ kind: 'ok', value: { kind: 'not-adopted' } });
  });

  it('[MAD-15] [regression] a dropped adoption whose ledger holds an intent with no done line ends at once with adopted-result-refused and keeps the ledger, because the write may be on the tracker and a new session would post it a second time; a ledger with no line is removed (exceptional, boundary)', async () => {
    const drop = async (bench: FinishBench) =>
      run(
        dropAdopted(
          { files: bench.files.runs, log: bench.log },
          { ...RUN, state: 'plan', released: false, merging: false, stale: [] },
        ),
      );
    const open = await staged(intentLine(0, 'comment'));
    await activated(open);
    expect(await drop(open)).toStrictEqual({
      kind: 'ok',
      value: { kind: 'end', cause: 'adopted-result-refused' },
    });
    expect(open.files.runFiles()[`${SAMPLE_RUN_DIR}/effects.jsonl`]).toBe(intentLine(0, 'comment'));
    const later = await staged(doneLine(0, 'comment') + intentLine(1, 'swap-state-label'));
    await activated(later);
    expect(await drop(later)).toMatchObject({ value: { kind: 'end' } });
    const settled = await staged(intentLine(0, 'comment') + doneLine(0, 'comment'));
    await activated(settled);
    expect(await drop(settled)).toStrictEqual({
      kind: 'ok',
      value: { kind: 'session', effectsDone: 1 },
    });
    const empty = await staged('');
    await activated(empty);
    expect(await drop(empty)).toStrictEqual({
      kind: 'ok',
      value: { kind: 'session', effectsDone: 0 },
    });
    expect(empty.files.runFiles()[`${SAMPLE_RUN_DIR}/effects.jsonl`]).toBeUndefined();
  });

  it('[MAD-16] [regression] an adopted finish that asks for a follow-up while a merge is open in the worktree ends the run with adopted-result-refused: no order goes out without the files of the merge, and the follow-up of the gate is not removed (exceptional)', async () => {
    const requests: FinishRequest[] = [];
    const tree = '/main/.worktrees/green-12';
    const worktree = {
      path: tree,
      name: 'green-12',
      branch: 'issue-12',
      detached: false,
      scratch: false,
      madeByThisRun: false,
    };
    const parts = testDeps({
      steps: {
        ...quietSteps(),
        finishRun: (request) => {
          requests.push(request);
          if (requests.length > 1) return done({ kind: 'wait' as const, why: 'test' });
          return done({
            kind: 'follow-up' as const,
            followUp: {
              kind: 'gate' as const,
              runId: SAMPLE_RUN,
              round: 1,
              file: `${SAMPLE_RUN_DIR}/work-order-1.md`,
            },
          });
        },
      },
      texts: TEXTS,
      state: sampleState({
        slots: [sampleSlot({ phase: 'claimed', run: sampleRun({ state: 'green', worktree }) })],
      }),
      git: { operations: { [tree]: MERGE_MARK } },
    });
    const { runs } = parts.deps.files;
    const record = {
      from: EARLIER,
      generation: 1,
      head: null,
      status: 'confirmed' as const,
      bodies: [],
    };
    await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_RESULT_FILE, '{}'));
    await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_LEDGER_FILE, ''));
    await run(runs.write(SAMPLE_RUN_DIR, 'work-order-1.md', 'the files of the merge'));
    await run(runs.write(SAMPLE_RUN_DIR, ADOPTED_FILE, adoptedText(record)));
    const driven = drive(parts);
    expect(await driven.until(() => requests.length > 1)).toBe(true);
    expect(requests[1]).toMatchObject({
      from: 'release',
      outcome: 'failed',
      cause: 'adopted-result-refused',
    });
    expect(parts.steps.calls).not.toContain('sendOrder');
    expect(parts.steps.calls).not.toContain('sendFollowUp');
    const kept = await run(runs.readSafe(SAMPLE_RUN_DIR, 'work-order-1.md', 1000));
    expect(kept).toMatchObject({ kind: 'ok', value: { kind: 'text' } });
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[MAD-14] [regression] the run-ended event of a run that adopted a result names the earlier run in adoptedFrom, and a run with no adoption has no such field (valid, invalid)', async () => {
    const bench = await staged(doneLine(0, 'comment'));
    await activated(bench);
    await runFinish(bench);
    const ended = (each: FinishBench): unknown =>
      each.log.events.find((event) => event.event === 'run-ended')?.detail;
    expect(ended(bench)).toMatchObject({ adoptedFrom: EARLIER });
    const plain = await started(HANDOFF_SEED, { [READY_BODY]: PLAN_READY });
    await runFinish(plain);
    expect(ended(plain)).toBeDefined();
    expect(ended(plain)).not.toHaveProperty('adoptedFrom');
  });
});
