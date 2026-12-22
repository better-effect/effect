import { map } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import { beatStartLine, followSweepLog, postStartLine } from '@better-effect/zf-jobs';
import type { SweepDeps } from '@better-effect/zf-jobs';
import type { WiringContext } from './loop-context.ts';
import { slotLinesOf } from './start-beat.ts';
import type { SlotFacts } from './start-beat.ts';
import type { Steps } from './steps.ts';

function factsOf(c: WiringContext, now: number): SlotFacts {
  const { memory } = c;
  return {
    now,
    startedAt: c.cell.get().startedAt,
    retiring: memory.retiring,
    starting: new Set(memory.tasks.keys()),
    lastTry: memory.lastTry,
    waitingSince: (slot) => c.heavy.waitingSince(slot),
    passes: memory.candidates.passes,
    runsAtStart: memory.startBeat.runsAtStart,
    previous: memory.startBeat.lines,
  };
}

export function startBeatStepsOf(
  c: WiringContext,
  sweep: SweepDeps,
): Pick<Steps, 'postStartLine' | 'beatStartLine' | 'followSweepLog'> {
  const linesOf = (now: number): ReturnType<typeof slotLinesOf> =>
    slotLinesOf(c.cell.get(), factsOf(c, now));
  return {
    followSweepLog: (input) =>
      followSweepLog(sweep, {
        fields: c.memory.startBeat.fields,
        lines: linesOf(input.now),
        now: input.now,
      }),
    postStartLine: (input) =>
      map(postStartLine(sweep, input), (posted) => {
        c.memory.startBeat.fields = posted.fields;
        c.memory.startBeat.runsAtStart = new Map(
          c.cell.get().slots.map((slot) => [slot.slot, slot.runsDone]),
        );
        return posted.id;
      }),
    beatStartLine: (input) =>
      op('wiring-start-beat')(async (ctx) => {
        const lines = linesOf(input.now);
        c.memory.startBeat.lines = new Map(
          lines.map((line) => [line.slot, { state: line.state, since: line.since }]),
        );
        const beaten = await ctx.use(
          beatStartLine(sweep, {
            fields: c.memory.startBeat.fields,
            lines,
            now: input.now,
            gone: c.memory.startBeat.gone,
          }),
        );
        if (beaten.kind === 'failed' && beaten.gone) c.memory.startBeat.gone = true;
        return beaten;
      }),
  };
}
