import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { BEAT_EVERY_MS, TICK_MS, serialLock } from '@better-effect/zf-model';
import type { DirectorState, SlotRecord } from '@better-effect/zf-model';
import { slotLine } from '@better-effect/zf-process-rules';
import type { SkipCode } from '@better-effect/zf-model';
import type { SlotPass } from '@better-effect/zf-claims';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { runDirector } from '../src/loop.ts';
import { slotLineOf, slotLinesOf } from '../src/start-beat.ts';
import type { SlotFacts } from '../src/start-beat.ts';
import { stepsOf } from '../src/wiring.ts';
import type { Steps } from '../src/steps.ts';
import { testDeps, testHeavy } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import { done, quietSteps } from './support/quiet-steps.ts';
import {
  SAMPLE_ISO,
  SAMPLE_SLOT,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  SAMPLE_MAIN_CLONE,
  realTables,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';

const CONFIG = sampleConfig();
const TEXTS: Readonly<Record<string, string>> = Object.freeze({
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]: '- `lease`: A claim lease is 30 minutes.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: realTables()[0] ?? '',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: realTables()[1] ?? '',
});
const NOW = SAMPLE_TIME + 3_600_000;
const SECOND = 'mbp-worker-2';
const THIRD = 'mbp-worker-3';

function factsOf(patch: Partial<SlotFacts> = {}): SlotFacts {
  return {
    now: NOW,
    startedAt: SAMPLE_ISO,
    retiring: [],
    starting: new Set(),
    lastTry: new Map(),
    waitingSince: () => undefined,
    passes: new Map(),
    runsAtStart: new Map(),
    previous: new Map(),
    ...patch,
  };
}

function passOf(
  idleSince: number | undefined,
  skips: readonly (readonly [SkipCode, number])[],
  ended: SlotPass['ended'] = 'none',
): SlotPass {
  return { at: NOW, idleSince, ended, skips: new Map(skips) };
}

const working = (patch: Partial<SlotRecord> = {}): SlotRecord =>
  sampleSlot({
    phase: 'running',
    run: sampleRun({ issue: 3624, phaseAt: '2026-12-18T10:05:07.123Z' }),
    ...patch,
  });

