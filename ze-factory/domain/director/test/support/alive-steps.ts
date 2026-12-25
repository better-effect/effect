import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { probeAllowance, slotHeld } from '@better-effect/zf-claims';
import { runEndClassOf } from '@better-effect/zf-model';
import type { SlotRecord, StateError } from '@better-effect/zf-model';
import { sampleLimits, sampleRun } from '@better-effect/zf-testkit';
import { holdPolicyOf } from '@better-effect/zf-model';
import { parkSlot } from '@better-effect/zf-state';
import { afterRun } from '../../src/finish-state.ts';
import { settleEnd } from '../../src/holds.ts';
import type { Steps, WatchMemory } from '../../src/steps.ts';
import { DAY_MS, HOUR_MS, MINUTE_MS } from './alive-faults.ts';
import type { FaultKind } from './alive-faults.ts';
import type { TestDeps } from './context.ts';
import { WATCH_MEMORY } from './drive.ts';
import { done } from './quiet-steps.ts';

export const STEP_MS = 5 * MINUTE_MS;
export const RUN_MS = 30 * MINUTE_MS;
export const BURST_SLOT = 'w2';
const DIALOG = 'Do you trust the files in this folder?\n❯ 1. Yes\n  2. No';
const ISSUES = 200;
const LIMITS = sampleLimits();

export interface Track {
  readonly startedAt: number;
  worked: number;
  lastAt: number;
}

export interface AliveEnv {
  readonly parted: () => TestDeps;
  readonly nowOf: () => number;
  readonly elapsed: () => number;
  readonly on: (kind: FaultKind) => boolean;
  readonly tracks: Map<string, Track>;
  readonly counts: { issue: number; escalated: number };
  readonly armed: { selfUpdate: boolean };
  readonly doneDays: number[];
}

function stampOf(at: number): string {
  return new Date(at)
    .toISOString()
    .replaceAll(/[-:]/gu, '')
    .replace(/\.\d{3}/u, '');
}

export function faultCauseOf(env: AliveEnv): string | undefined {
  if (env.on('gate')) return 'gate-tool-fault: pnpm exec';
  if (env.on('tracker')) return 'outage';
  if (env.on('disk')) return 'environment: no space left on device';
  return undefined;
}

function claimable(env: AliveEnv, input: { readonly exclude: readonly string[] }): SlotRecord[] {
  const state = env.parted().cell.get();
  const allowed = probeAllowance(state);
  return state.slots.filter(
    (slot) =>
      slot.role === 'worker' &&
      slot.phase === 'free' &&
      slot.run === null &&
      (slot.session.state === 'ready' || slot.session.state === 'cleared') &&
      !input.exclude.includes(slot.slot) &&
      !slotHeld(state, slot) &&
      allowed(slot),
  );
}

function started(env: AliveEnv, slot: SlotRecord, now: number): SlotRecord {
  env.counts.issue += 1;
  const issue = 100 + (env.counts.issue % ISSUES);
  const runID = `${slot.agentId}@${stampOf(now)}`;
  env.tracks.set(slot.slot, { startedAt: now, worked: 0, lastAt: now });
  const run = sampleRun({
    issue,
    runId: runID,
    runDir: `/runs/${runID}`,
    claimRef: `claim/plan-${String(issue)}`,
    claimCommentId: null,
  });
  return { ...slot, phase: 'running', run };
}

function claimStep(env: AliveEnv): Steps['claimForFreeSlots'] {
  return (input) =>
    op<{ errors: StateError }>('alive-claim')(async (ctx) => {
      const taken = claimable(env, input).map((slot) => slot.slot);
      const now = env.nowOf();
      await ctx.use(
        env.parted().cell.update((state) => ({
          ...state,
          slots: state.slots.map((slot) =>
            taken.includes(slot.slot) ? started(env, slot, now) : slot,
          ),
        })),
      );
      return { claimed: [], idle: [], resumed: [], boardFailure: undefined, fatal: undefined };
    });
}

function keepOf(memory: WatchMemory, now: number) {
  return { kind: 'keep' as const, memory, lastActivityAt: now };
}

function frozenOutcome(
  env: AliveEnv,
  vendor: string | undefined,
  before: WatchMemory,
  now: number,
) {
  if (env.on('core')) return keepOf({ ...before, missedTicks: 1 }, now);
  if (vendor === 'openai' && env.on('provider')) {
    const since = before.providerSince ?? now;
    return keepOf(
      { ...before, missedTicks: 0, providerSince: since, providerSaid: 'usage-limit' },
      now,
    );
  }
  return undefined;
}

