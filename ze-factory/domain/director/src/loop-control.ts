import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf } from '@better-effect/zf-model';
import type { StateError, EndReason } from '@better-effect/zf-model';
import type { DirectorEnd, LoopContext, LoopMemory } from './loop-context.ts';
import { capDrainBound } from './loop-cap-drain.ts';
import { selfDrainBound } from './loop-self-drain.ts';
import { abortTasks, controlsOf, countOf, finishAll } from './loop-run.ts';
import type { StopSignal } from './steps.ts';
import { breakerStep, fatalStep, harnessScreenStep, teamStopStep } from './holds.ts';
import { drainingLine, onceDone } from './stop-policy.ts';
import { noteStopEnded } from './stop-note.ts';

const RANK: Readonly<Record<StopSignal['kind'], number>> = Object.freeze({
  none: 0,
  drain: 1,
  now: 2,
});

export function strongest(first: StopSignal, second: StopSignal | undefined): StopSignal {
  return second !== undefined && RANK[second.kind] > RANK[first.kind] ? second : first;
}

function isNewStop(next: StopSignal, previous: StopSignal): boolean {
  return next.kind !== 'none' && (next.kind !== previous.kind || next.reason !== previous.reason);
}

function reasonOf(signal: StopSignal): EndReason {
  return signal.reason ?? (signal.kind === 'now' ? 'now' : 'drain');
}

function ended(
  reason: EndReason,
  exit: DirectorEnd['exit'],
  lines: readonly string[],
): DirectorEnd {
  return { exit, reason, lines };
}

function noteDrain(context: LoopContext, memory: LoopMemory, next: StopSignal): void {
  const count = countOf(context.deps);
  const fresh = count > memory.signalsSeen;
  const old = memory.signal;
  memory.signalsSeen = count;
  if (fresh && next.kind === 'drain' && old.kind === 'drain' && old.by !== 'sigint') {
    context.deps.log.line('contribute', drainingLine(old.why));
  }
}

function drainStep(
  context: LoopContext,
  memory: LoopMemory,
): Op<DirectorEnd | undefined, StateError> {
  return op<{ errors: StateError }>('loop-drain')(async (task) => {
    const status = await task.use(context.steps.drain({ runs: controlsOf(memory) }));
    if (status === 'running') return undefined;
    const reason = reasonOf(memory.signal);
    const end = await task.use(finishAll(context, memory, reason, []));
    return ended(reason, end.exit, end.lines);
  });
}

function stopNowStep(context: LoopContext, memory: LoopMemory): Op<DirectorEnd, StateError> {
  return op<{ errors: StateError }>('loop-stop-now')(async (task) => {
    memory.signalsAtStart = countOf(context.deps);
    const report = await task.use(
      context.steps.stopNow({ runs: controlsOf(memory), signalsAtStart: memory.signalsAtStart }),
    );
    abortTasks(memory, 'stop now');
    const reason = reasonOf(memory.signal);
    const end = await task.use(
      finishAll(context, memory, reason, report.live, report.exit === 130),
    );
    return ended(reason, report.exit ?? end.exit, end.lines);
  });
}

function stopStep(
  context: LoopContext,
  memory: LoopMemory,
): Op<DirectorEnd | undefined, StateError> {
  return op<{ errors: StateError }>('loop-stop')(async (task) => {
    if (memory.signal.kind === 'now') return task.use(stopNowStep(context, memory));
    if (memory.signal.kind === 'drain') return task.use(drainStep(context, memory));
    return undefined;
  });
}

function contained<A, E>(
  context: LoopContext,
  name: string,
  make: () => Op<A, E>,
): Op<A | undefined> {
  return op('loop-contained')(async (task) => {
    const done = await task.use(
      settle(op<{ errors: E }>('loop-contained-hook')(async (inner) => inner.use(make()))),
    );
    if (done.kind === 'ok') return done.value;
    context.deps.log.event({
      event: 'tick-step-failed',
      detail: { step: `${name}: ${messageOf(done)}`.slice(0, 300), inRow: 0 },
    });
    return undefined;
  });
}

export function controlStep(
  context: LoopContext,
  memory: LoopMemory,
): Op<DirectorEnd | undefined, StateError> {
  return op<{ errors: StateError }>('loop-control')(async (task) => {
    const { deps, steps } = context;
    const now = deps.clock.now();
    const teamStop = await task.use(steps.readTeamStop({ now }));
    const stopFile = await task.use(deps.files.stop.read());
    if (stopFile !== undefined) await task.use(deps.files.stop.remove());
    const read = steps.stopKind({
      signals: deps.signals.counts(),
      stopFile,
      teamStop,
      onceDone: onceDone(context.cell.get(), context.plan.flags.once, memory.candidates.idleSeen),
      previous: memory.signal,
    });
    const capped = steps.capsReached({ state: context.cell.get(), now });
    await task.use(contained(context, 'team-stop', () => teamStopStep(context, teamStop, now)));
    await task.use(contained(context, 'harness-screen', () => harnessScreenStep(context, now)));
    await task.use(contained(context, 'breakers', () => breakerStep(context, now)));
    await task.use(contained(context, 'fatal', () => fatalStep(context, memory, now)));
    const update = await task.use(
      contained(context, 'self-update', () => steps.selfUpdateDue({ now })),
    );
    const signal = strongest(strongest(read, capped), update);
    noteDrain(context, memory, signal);
    if (isNewStop(signal, memory.signal)) {
      memory.stopAskedAt ??= now;
      memory.signal = signal;
      if (signal.cap) deps.log.event({ event: 'limit-reached', detail: { ...signal.cap } });
      await task.use(steps.applyStop({ signal }));
    }
    memory.signal = signal.kind === 'none' ? memory.signal : signal;
    await task.use(capDrainBound(context, memory, now));
    await task.use(selfDrainBound(context, memory, now));
    const broken = await task.use(
      contained(context, 'check-breakers', () => steps.checkBreakers({ now })),
    );
    for (const line of broken ?? []) deps.log.warn(line);
    const end = await task.use(stopStep(context, memory));
    if (end !== undefined) noteStopEnded(context, memory, end);
    return end;
  });
}