describe('start beat of the director: unit tests generated from this BDD description: Given the slots of a runner after go, When a beat is due, Then each slot gets one line with its state, its since time, its item, its runs since the start and the skip codes of its newest pass when it is idle, the runner edits its start comment once every four minutes for all slots, and a failed edit is logged and stops nothing', () => {
  it('[ADSB-01] a slot with a run works, names the issue of its claim, its since time is the claim time and its skips are none (valid)', () => {
    const facts = factsOf({ passes: new Map([[SAMPLE_SLOT, passOf(NOW, [['live-claim', 2]])]]) });
    const line = slotLineOf(working(), facts);
    expect(line).toStrictEqual({
      slot: SAMPLE_SLOT,
      state: 'works',
      since: '2026-12-18T10:05:07Z',
      item: 3624,
      runs: 0,
      skips: new Map(),
    });
    expect(slotLine(line)).toBe(
      `SLOT ${SAMPLE_SLOT} state=works since=2026-12-18T10:05:07Z item=3624 runs=0 skips=none`,
    );
  });

  it('[ADSB-02] an idle slot names the counts of its newest pass in the order of the codes, and its since time is the first idle pass (valid)', () => {
    const pass = passOf(SAMPLE_TIME + 60_000, [
      ['vendor-rule', 3],
      ['cooldown', 1],
      ['live-claim', 2],
    ]);
    const line = slotLineOf(sampleSlot(), factsOf({ passes: new Map([[SAMPLE_SLOT, pass]]) }));
    expect(slotLine(line)).toBe(
      `SLOT ${SAMPLE_SLOT} state=idle since=2026-12-18T10:01:00Z item=none runs=0 skips=live-claim:2,vendor-rule:3,cooldown:1`,
    );
    const none = slotLineOf(sampleSlot(), factsOf());
    expect(slotLine(none)).toBe(
      `SLOT ${SAMPLE_SLOT} state=idle since=2026-12-18T11:00:00Z item=none runs=0 skips=none`,
    );
  });

  it('[ADSB-03] a slot whose gate waits in the heavy queue waits-heavy with the time it entered the queue (valid)', () => {
    const facts = factsOf({ waitingSince: () => SAMPLE_TIME + 120_000 });
    expect(slotLine(slotLineOf(working(), facts))).toBe(
      `SLOT ${SAMPLE_SLOT} state=waits-heavy since=2026-12-18T10:02:00Z item=3624 runs=0 skips=none`,
    );
    expect(slotLineOf(sampleSlot(), facts).item).toBeUndefined();
  });

  it('[ADSB-04] a job slot, a retired slot, a slot whose start runs and a slot that did not start, needs a person or is lost get job, retired, starts and not-started (valid, invalid)', () => {
    const facts = factsOf({
      retiring: [SECOND],
      starting: new Set([THIRD]),
      lastTry: new Map([[THIRD, SAMPLE_TIME + 30_000]]),
    });
    const session = (state: SlotRecord['session']['state'], lastTryAt: string | null = null) => ({
      ...sampleSlot().session,
      state,
      lastTryAt,
    });
    const rows: readonly (readonly [SlotRecord, string, string])[] = [
      [sampleSlot({ slot: 'mbp-sweep', role: 'sweep' }), 'job', SAMPLE_ISO],
      [sampleSlot({ slot: SECOND }), 'retired', SAMPLE_ISO],
      [
        sampleSlot({ slot: THIRD, session: session('not-started') }),
        'starts',
        '2026-12-18T10:00:30Z',
      ],
      [
        sampleSlot({
          slot: 'mbp-worker-4',
          session: session('not-started', '2026-12-18T10:20:00Z'),
        }),
        'not-started',
        '2026-12-18T10:20:00Z',
      ],
      [
        sampleSlot({ slot: 'mbp-worker-5', session: session('needs-person') }),
        'not-started',
        SAMPLE_ISO,
      ],
      [sampleSlot({ slot: 'mbp-worker-6', session: session('lost') }), 'not-started', SAMPLE_ISO],
      [
        sampleSlot({ slot: 'mbp-worker-7', session: session('used') }),
        'idle',
        '2026-12-18T11:00:00Z',
      ],
    ];
    for (const [record, state, since] of rows) {
      const line = slotLineOf(record, facts);
      expect([line.state, line.since.replace(':00Z', ':00Z')]).toStrictEqual([state, since]);
    }
  });

  it('[ADSB-05] runs counts only the runs since the start, also when the state file kept older runs, and never goes below zero (exceptional)', () => {
    const record = sampleSlot({ runsDone: 5 });
    const runsOf = (base: ReadonlyMap<string, number>): number =>
      slotLineOf(record, factsOf({ runsAtStart: base })).runs;
    expect(runsOf(new Map([[SAMPLE_SLOT, 3]]))).toBe(2);
    expect(runsOf(new Map([[SAMPLE_SLOT, 7]]))).toBe(0);
    expect(runsOf(new Map())).toBe(5);
  });

  it('[ADSB-06] a slot that stays idle with no idle pass keeps its since time of the last beat, shows skips none when its newest pass ended as claimed, and a new state takes a new one (valid)', () => {
    const earlier = '2026-12-18T10:10:00Z';
    const kept = slotLineOf(
      sampleSlot(),
      factsOf({ previous: new Map([[SAMPLE_SLOT, { state: 'idle', since: earlier }]]) }),
    );
    expect(kept.since).toBe(earlier);
    const fresh = slotLineOf(
      sampleSlot(),
      factsOf({ previous: new Map([[SAMPLE_SLOT, { state: 'works', since: earlier }]]) }),
    );
    expect(fresh.since).toBe('2026-12-18T11:00:00Z');
    const claimed = passOf(undefined, [['live-claim', 1]], 'claimed');
    const after = slotLineOf(
      sampleSlot(),
      factsOf({
        passes: new Map([[SAMPLE_SLOT, claimed]]),
        previous: new Map([[SAMPLE_SLOT, { state: 'idle', since: earlier }]]),
      }),
    );
    expect(slotLine(after)).toBe(
      `SLOT ${SAMPLE_SLOT} state=idle since=${earlier} item=none runs=0 skips=none`,
    );
    const first = slotLineOf(sampleSlot(), factsOf({ passes: new Map([[SAMPLE_SLOT, claimed]]) }));
    expect(slotLine(first)).toBe(
      `SLOT ${SAMPLE_SLOT} state=idle since=2026-12-18T11:00:00Z item=none runs=0 skips=none`,
    );
    const state: DirectorState = sampleState({ slots: [sampleSlot(), working({ slot: SECOND })] });
    expect(slotLinesOf(state, factsOf()).map((line) => line.state)).toStrictEqual([
      'idle',
      'works',
    ]);
  });
});

