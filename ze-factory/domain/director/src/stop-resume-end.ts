import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { HOME_FILES, homeOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { DirectorEnd, LoopContext, LoopMemory } from './loop-context.ts';
import { readResume, writeResume } from './resume-file.ts';
import type { StopSignal } from './steps.ts';
import { stopNowStep } from './loop-stop-now.ts';
import { noteStopEnded } from './stop-note.ts';
import { NO_STOP } from './stop-policy.ts';
import { noteStop, resumeStop } from './stop-resume.ts';

const DRAIN_LINE = 'contribute: --stop came during the resume stop. The next start drains.';

export function lateStop(context: LoopContext): Op<StopSignal | undefined> {
  return op('resume-late-stop')(async (task) => {
    const { stop } = context.deps.files;
    const read = await task.use(settle(stop.read()));
    const stopFile = read.kind === 'ok' ? read.value : undefined;
    if (stopFile === undefined) return undefined;
    await task.use(settle(stop.remove()));
    const word = context.steps.stopKind({
      signals: { sigint: 0, sigterm: 0 },
      stopFile,
      teamStop: undefined,
      onceDone: false,
      previous: NO_STOP,
    });
    if (word.kind !== 'now' && word.kind !== 'drain') return undefined;
    noteStop(context, word);
    return word;
  });
}

function drainCarried(context: LoopContext): Op<void> {
  return op('resume-carry-drain')(async (task) => {
    const { cell, deps } = context;
    const read = await task.use(settle(readResume(deps, cell.get().startId)));
    const data = read.kind === 'ok' ? read.value : undefined;
    const saved =
      data === undefined
        ? undefined
        : await task.use(settle(writeResume(deps, { ...data, stop: 'drain' })));
    if (saved?.kind !== 'ok') deps.log.event({ event: 'resume-state-not-written' });
  });
}

function endedResume(
  context: LoopContext,
  memory: LoopMemory,
  signal: StopSignal,
): Op<DirectorEnd, StateError> {
  return op<{ errors: StateError }>('resume-end')(async (task) => {
    const end = await task.use(resumeStop(context, memory, signal));
    const late = await task.use(lateStop(context));
    if (late === undefined) return end;
    if (late.kind === 'drain') {
      await task.use(drainCarried(context));
      return { ...end, lines: [...end.lines, DRAIN_LINE] };
    }
    const { env, files, host } = context.deps;
    memory.signal = late;
    memory.resuming = false;
    await task.use(
      settle(files.runs.remove(path.join(homeOf(env, host.userHome), HOME_FILES.resume))),
    );
    await task.use(settle(context.steps.applyStop({ signal: late })));
    return task.use(stopNowStep(context, memory));
  });
}

export function resumeEnd(
  context: LoopContext,
  memory: LoopMemory,
  signal: StopSignal,
): Op<DirectorEnd, StateError> {
  return op<{ errors: StateError }>('resume-end-noted')(async (task) => {
    const end = await task.use(endedResume(context, memory, signal));
    noteStopEnded(context, memory, end);
    return end;
  });
}
