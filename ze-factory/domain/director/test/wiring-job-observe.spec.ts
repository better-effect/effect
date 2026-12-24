import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { TelemetryCell } from '@better-effect/zf-ports';
import { sampleKnowledge, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { launchDepsOf, sessionDepsOf } from '../src/wiring-deps.ts';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { jobPortsOf } from '../src/wiring-jobs.ts';
import { stepsOf } from '../src/wiring.ts';
import type { WatchMemory, WatchOutcome } from '../src/steps.ts';
import { done } from './support/quiet-steps.ts';
import { testDeps, testHeavy } from './support/context.ts';
import { WATCH_MEMORY } from './support/drive.ts';

const JOB_RUN = sampleRun({ runId: 'octo/mbp/mbp-triage@20261218T090000Z' });
const ROW: TelemetryCell = {
  state: 'working',
  verdict: 'ok',
  tokensIn: 1,
  tokensCached: 0,
  tokensOut: 1,
  cost: 0,
  unpriced: [],
  lastEventAt: 5,
  sessions: 1,
  pricesChecked: undefined,
};
const SEEN: WatchMemory = { ...WATCH_MEMORY, screen: 'triage screen', screenChangedAt: 77 };

interface Asked {
  readonly memory: WatchMemory | undefined;
  readonly telemetry: TelemetryCell;
}

function rig(outcomes: readonly WatchOutcome[], withRun = true) {
  const base = testDeps({
    state: sampleState({
      slots: [sampleSlot({ role: 'triage', phase: 'running', run: withRun ? JOB_RUN : null })],
    }),
  });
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
    commonDir: '/work/effect/.git',
  };
  const asked: Asked[] = [];
  const queue = [...outcomes];
  const steps = stepsOf(c);
  const session = sessionDepsOf(c, new Set<string>());
  const ports = jobPortsOf(c, {
    session,
    launch: launchDepsOf(c, session),
    watch: (input) => {
      asked.push({ memory: input.memory, telemetry: input.telemetry });
      const next = queue.shift();
      return done(next ?? { kind: 'keep', memory: SEEN, lastActivityAt: 0 });
    },
    stand: steps.standOnBase,
  });
  return { c, ports, asked, slot: base.cell.get().slots[0]?.slot ?? '' };
}

describe('job pass observe: unit tests generated from this BDD description: Given a job slot with a live run and a watch step, When the pass is observed tick after tick, Then the watch memory of the run is kept between ticks, the cached telemetry row of the agent is passed on, an idle pane that the watch wants to nudge is turn-ended, an ended watch stores no memory, a cleared slot drops the memory of its run (ADJO-05) and a slot with no run is watched with no memory (ADJO-04)', () => {
  it('[ADJO-01] the watch memory of the run is stored after a keep and handed to the next observation (valid)', async () => {
    const parts = rig([{ kind: 'keep', memory: SEEN, lastActivityAt: 0 }]);
    const first = await run(parts.ports.observe(parts.slot));
    expect(first.kind === 'ok' && first.value).toStrictEqual({ kind: 'working' });
    expect(parts.c.memory.watch.get(JOB_RUN.runId)).toBe(SEEN);
    await run(parts.ports.observe(parts.slot));
    expect(parts.asked.map((each) => each.memory)).toStrictEqual([undefined, SEEN]);
  });

  it('[ADJO-02] the cached telemetry row of the agent reaches the watch, and a stale cache gives no-data (valid, invalid)', async () => {
    const parts = rig([]);
    const record = parts.c.cell.get().slots[0];
    const now = parts.c.deps.clock.now();
    parts.c.memory.telemetry = {
      at: now,
      rows: new Map<string, TelemetryCell>([[record?.agentId ?? '', ROW]]),
    };
    await run(parts.ports.observe(parts.slot));
    expect(parts.asked[0]?.telemetry).toBe(ROW);
    parts.c.memory.telemetry = undefined;
    await run(parts.ports.observe(parts.slot));
    expect(parts.asked[1]?.telemetry).toBe('no-data');
  });

  it('[ADJO-03] a nudge is stored and shown as turn-ended, and an end stores nothing (valid, exceptional)', async () => {
    const parts = rig([
      { kind: 'nudge', count: 1, memory: SEEN },
      { kind: 'end', cause: 'no-result', stopped: false },
    ]);
    const nudged = await run(parts.ports.observe(parts.slot));
    expect(nudged.kind === 'ok' && nudged.value).toStrictEqual({ kind: 'turn-ended' });
    expect(parts.c.memory.watch.get(JOB_RUN.runId)).toBe(SEEN);
    parts.c.memory.watch.clear();
    const ended = await run(parts.ports.observe(parts.slot));
    expect(ended.kind === 'ok' && ended.value).toStrictEqual({ kind: 'stuck', why: 'no-result' });
    expect(parts.c.memory.watch.size).toBe(0);
  });

  it('[ADJO-04] a slot with no run is watched with no memory and nothing is stored (exceptional)', async () => {
    const parts = rig([], false);
    await run(parts.ports.observe(parts.slot));
    expect(parts.asked).toHaveLength(1);
    expect(parts.asked[0]?.memory).toBeUndefined();
    expect(parts.c.memory.watch.size).toBe(0);
  });

  it('[ADJO-05] clearing the job slot drops the watch memory of its run and keeps the memory of another run (valid)', async () => {
    const parts = rig([]);
    parts.c.memory.watch.set(JOB_RUN.runId, SEEN);
    parts.c.memory.watch.set('other-run', SEEN);
    await run(parts.ports.clear(parts.slot, ''));
    expect([...parts.c.memory.watch.keys()]).toStrictEqual(['other-run']);
  });
});