function build(over: Partial<Steps>, state?: DirectorState): TestDeps {
  return testDeps({
    steps: { ...quietSteps(), ...over },
    texts: TEXTS,
    ...(state === undefined ? {} : { state }),
  });
}

const FLUSHES = 6;

async function elapse(parts: TestDeps, ms: number): Promise<void> {
  const until = parts.clock.now() + ms;
  while (parts.clock.now() < until) {
    for (let count = 0; count < FLUSHES; count += 1) await parts.clock.advance(0);
    await parts.clock.advance(Math.min(TICK_MS, until - parts.clock.now()));
  }
  for (let count = 0; count < FLUSHES; count += 1) await parts.clock.advance(0);
}

function threeSlots(): DirectorState {
  return sampleState({
    slots: [
      sampleSlot(),
      sampleSlot({ slot: SECOND, agentId: 'octo/mbp/mbp-worker-2' }),
      sampleSlot({ slot: THIRD, agentId: 'octo/mbp/mbp-worker-3' }),
    ],
  });
}

function beats(parts: TestDeps): number {
  return parts.steps.calls.filter((call) => call === 'beatStartLine').length;
}

describe('start beat loop: unit tests generated from this BDD description: Given a runner with three slots and a virtual clock, When the loop runs for twelve minutes, Then the start comment is edited once at 4, 8 and 12 minutes for the whole runner and a beat step that fails is warned and the next beat runs', () => {
  it('[ADSB-07] the loop calls the beat step first after four minutes and then once every four minutes for the whole runner, not once for each slot (valid)', async () => {
    const parts = build(
      { beatStartLine: () => done({ kind: 'skipped', why: 'ended' }) },
      threeSlots(),
    );
    const finished = run(runDirector(parts.plan, parts.deps), {}, { clock: parts.clock });
    await elapse(parts, TICK_MS);
    expect(beats(parts)).toBe(0);
    await elapse(parts, BEAT_EVERY_MS - TICK_MS + 1);
    expect(beats(parts)).toBe(1);
    await elapse(parts, BEAT_EVERY_MS);
    expect(beats(parts)).toBe(2);
    await elapse(parts, BEAT_EVERY_MS);
    expect(beats(parts)).toBe(3);
    parts.signals.send('SIGINT');
    await elapse(parts, 2 * TICK_MS);
    expect((await finished).kind).toBe('ok');
  });

  it('[ADSB-11] the start beat follows the sweep log before it edits the START, in each beat (valid)', async () => {
    const order: string[] = [];
    const parts = build(
      {
        followSweepLog: () => {
          order.push('follow');
          return done({ kind: 'same' });
        },
        beatStartLine: () => {
          order.push('beat');
          return done({ kind: 'skipped', why: 'ended' });
        },
      },
      threeSlots(),
    );
    const finished = run(runDirector(parts.plan, parts.deps), {}, { clock: parts.clock });
    await elapse(parts, BEAT_EVERY_MS + 1);
    await elapse(parts, BEAT_EVERY_MS);
    expect(order).toStrictEqual(['follow', 'beat', 'follow', 'beat']);
    parts.signals.send('SIGINT');
    await elapse(parts, 2 * TICK_MS);
    expect((await finished).kind).toBe('ok');
  });

  it('[ADSB-08] a beat step that fails or throws is warned once for each beat and the next beat runs; the claims and the slots go on (exceptional)', async () => {
    const parts = build(
      {
        beatStartLine: (): Op<never> =>
          op('boom')(async () => Promise.reject(new Error('the edit blew up'))),
      },
      threeSlots(),
    );
    const finished = run(runDirector(parts.plan, parts.deps), {}, { clock: parts.clock });
    await elapse(parts, 2 * BEAT_EVERY_MS + 1);
    const said = parts.log.warnings.filter((text) => text.includes('the start beat failed'));
    expect(said).toHaveLength(2);
    expect(said[0]).toContain('the edit blew up');
    expect(beats(parts)).toBe(2);
    const claims = parts.steps.calls.filter((call) => call === 'claimForFreeSlots').length;
    expect(claims).toBeGreaterThan(10);
    parts.signals.send('SIGINT');
    await elapse(parts, 2 * TICK_MS);
    expect((await finished).kind).toBe('ok');
  });
});

