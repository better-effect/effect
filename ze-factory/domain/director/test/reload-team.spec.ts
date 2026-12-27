import { describe, expect, it } from '@rstest/core';
import { err } from '@better-effect/kernel';
import { CheckFailed } from '@better-effect/zf-model';
import type { Answer, AnswerLine, JobLine } from '@better-effect/zf-model';
import { ensureSlots } from '@better-effect/zf-sessions';
import { sampleAnswer, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { WiringContext } from '../src/loop-context.ts';
import type { Steps } from '../src/steps.ts';
import { sessionDepsOf } from '../src/wiring-deps.ts';
import { done } from './support/quiet-steps.ts';
import { detailsOf, hotConfig, movesOf, reloadWorld, stopped } from './support/reload-world.ts';
import type { ReloadWorld, ReloadWorldInput } from './support/reload-world.ts';

const TRIAGE: JobLine = {
  job: 'triage',
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  everyMinutes: 10,
};
const JOB_SLOT = 'mbp-triage';
const LINE: AnswerLine = { harness: 'claude', model: 'claude-sonnet-5-5', workers: 1 };
const FIRST = 'mbp-worker-1';
const SECOND = 'mbp-worker-2';
const QUIET = { mainSha: 'a'.repeat(40), dirty: [], newerSelf: false, behind: false };

function answerWith(lines: readonly AnswerLine[], over: Partial<Answer> = {}): Answer {
  return { ...sampleAnswer({ machine: 'mbp', prefix: 'mbp' }), lines, ...over };
}

const refusedStart = new CheckFailed({ message: 'no terminal', check: 'slots', fix: '' });

interface Asked {
  readonly only: readonly string[] | undefined;
  readonly lines: number;
}

function teamWorld(
  over: Partial<ReloadWorldInput> = {},
  fails = 0,
): { readonly world: ReloadWorld; readonly asked: readonly Asked[] } {
  const asked: Asked[] = [];
  let left = fails;
  const ensured =
    (c: WiringContext): Steps['ensureSlots'] =>
    (input) => {
      asked.push({
        only: input.only === undefined ? undefined : [...input.only],
        lines: input.answer.lines.length,
      });
      if (input.only === undefined) {
        return done({ reports: [], warnings: [], pendingChange: new Map(), retiring: [] });
      }
      left -= 1;
      if (left >= 0) return async () => Promise.resolve(err(refusedStart));
      return ensureSlots(
        { ...sessionDepsOf(c, new Set()), checkNames: () => done({ log: 1 }) },
        input,
      );
    };
  const world = reloadWorld({
    stand: QUIET,
    state: sampleState({ slots: [sampleSlot({ slot: FIRST, model: LINE.model })] }),
    ...over,
    plan: { config: hotConfig(), answer: answerWith([LINE]), ...over.plan },
    steps: (c) => ({ ensureSlots: ensured(c) }),
  });
  world.answer = JSON.stringify(answerWith([LINE]));
  return { world, asked };
}

const BUSY = sampleState({
  slots: [sampleSlot({ slot: FIRST, model: LINE.model, phase: 'running', run: sampleRun() })],
});

describe('reload of the team: unit tests generated from this BDD description: Given a runner with base.hotReload and its answer.json, When a line is added, Then the new slots open without a restart and no other slot is touched; When a line changes, Then a free slot changes now and a busy slot when its run ends; When the file has a wrong value or another prefix, Then the team stays and the reason is said once; When the slots do not open, Then the runner tries again; When base.hotReload is off, Then the file is not read again; When only base.hotReloadTeam is on, Then the team reloads and the clone never moves; and When the finish pool adds spare slots, Then a reload keeps them; and When a job line is added, taken away or left out, Then its slot opens, goes away or does not open and one event names the job and the reason; and When a changed team is taken, Then the open decisions with no slot are told again', () => {
  it('[ADTM-01] an added line opens its slot, the busy slot keeps its run and the runner goes on (valid)', async () => {
    const { world, asked } = teamWorld({ state: BUSY });
    await world.driven.until(() => false, 3);
    world.answer = JSON.stringify(
      answerWith([LINE, { ...LINE, model: 'claude-opus-5-5', workers: 1 }]),
    );
    expect(await world.driven.until(() => detailsOf(world, 'team-reloaded').length > 0)).toBe(true);
    expect(asked.at(-1)?.only).toStrictEqual([SECOND]);
    const { slots } = world.parts.cell.get();
    expect(slots.map((slot) => [slot.slot, slot.model])).toStrictEqual([
      [FIRST, LINE.model],
      [SECOND, 'claude-opus-5-5'],
    ]);
    expect(slots[0]).toMatchObject({ phase: 'running' });
    expect(world.wirings.at(-1)?.plan.answer.lines).toHaveLength(2);
    expect(world.driven.end()).toBeUndefined();
    await stopped(world);
  });

  it('[ADTM-02] a changed line of a busy slot waits for the end of its run and opens nothing (valid)', async () => {
    const { world, asked } = teamWorld({ state: BUSY });
    await world.driven.until(() => false, 3);
    world.answer = JSON.stringify(answerWith([{ ...LINE, model: 'claude-opus-5-5' }]));
    await world.driven.until(() => detailsOf(world, 'team-reloaded').length > 0);
    expect(asked.at(-1)?.only).toStrictEqual([]);
    expect(detailsOf(world, 'team-reloaded')).toStrictEqual([
      { slots: [], later: [FIRST], retiring: [] },
    ]);
    expect(world.wirings.at(-1)?.memory.pending.get(FIRST)).toMatchObject({
      model: 'claude-opus-5-5',
    });
    expect(world.parts.cell.get().slots[0]).toMatchObject({ model: LINE.model });
    await stopped(world);
  });

  it('[ADTM-03] a file that does not decode keeps the team and says why once (invalid)', async () => {
    const { world, asked } = teamWorld();
    await world.driven.until(() => false, 3);
    world.answer = 'broken';
    await world.driven.until(() => false, 12);
    expect(detailsOf(world, 'team-reload-refused')).toStrictEqual([
      { why: 'answer.json is not JSON' },
    ]);
    expect(asked).toHaveLength(1);
    await stopped(world);
  });

  it('[ADTM-04] another prefix is refused, because each slot name holds it (invalid)', async () => {
    const { world } = teamWorld();
    await world.driven.until(() => false, 3);
    world.answer = JSON.stringify(answerWith([LINE], { prefix: 'other' }));
    await world.driven.until(() => detailsOf(world, 'team-reload-refused').length > 0);
    expect(detailsOf(world, 'team-reload-refused')).toStrictEqual([
      { why: 'only a new start takes a new prefix' },
    ]);
    await stopped(world);
  });

  it('[ADTM-05] slots that do not open are tried again and the old team works until then (exceptional)', async () => {
    const { world } = teamWorld({ state: BUSY }, 1);
    await world.driven.until(() => false, 3);
    world.answer = JSON.stringify(answerWith([{ ...LINE, workers: 2 }]));
    await world.driven.until(() => detailsOf(world, 'team-reload-failed').length > 0);
    expect(world.wirings).toHaveLength(1);
    expect(await world.driven.until(() => detailsOf(world, 'team-reloaded').length > 0)).toBe(true);
    expect(world.parts.cell.get().slots.map((slot) => slot.slot)).toStrictEqual([FIRST, SECOND]);
    await stopped(world);
  });

  it('[ADTM-06] with base.hotReload off a changed answer.json changes nothing (valid)', async () => {
    const { world, asked } = teamWorld({ plan: { config: hotConfig({ hotReload: false }) } });
    await world.driven.until(() => false, 3);
    world.answer = JSON.stringify(answerWith([{ ...LINE, workers: 2 }]));
    await world.driven.until(() => false, 12);
    expect(asked).toHaveLength(1);
    await stopped(world);
  });

  it('[ADTM-07] base.hotReloadTeam takes the changed file with base.hotReload off, and with it off the file is not read again (valid, invalid)', async () => {
    const configs = [
      { base: { hotReload: false, hotReloadTeam: true }, reloads: 1 },
      { base: { hotReload: true, hotReloadTeam: false }, reloads: 0 },
    ];
    for (const { base, reloads } of configs) {
      const { world } = teamWorld({ plan: { config: hotConfig(base) } });
      await world.driven.until(() => false, 3);
      world.answer = JSON.stringify(answerWith([{ ...LINE, workers: 2 }]));
      await world.driven.until(() => detailsOf(world, 'team-reloaded').length > 0, 12);
      expect(detailsOf(world, 'team-reloaded')).toHaveLength(reloads);
      expect(movesOf(world)).toStrictEqual([]);
      await stopped(world);
    }
  });

  it('[ADTM-08] a changed file keeps the spare slots that the finish pool added to the team (exceptional)', async () => {
    const config = { ...hotConfig(), finish: { holdSlot: false, poolSize: 1 } };
    const names = [FIRST, SECOND, 'mbp-worker-3'];
    const { world } = teamWorld({
      plan: { config },
      state: sampleState({
        slots: names.slice(0, 2).map((slot) => sampleSlot({ slot, model: LINE.model })),
      }),
    });
    await world.driven.until(() => false, 3);
    world.answer = JSON.stringify(answerWith([{ ...LINE, workers: 2 }]));
    expect(await world.driven.until(() => detailsOf(world, 'team-reloaded').length > 0)).toBe(true);
    expect(detailsOf(world, 'team-reloaded')).toMatchObject([{ retiring: [] }]);
    expect(world.parts.cell.get().slots.map((slot) => slot.slot)).toStrictEqual(names);
    expect(world.wirings.at(-1)?.plan.answer.lines).toMatchObject([{ workers: 2 }]);
    await stopped(world);
  });

  it('[ADTM-09] a job line that is added with no --jobs flag opens the job slot, and the next plan names the job (valid)', async () => {
    const { world, asked } = teamWorld({ state: BUSY });
    await world.driven.until(() => false, 3);
    world.answer = JSON.stringify(answerWith([LINE], { jobs: [TRIAGE] }));
    expect(await world.driven.until(() => detailsOf(world, 'team-reloaded').length > 0)).toBe(true);
    expect(asked.at(-1)?.only).toStrictEqual([JOB_SLOT]);
    expect(world.parts.cell.get().slots.map(({ slot, role }) => [slot, role])).toStrictEqual([
      [FIRST, 'worker'],
      [JOB_SLOT, 'triage'],
    ]);
    expect(world.wirings.at(-1)?.plan.jobs).toStrictEqual(['triage']);
    expect(detailsOf(world, 'job-left-out')).toStrictEqual([]);
    await stopped(world);
  });

  it('[ADTM-10] a job that the port leaves out opens no slot and gives one job-left-out event (invalid)', async () => {
    const left = { job: 'triage', reason: 'its harness or model is not offered now' } as const;
    const { world } = teamWorld({ state: BUSY, leftOutJobs: [left] });
    await world.driven.until(() => false, 3);
    world.answer = JSON.stringify(answerWith([LINE], { jobs: [TRIAGE] }));
    expect(await world.driven.until(() => detailsOf(world, 'team-reloaded').length > 0)).toBe(true);
    await world.driven.until(() => false, 6);
    expect(detailsOf(world, 'job-left-out')).toStrictEqual([left]);
    expect(world.parts.cell.get().slots.map((slot) => slot.slot)).toStrictEqual([FIRST]);
    await stopped(world);
  });

  it('[ADTM-11] a job line that is taken away removes the free slot of the job (exceptional)', async () => {
    const { world } = teamWorld({
      plan: { jobs: ['triage'] },
      state: sampleState({
        slots: [
          sampleSlot({ slot: FIRST, model: LINE.model }),
          sampleSlot({ slot: JOB_SLOT, role: 'triage', model: TRIAGE.model }),
        ],
      }),
    });
    await world.driven.until(() => false, 3);
    world.answer = JSON.stringify(answerWith([LINE], { savedAt: '2026-12-25T00:00:00.000Z' }));
    expect(await world.driven.until(() => detailsOf(world, 'team-reloaded').length > 0)).toBe(true);
    expect(world.parts.cell.get().slots.map((slot) => slot.slot)).toStrictEqual([FIRST]);
    expect(world.wirings.at(-1)?.plan.jobs).toStrictEqual([]);
    await stopped(world);
  });

  it('[ADTM-12] a taken team asks again for the open decisions with no slot, and a refused file does not (valid, invalid)', async () => {
    const { world } = teamWorld();
    await world.driven.until(() => false, 3);
    const gap = world.wirings.at(-1)?.memory.candidates.decideGap;
    const last = { key: 'told', at: 1, unstaffed: 2 };
    if (gap !== undefined) gap.last = last;
    world.answer = 'broken';
    await world.driven.until(() => detailsOf(world, 'team-reload-refused').length > 0);
    expect(gap?.last).toStrictEqual(last);
    world.answer = JSON.stringify(answerWith([{ ...LINE, workers: 2 }]));
    await world.driven.until(() => detailsOf(world, 'team-reloaded').length > 0);
    expect(gap?.last).toStrictEqual({ key: '', at: Number.NEGATIVE_INFINITY, unstaffed: 2 });
    await stopped(world);
  });
});