function watchOutcome(env: AliveEnv, input: Parameters<Steps['watchSlot']>[0]) {
  const record = env
    .parted()
    .cell.get()
    .slots.find((each) => each.slot === input.slot);
  const now = env.nowOf();
  const track = env.tracks.get(input.slot) ?? { startedAt: now, worked: 0, lastAt: now };
  env.tracks.set(input.slot, track);
  const before: WatchMemory = input.memory ?? WATCH_MEMORY;
  const gap = now - track.lastAt;
  track.lastAt = now;
  const frozen = frozenOutcome(env, record?.vendor, before, now);
  if (frozen !== undefined) return frozen;
  const memory: WatchMemory = {
    ...before,
    missedTicks: 0,
    providerSince: undefined,
    providerSaid: undefined,
  };
  track.worked += gap;
  if (env.on('burst') && input.slot === BURST_SLOT && track.worked >= STEP_MS) {
    return { kind: 'end' as const, cause: 'no-result' as const, stopped: false };
  }
  const needed = faultCauseOf(env) === undefined ? RUN_MS : STEP_MS;
  return track.worked >= needed ? { kind: 'turn-ended' as const, memory } : keepOf(memory, now);
}

function watchStep(env: AliveEnv): Steps['watchSlot'] {
  return (input) => done(watchOutcome(env, input));
}

export function parkAsSessionStart(env: AliveEnv, slot: string): Op<void, StateError> {
  const { cell, plan, core } = env.parted();
  return op<{ errors: StateError }>('alive-park-screen')(async (ctx) => {
    core.setScreen(slot, DIALOG);
    await ctx.use(
      parkSlot(cell, {
        slot,
        cause: 'start-screen',
        evidence: 'a trust dialog',
        now: env.nowOf(),
        policy: holdPolicyOf(plan.config.breakers, `slot:${slot}`, 'start-screen'),
      }),
    );
  });
}

function finishStep(env: AliveEnv): Steps['finishRun'] {
  return (request) =>
    op<{ errors: StateError }>('alive-finish')(async (ctx) => {
      const { cell, log, plan } = env.parted();
      const record = cell.get().slots.find((each) => each.slot === request.slot);
      if (record?.run === undefined || record.run === null) return { kind: 'no-run' as const };
      const cause = request.outcome === 'failed' ? request.cause : faultCauseOf(env);
      const failed = cause !== undefined;
      const end = {
        outcome: failed ? ('failed' as const) : ('completed' as const),
        released: failed ? ('stopped' as const) : ('done' as const),
        made: !failed,
        cause,
        kept: false,
        moved: !failed,
        stage: record.run.state,
      };
      const now = env.nowOf();
      const windows = {
        runnerWindowMs: LIMITS.failedRuns.runnerWindowMs,
        environmentWindowMs: plan.config.breakers.environmentFailures.windowMinutes * MINUTE_MS,
      };
      const settle = (state: Parameters<typeof afterRun>[0]) =>
        afterRun(
          state,
          request.slot,
          end,
          now,
          LIMITS.itemCooldown,
          LIMITS.breaker,
          LIMITS.itemFailureWindow,
          windows,
        );
      await ctx.use(cell.update(settle));
      const facts = {
        slot: request.slot,
        vendor: record.vendor,
        class: runEndClassOf(end.outcome, end.cause),
      };
      await ctx.use(settleEnd({ state: cell, log, breakers: plan.config.breakers }, facts, now));
      if (record.harness === 'claude' && env.on('screen')) {
        await ctx.use(parkAsSessionStart(env, request.slot));
      }
      env.tracks.delete(request.slot);
      if (!failed) env.doneDays.push(Math.floor(env.elapsed() / DAY_MS));
      return {
        kind: 'finished' as const,
        summary: {
          slot: request.slot,
          issue: record.run.issue,
          state: record.run.state,
          outcome: end.outcome,
          minutes: 0,
          tokens: undefined,
        },
        runDir: record.run.runDir,
        fatal: undefined,
      };
    });
}

function probeStep(env: AliveEnv): Steps['probeHold'] {
  return ({ record, now }) => {
    if (record.cause === 'base-move' || record.cause === 'self-update') {
      return done({ kind: 'later' as const, notBefore: now + HOUR_MS });
    }
    const failing =
      (record.cause === 'tracker-down' && env.on('tracker')) ||
      (record.cause === 'gate-tools' && env.on('gate')) ||
      (record.cause === 'disk-low' && env.on('disk'));
    return done(
      failing
        ? { kind: 'failed' as const, evidence: `${record.cause} still` }
        : { kind: 'passed' as const },
    );
  };
}

function retryStep(env: AliveEnv): Steps['retryStart'] {
  return (input) =>
    op<{ errors: StateError }>('alive-retry-start')(async (ctx) => {
      await ctx.use(
        env.parted().cell.update((state) => ({
          ...state,
          slots: state.slots.map((slot) =>
            slot.slot === input.slot
              ? { ...slot, session: { ...slot.session, state: 'ready' as const } }
              : slot,
          ),
        })),
      );
      return { start: 'ready' as const };
    });
}

export function aliveSteps(env: AliveEnv): Partial<Steps> {
  return {
    claimForFreeSlots: claimStep(env),
    watchSlot: watchStep(env),
    finishRun: finishStep(env),
    probeHold: probeStep(env),
    retryStart: retryStep(env),
    postHoldEscalation: () => {
      env.counts.escalated += 1;
      return done(true);
    },
    standOnBase: () =>
      done({
        mainSha: 'a',
        dirty: [],
        newerSelf: env.armed.selfUpdate,
        pendingSelf: false,
        behind: env.on('behind'),
        changed: ['ze-factory/apps/cli/src/cli.ts'],
      }),
  };
}
