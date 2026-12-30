import { op, settle } from '@better-effect/kernel';
import { onAborted } from '@better-effect/kernel/internal';
import type { Op, Result, Scope } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import type { DirectorEnd, LoopContext, LoopMemory } from './loop-context.ts';
import { countOf } from './loop-run.ts';
import type { StopSignal } from './steps.ts';
import { wakeTick } from './stop-seams.ts';
import { resumeEnd } from './stop-resume-end.ts';

type Tick = Op<DirectorEnd | undefined, StateError>;
type Ticked = Result<DirectorEnd | undefined, StateError>;

export interface ResumeWatch {
  readonly guard: (tick: Tick) => Op<Ticked>;
  readonly close: () => void;
}

export function resumeAsked(context: LoopContext, memory: LoopMemory): Op<StopSignal | undefined> {
  return op('resume-asked')(async (task) => {
    if (memory.signal.kind === 'now' || memory.ending || memory.resuming) return undefined;
    const { files, signals } = context.deps;
    const read = await task.use(settle(files.stop.read()));
    const stopFile = read.kind === 'ok' ? read.value : undefined;
    const asked = context.steps.stopKind({
      signals: signals.counts(),
      stopFile,
      teamStop: undefined,
      onceDone: false,
      previous: memory.signal,
    });
    if (asked.kind !== 'resume') return undefined;
    if (stopFile !== undefined) await task.use(settle(files.stop.remove()));
    return asked;
  });
}

interface Asked {
  signal: StopSignal | undefined;
  wake: () => void;
}

function isDue(asked: Asked, memory: LoopMemory): asked is Asked & { signal: StopSignal } {
  return asked.signal !== undefined && !memory.resuming && !memory.ending;
}

function stopReader(context: LoopContext, memory: LoopMemory, asked: Asked): Op<void> {
  return op('resume-stop-reader')(async (task) => {
    const closed = Promise.withResolvers<undefined>();
    const detach = onAborted(task.signal, () => {
      closed.resolve(undefined);
    });
    try {
      let seen = countOf(context.deps);
      while (!task.signal.aborted && asked.signal === undefined) {
        const arrival = context.deps.signals.arrival();
        const found = await task.use(resumeAsked(context, memory));
        if (found !== undefined) {
          asked.signal = found;
          asked.wake();
          return;
        }
        await Promise.race([arrival, closed.promise]);
        const count = countOf(context.deps);
        if (count > seen) {
          context.deps.log.event({ event: 'signal-arrived', detail: { count } });
          wakeTick(memory);
        }
        seen = count;
      }
    } finally {
      detach();
    }
  });
}

export function watchResume(
  context: LoopContext,
  memory: LoopMemory,
  scope: Scope<never, object>,
): ResumeWatch {
  const asked: Asked = { signal: undefined, wake: () => undefined };
  let endReader = (): void => undefined;
  let reading = false;
  const guard = (tick: Tick): Op<Ticked> =>
    op('resume-guard')(async (task) => {
      if (!reading) {
        reading = true;
        const reader = scope.spawn(stopReader(context, memory, asked));
        endReader = () => {
          reader.abort('end');
        };
      }
      if (asked.signal === undefined) {
        const found = await task.use(resumeAsked(context, memory));
        asked.signal ??= found;
      }
      if (asked.signal !== undefined) {
        return task.use(settle(resumeEnd(context, memory, asked.signal)));
      }
      const woken = Promise.withResolvers<undefined>();
      asked.wake = () => {
        woken.resolve(undefined);
      };
      const running = scope.spawn(settle(tick));
      await Promise.race([running.done, woken.promise]);
      if (isDue(asked, memory)) {
        running.abort('stop resume');
        return task.use(settle(resumeEnd(context, memory, asked.signal)));
      }
      const ended = await running.done;
      return ended.kind === 'ok' ? ended.value : ended;
    });
  return {
    guard,
    close: () => {
      endReader();
    },
  };
}
