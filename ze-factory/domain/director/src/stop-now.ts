import type { CapReading } from '@better-effect/zf-process-rules';
import { all, any, timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { keepsOnlyRef } from '@better-effect/zf-claims';
import { CORE_LABELS, endedText, isoOf, RUN_FILES } from '@better-effect/zf-model';
import type { StateError, EndReason, SlotRecord } from '@better-effect/zf-model';
import {
  CLEAR_BUDGET_MS,
  HURRY_STEP_MS,
  SIGNAL_POLL_MS,
  endLineInputOf,
  exitCodeOf,
  holdsWork,
  liveClaimLine,
  runTable,
} from './stop-policy.ts';
import { leaseLeftLine, pressEscape, releaseJobLeases } from './stop-jobs.ts';
import type { LeaseLeft } from './stop-jobs.ts';
import type { StopPorts } from './stop-ports.ts';
import { isReleased, releaseWithin } from './stop-release.ts';
import type {
  EndAllInput,
  EndReport,
  LiveClaim,
  RunControls,
  RunSummary,
  StopNowReport,
} from './steps.ts';

function stoppedLine(hostName: string): string {
  return `contribute: stopped. The sessions stay in ${hostName}. Start again with pnpm contribute.`;
}

function stopOne(ports: StopPorts, runs: RunControls, slot: SlotRecord): Op<LiveClaim | undefined> {
  return op('stop-one')(async (ctx) => {
    runs.abortOf(slot.slot)?.abort('stop now');
    await ctx.use(pressEscape(ports, slot));
    runs.beatOf(slot.slot)?.stop();
    return ctx.use(releaseWithin(ports, slot, 'now'));
  });
}

function endSessions(ports: StopPorts, slots: readonly SlotRecord[]): Op<void> {
  return op('stop-end-sessions')(async (ctx) => {
    const deadline = ports.clock.now() + CLEAR_BUDGET_MS;
    const server = ports.state.get().coreId ?? undefined;
    const used = slots.filter(
      (slot) =>
        ports.state.get().slots.find((each) => each.slot === slot.slot)?.session.state === 'used',
    );
    const ends = used.map((slot) =>
      ports.end({
        slot: slot.slot,
        next: undefined,
        deadline,
        coreId: server,
      }),
    );
    const done = await ctx.use(settle(timeout(all(ends), CLEAR_BUDGET_MS)));
    if (done.kind !== 'ok') ports.log.event({ event: 'stop-end-incomplete' });
  });
}

type NowDone =
  | { readonly kind: 'done'; readonly live: readonly LiveClaim[] }
  | { readonly kind: 'signal' };

function working(ports: StopPorts, runs: RunControls, slots: readonly SlotRecord[]): Op<NowDone> {
  return op('stop-now-work')(async (ctx) => {
    const lives = await ctx.use(all(slots.map((slot) => stopOne(ports, runs, slot))));
    const released = slots.filter((slot) => isReleased(ports, slot.slot));
    await ctx.use(endSessions(ports, released));
    return { kind: 'done', live: lives.flatMap((claim) => (claim === undefined ? [] : [claim])) };
  });
}

function watching(ports: StopPorts, signalsAtStart: number): Op<NowDone> {
  return op('stop-now-watch')(async (ctx) => {
    for (;;) {
      const counts = ports.signals.counts();
      if (counts.sigint + counts.sigterm > signalsAtStart) return { kind: 'signal' };
      await ports.clock.sleep(SIGNAL_POLL_MS, { signal: ctx.signal });
    }
  });
}

function unreleased(ports: StopPorts): readonly SlotRecord[] {
  return ports.state
    .get()
    .slots.filter(
      (slot) => slot.role === 'worker' && holdsWork(slot) && slot.run?.finish.released === false,
    );
}

function unreleasedClaims(ports: StopPorts): readonly LiveClaim[] {
  return unreleased(ports).flatMap(({ run }) =>
    run === null ? [] : [{ issue: run.issue, ref: run.claimRef, leaseUntil: run.leaseUntil }],
  );
}

export function stopNow(
  ports: StopPorts,
  input: { readonly runs: RunControls; readonly signalsAtStart: number },
): Op<StopNowReport, StateError> {
  return op<{ errors: StateError }>('stop-now')(async (ctx) => {
    const slots = ports.state
      .get()
      .slots.filter((slot) => slot.role === 'worker' && holdsWork(slot));
    const winner = await ctx.use(
      any([working(ports, input.runs, slots), watching(ports, input.signalsAtStart)]),
    );
    if (winner.kind === 'done') {
      const left = await ctx.use(releaseJobLeases(ports, { escPasses: true }));
      for (const lease of left) ports.log.line('contribute', leaseLeftLine(lease));
    }
    const live = winner.kind === 'done' ? winner.live : unreleasedClaims(ports);
    for (const claim of live) ports.log.line('contribute', liveClaimLine(claim));
    return { exit: winner.kind === 'signal' ? 130 : undefined, live };
  });
}

function sessionsStopped(ports: StopPorts): Op<void> {
  return op('stop-sessions-stopped')(async (ctx) => {
    for (const slot of ports.state.get().slots) {
      if (slot.terminal === null) continue;
      await ctx.use(
        settle(
          ports.core.label(slot.slot, {
            [CORE_LABELS.summary]: 'stopped',
            [CORE_LABELS.where]: `${slot.slot} ${slot.model} (stopped)`,
          }),
        ),
      );
    }
  });
}

function postEnd(
  ports: StopPorts,
  input: {
    readonly reason: EndReason;
    readonly ledger: readonly RunSummary[];
    readonly live: readonly LiveClaim[];
    readonly usageUnknown: number;
    readonly cap?: CapReading;
    readonly counts?: ReadonlyMap<string, number>;
  },
): Op<boolean> {
  return op('stop-post-end')(async (ctx) => {
    const line = endLineInputOf(
      input.reason,
      input.ledger,
      input.live,
      input.usageUnknown,
      input.counts,
    );
    const posted = await ctx.use(
      settle(ports.endLine(input.cap ? { ...line, cap: input.cap } : line)),
    );
    if (posted.kind === 'ok' && posted.value.kind === 'posted') return true;
    if (posted.kind === 'ok' && posted.value.kind === 'refused') ports.log.say(posted.value.line);
    ports.log.event({ event: 'end-line-not-posted', detail: { reason: input.reason } });
    return false;
  });
}

function markEnded(ports: StopPorts): Op<void> {
  return op('stop-mark-ended')(async (ctx) => {
    const at = isoOf(ports.clock.now());
    for (const slot of ports.state.get().slots) {
      const run = slot.run;
      if (slot.role !== 'worker' || run === null || run.state === 'job' || !run.finish.released) {
        continue;
      }
      await ctx.use(
        settle(ports.files.write(run.runDir, RUN_FILES.ended, endedText(run.runId, at))),
      );
    }
  });
}

function settledSlot(slot: SlotRecord): SlotRecord {
  if (slot.role !== 'worker' || slot.run === null || slot.run.finish.released) {
    return { ...slot, run: null, phase: 'free' };
  }
  return { ...slot, phase: keepsOnlyRef(slot.run) ? 'free' : 'finishing' };
}

function settleState(ports: StopPorts): Op<void> {
  return op('stop-settle-state')(async (ctx) => {
    await ctx.use(markEnded(ports));
    const written = await ctx.use(
      settle(
        ports.state.update((state) => ({
          ...state,
          slots: state.slots.map(settledSlot),
        })),
      ),
    );
    if (written.kind !== 'ok') ports.log.event({ event: 'stop-state-not-written' });
    await ctx.use(settle(ports.store.unlock()));
  });
}

function releaseLeft(ports: StopPorts, runs: RunControls): Op<readonly LiveClaim[]> {
  return op('stop-release-left')(async (ctx) => {
    const left = unreleased(ports);
    for (const slot of left) runs.beatOf(slot.slot)?.stop();
    const lives = await ctx.use(all(left.map((slot) => releaseWithin(ports, slot, 'now'))));
    return lives.flatMap((claim) => (claim === undefined ? [] : [claim]));
  });
}

function leasesReleased(ports: StopPorts): Op<readonly LeaseLeft[]> {
  return op('stop-leases-released')(async (ctx) => {
    const released = await ctx.use(settle(releaseJobLeases(ports, { escPasses: true })));
    if (released.kind === 'ok') return released.value;
    ports.log.event({ event: 'stop-lease-release-failed' });
    return [];
  });
}

function paced<A>(
  ports: StopPorts,
  input: { readonly name: string; readonly hurry: boolean; readonly fallback: A },
  step: Op<A>,
): Op<A> {
  return op('stop-paced')(async (ctx) => {
    const from = ports.clock.now();
    const ended = (): void => {
      ports.log.event({
        event: 'stop-step-ended',
        detail: { step: input.name, ms: ports.clock.now() - from },
      });
    };
    if (!input.hurry) {
      const value = await ctx.use(step);
      ended();
      return value;
    }
    const done = await ctx.use(settle(timeout(step, HURRY_STEP_MS)));
    ended();
    if (done.kind === 'ok') return done.value;
    ports.log.event({ event: 'stop-end-step-cut', detail: { step: input.name } });
    return input.fallback;
  });
}

function liveOf(
  ports: StopPorts,
  input: { readonly live: readonly LiveClaim[]; readonly runs: RunControls },
  hurry: boolean,
): Op<readonly LiveClaim[]> {
  return op('stop-live-of')(async (ctx) => {
    if (!hurry) return [...input.live, ...(await ctx.use(releaseLeft(ports, input.runs)))];
    const known = new Set(input.live.map((claim) => claim.ref));
    return [...input.live, ...unreleasedClaims(ports).filter((claim) => !known.has(claim.ref))];
  });
}

export function endAll(ports: StopPorts, input: EndAllInput): Op<EndReport> {
  return op('stop-end-all')(async (ctx) => {
    const hurry = input.hurry === true;
    const live = await ctx.use(liveOf(ports, input, hurry));
    const leftLeases = await ctx.use(
      paced(ports, { name: 'leases', hurry, fallback: [] }, leasesReleased(ports)),
    );
    const posted = await ctx.use(
      paced(
        ports,
        { name: 'end-line', hurry, fallback: false },
        postEnd(ports, { ...input, live }),
      ),
    );
    await ctx.use(
      paced(ports, { name: 'sessions', hurry, fallback: undefined }, sessionsStopped(ports)),
    );
    await ctx.use(settleState(ports));
    const lines = [
      ...runTable(input.ledger),
      ...(input.cap
        ? [
            `Limit reached: --${input.cap.flag} ${String(input.cap.current)} / ${String(input.cap.configured)}`,
          ]
        : []),
      stoppedLine(ports.core.name),
      ...live.map(liveClaimLine),
      ...leftLeases.map(leaseLeftLine),
    ];
    return { exit: exitCodeOf(input.reason), endPosted: posted, lines };
  });
}