function contextOf(over: { readonly state?: DirectorState } = {}): {
  readonly c: WiringContext;
  readonly parts: TestDeps;
} {
  const base = testDeps({ state: over.state ?? threeSlots() });
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  return { c, parts: base };
}

async function valueOf<A, E>(operation: Op<A, E>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

describe('start beat wiring: unit tests generated from this BDD description: Given a wiring context with the start line posted or not, When the beat step runs, Then the posted fields and the runs base of go are kept in memory and passed to the edit, and with no posted fields nothing is edited', () => {
  it('[ADSB-09] the wiring keeps the posted fields and the runs base at go, and the beat step passes them to the edit; with no posted fields it edits nothing (valid, invalid)', async () => {
    const { c, parts } = contextOf({
      state: sampleState({
        slots: [sampleSlot({ runsDone: 4 }), sampleSlot({ slot: SECOND, runsDone: 1 })],
      }),
    });
    const steps = stepsOf(c);
    const early = await valueOf(steps.beatStartLine({ now: SAMPLE_TIME }));
    expect(early).toStrictEqual({ kind: 'skipped', why: 'no-start-comment' });
    const reports = [
      {
        slot: SAMPLE_SLOT,
        harness: 'claude',
        model: 'claude-sonnet-5-5',
        start: 'ready',
        why: undefined,
      },
      {
        slot: SECOND,
        harness: 'claude',
        model: 'claude-sonnet-5-5',
        start: 'ready',
        why: undefined,
      },
    ] as const;
    const id = await valueOf(
      steps.postStartLine({ reports, previous: undefined, liftHold: false }),
    );
    expect(c.memory.startBeat.fields?.startId).toBe(c.cell.get().startId);
    expect([...c.memory.startBeat.runsAtStart]).toStrictEqual([
      [SAMPLE_SLOT, 4],
      [SECOND, 1],
    ]);
    const beat = await valueOf(steps.beatStartLine({ now: SAMPLE_TIME + BEAT_EVERY_MS }));
    expect(beat).toStrictEqual({ kind: 'edited', id });
    const body = parts.tracker
      .commentsOf(SAMPLE_SWEEP_LOG)
      .find((comment) => comment.id === id)?.body;
    expect(body?.split('\n')[0]).toContain(' beat=2026-12-18T10:04:00Z');
    expect(body?.split('\n').slice(1)).toStrictEqual([
      `SLOT ${SAMPLE_SLOT} state=idle since=2026-12-18T10:00:00Z item=none runs=0 skips=none`,
      `SLOT ${SECOND} state=idle since=2026-12-18T10:00:00Z item=none runs=0 skips=none`,
    ]);
    expect([...c.memory.startBeat.lines.keys()]).toStrictEqual([SAMPLE_SLOT, SECOND]);
    const { c: bare } = contextOf();
    await valueOf(
      bare.cell.update((state) => ({
        ...state,
        sweepLog: { ...state.sweepLog, startCommentId: id },
      })),
    );
    expect(await valueOf(stepsOf(bare).beatStartLine({ now: SAMPLE_TIME }))).toStrictEqual({
      kind: 'skipped',
      why: 'no-start-fields',
    });
  });

  it('[ADSB-10] a start comment that is gone is told once: the first beat fails with gone, the memory keeps it, and the next beats make no edit (exceptional)', async () => {
    const { c, parts } = contextOf();
    const steps = stepsOf(c);
    const reports = [
      {
        slot: SAMPLE_SLOT,
        harness: 'claude',
        model: 'claude-sonnet-5-5',
        start: 'ready',
        why: undefined,
      },
    ] as const;
    const id = await valueOf(
      steps.postStartLine({ reports, previous: undefined, liftHold: false }),
    );
    await valueOf(parts.tracker.deleteComment(id));
    const edits = (): number =>
      parts.tracker.calls.filter((call) => call.method === 'editComment').length;
    const first = await valueOf(steps.beatStartLine({ now: SAMPLE_TIME }));
    expect(first.kind === 'failed' && first.gone).toBe(true);
    expect(c.memory.startBeat.gone).toBe(true);
    const second = await valueOf(steps.beatStartLine({ now: SAMPLE_TIME + BEAT_EVERY_MS }));
    expect(second).toStrictEqual({ kind: 'skipped', why: 'comment-gone' });
    expect(edits()).toBe(1);
    expect(parts.log.events.filter((event) => event.event === 'start-beat-failed')).toHaveLength(1);
  });
});
