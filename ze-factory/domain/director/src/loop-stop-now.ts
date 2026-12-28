import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { EndReason, StateError } from '@better-effect/zf-model';
import type { DirectorEnd, LoopContext, LoopMemory } from './loop-context.ts';
import { abortTasks, controlsOf, countOf, finishAll } from './loop-run.ts';
import type { StopSignal } from './steps.ts';
import { keepJobs } from './stop-seams.ts';

export function reasonOf(signal: StopSignal): EndReason {
  return signal.reason ?? (signal.kind === 'none' ? 'drain' : signal.kind);
}

export function ended(
  reason: EndReason,
  exit: DirectorEnd['exit'],
  lines: readonly string[],
): DirectorEnd {
  return { exit, reason, lines };
}

export function stopNowStep(context: LoopContext, memory: LoopMemory): Op<DirectorEnd, StateError> {
  return op<{ errors: StateError }>('loop-stop-now')(async (task) => {
    memory.signalsAtStart = countOf(context.deps);
    keepJobs(context.deps, reasonOf(memory.signal));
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
