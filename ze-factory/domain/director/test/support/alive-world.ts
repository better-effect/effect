import { panic, run } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import { holdPolicyOf, TICK_MS } from '@better-effect/zf-model';
import type { SlotRecord } from '@better-effect/zf-model';
import { holdsOf, parkSlot } from '@better-effect/zf-state';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { DirectorEnd } from '../../src/loop.ts';
import { runDirector } from '../../src/loop.ts';
import { selfUpdateSignal } from '../../src/self-update.ts';
import { exitCodeOf } from '../../src/stop-policy.ts';
import { checkBreakers } from '../../src/stop.ts';
import type { Steps } from '../../src/steps.ts';
import { activeAt, anyActiveAt, MINUTE_MS, quietSince } from './alive-faults.ts';
import type { FaultKind, Schedule } from './alive-faults.ts';
import { aliveSteps, RUN_MS, STEP_MS } from './alive-steps.ts';
import type { AliveEnv, Track } from './alive-steps.ts';
import { testDeps } from './context.ts';
import type { TestDeps } from './context.ts';
import { TEXTS } from './drive.ts';
import { done, quietSteps } from './quiet-steps.ts';
import { stopRig } from './stop-rig.ts';

export { BURST_SLOT, RUN_MS, STEP_MS } from './alive-steps.ts';

const FLUSHES = 6;
const DIALOG = 'Do you trust the files in this folder?\n❯ 1. Yes\n  2. No';
const PLAIN = '$ ';
const START_AT = Date.parse('2026-12-18T10:00:00Z');
const SLOTS: readonly SlotRecord[] = Object.freeze([
  sampleSlot({ slot: 'w1', agentId: 'octo/mbp/w1' }),
  sampleSlot({ slot: 'w2', agentId: 'octo/mbp/w2' }),
  sampleSlot({ slot: 'w3', agentId: 'octo/mbp/w3', harness: 'codex', vendor: 'openai' }),
  sampleSlot({ slot: 'w4', agentId: 'octo/mbp/w4', harness: 'codex', vendor: 'openai' }),
]);

export interface Peak {
  bytes: number;
  failedAt: number;
  environmentEnds: number;
  holds: number;
}

export interface World {
  readonly parts: TestDeps;
  readonly ends: DirectorEnd[];
  readonly problems: string[];
  readonly peak: Peak;
  readonly longest: Map<string, number>;
  readonly doneByDay: number[];
  readonly escalations: () => number;
  readonly elapsed: () => number;
  readonly step: () => Promise<boolean>;
  readonly stop: () => Promise<void>;
}

export function aliveWorld(schedule: Schedule): World {
  const ref: { parts: TestDeps | undefined } = { parts: undefined };
  const skew = { ms: 0 };
  const was = new Map<FaultKind, boolean>();
  const parted = (): TestDeps => ref.parts ?? panic(new Error('the world has no parts yet'));
  const nowOf = (): number => parted().clock.now() + skew.ms;
  const elapsed = (): number => nowOf() - START_AT;
  const env: AliveEnv = {
    parted,
    nowOf,
    elapsed,
    on: (kind) => activeAt(schedule, kind, elapsed()),
    tracks: new Map<string, Track>(),
    counts: { issue: 0, escalated: 0 },
    armed: { selfUpdate: false },
    doneDays: [],
  };
  const steps: Partial<Steps> = {
    ...aliveSteps(env),
    endAll: (input) => done({ exit: exitCodeOf(input.reason), endPosted: true, lines: [] }),
    selfUpdateDue: () => done(selfUpdateSignal(parted().plan, parted().cell.get())),
    checkBreakers: (input) => {
      const { cell, log, core, clock } = parted();
      const rig = stopRig({ slots: [...SLOTS] });
      return checkBreakers({ ...rig.ports, state: cell, log, core, clock }, input);
    },
  };
  const parts = testDeps({
    steps: { ...quietSteps(), ...steps },
    texts: TEXTS,
    state: sampleState({ slots: [...SLOTS] }),
    terminals: SLOTS.map((slot) => ({
      name: slot.slot,
      slot: slot.slot,
      kind: slot.harness,
      status: 'idle' as const,
      screen: PLAIN,
    })),
  });
  ref.parts = parts;
  const clock: Clock = {
    now: nowOf,
    monotonic: () => parts.clock.monotonic(),
    sleep: async (ms, options) => {
      await parts.clock.sleep(ms >= TICK_MS ? STEP_MS : ms, options);
    },
  };
  const deps = { ...parts.deps, clock };
  const running: { end: DirectorEnd | undefined; finished: Promise<void> | undefined } = {
    end: undefined,
    finished: undefined,
  };
  const world: World = {
    parts,
    ends: [],
    problems: [],
    peak: { bytes: 0, failedAt: 0, environmentEnds: 0, holds: 0 },
    longest: new Map<string, number>(),
    doneByDay: env.doneDays,
    escalations: () => env.counts.escalated,
    elapsed,
    step: async () => stepOnce(),
    stop: async () => stopAll(),
  };

  function launch(restart: boolean): void {
    running.end = undefined;
    const plan = restart ? { ...parts.plan, restart: true } : parts.plan;
    running.finished = (async (): Promise<void> => {
      const result = await run(runDirector(plan, deps), {}, { clock });
      if (result.kind === 'ok') running.end = result.value;
      else world.problems.push(`the director returned ${result.kind}`);
    })();
  }

  async function flush(): Promise<void> {
    for (let count = 0; count < FLUSHES; count += 1) await parts.clock.advance(0);
  }

  async function parkScreens(): Promise<void> {
    for (const slot of parts.cell.get().slots.filter((each) => each.harness === 'claude')) {
      const held = holdsOf(parts.cell.get()).some((each) => each.scope === `slot:${slot.slot}`);
      if (held || slot.run !== null) continue;
      const scope = `slot:${slot.slot}` as const;
      parts.core.setScreen(slot.slot, DIALOG);
      await run(
        parkSlot(parts.cell, {
          slot: slot.slot,
          cause: 'start-screen',
          evidence: 'a trust dialog',
          now: nowOf(),
          policy: holdPolicyOf(parts.plan.config.breakers, scope, 'start-screen'),
        }),
      );
    }
  }

  function changed(kind: FaultKind): boolean {
    return env.on(kind) !== (was.get(kind) ?? false);
  }

  function jumpEdge(): void {
    const slept = schedule.sleeps.find(
      (each) => each.atMs <= elapsed() && each.atMs > elapsed() - STEP_MS,
    );
    if (slept !== undefined) skew.ms += slept.lastsMs;
    if (changed('core')) {
      parts.core.setAnswers(!env.on('core'));
      if (!env.on('core')) parts.core.setInstanceID('server-2');
    }
    if (changed('selfUpdate') && env.on('selfUpdate')) env.armed.selfUpdate = true;
  }

  async function edges(): Promise<void> {
    jumpEdge();
    if (env.on('screen')) await parkScreens();
    if (changed('screen') && !env.on('screen')) {
      for (const slot of SLOTS) parts.core.setScreen(slot.slot, PLAIN);
    }
    for (const kind of ['core', 'selfUpdate', 'screen'] as const) was.set(kind, env.on(kind));
  }

  function noteHold(record: ReturnType<typeof holdsOf>[number], quiet: number | undefined): void {
    const key = `${record.scope} ${record.cause}`;
    const policy = holdPolicyOf(parts.plan.config.breakers, record.scope, record.cause);
    const minutes = Math.round((nowOf() - Date.parse(record.since)) / MINUTE_MS);
    world.longest.set(key, Math.max(world.longest.get(key) ?? 0, minutes));
    if (quiet === undefined) return;
    const free = nowOf() - Math.max(START_AT + quiet + skew.ms, Date.parse(record.since));
    const allowed = policy.maxMs * 1.2 + RUN_MS + 2 * STEP_MS;
    if (free > allowed) {
      world.problems.push(
        `${key} still held ${String(Math.round(free / MINUTE_MS))} min after the faults ended`,
      );
    }
  }

  function sample(): void {
    const current = parts.cell.get();
    const holds = holdsOf(current);
    const { peak } = world;
    peak.bytes = Math.max(peak.bytes, JSON.stringify(current).length);
    peak.failedAt = Math.max(peak.failedAt, current.counters.failedAt.length);
    const ends = current.counters.environmentEnds?.length ?? 0;
    peak.environmentEnds = Math.max(peak.environmentEnds, ends);
    peak.holds = Math.max(peak.holds, holds.length);
    const quiet = anyActiveAt(schedule, elapsed()) ? undefined : quietSince(schedule, elapsed());
    for (const record of holds) noteHold(record, quiet);
  }

  async function stepOnce(): Promise<boolean> {
    await edges();
    await parts.clock.advance(STEP_MS);
    await flush();
    sample();
    const { end } = running;
    if (end === undefined) return true;
    world.ends.push(end);
    if (end.reason !== 'self-update' || end.exit !== 75) return false;
    env.armed.selfUpdate = false;
    launch(true);
    return true;
  }

  async function stopAll(): Promise<void> {
    parts.signals.send('SIGINT');
    for (let count = 0; count < 20 && running.end === undefined; count += 1) {
      await parts.clock.advance(STEP_MS);
      await flush();
    }
    if (running.end !== undefined) world.ends.push(running.end);
    await running.finished;
  }

  launch(false);
  return world;
}
