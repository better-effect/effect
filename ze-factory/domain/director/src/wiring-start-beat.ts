import { readySlotsOf } from '@better-effect/zf-claims';
import { slotStatesOf } from '@better-effect/zf-sessions';
import { poolPlanOf } from './pool-plan.ts';
import { map } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import { beatStartLine, followSweepLog, postStartLine } from '@better-effect/zf-team-log';
import type { SweepDeps } from '@better-effect/zf-team-log';
import { holdsOf } from '@better-effect/zf-state';
import type { StartLineFields } from '@better-effect/zf-process-rules';
import { startNotesOf } from './hold-report.ts';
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

function stageNote(c: WiringContext, fields: StartLineFields): readonly string[] {
  const allowed = slotStatesOf(poolPlanOf(c.plan).answer);
  const global = c.plan.flags.states;
  const entries = fields.slots.flatMap(({ slot }) => {
    const own = allowed.get(slot);
    const states =
      own === undefined ? global : own.filter((s) => global === undefined || global.includes(s));
    return states === undefined ? [] : [`${slot}:${states.join('|')}`];
  });
  return entries.length === 0 ? [] : [`allowed=${entries.join(',')}`];
}
function fieldsOf(c: WiringContext, now: number): StartLineFields | undefined {
  const { fields } = c.memory.startBeat;
  if (fields === undefined) return undefined;
  const { memory } = c;
  const notes = startNotesOf({
    holds: holdsOf(c.cell.get()),
    dirty: memory.dirtySaid,
    newerSelf: memory.newerSaidAt !== undefined,
    healFailed: memory.healFailedFor,
  });
  const available = readySlotsOf(c.cell.get(), poolPlanOf(c.plan).seats, now, c.plan.flags.once);
  const capacity = `available=${available.size === 0 ? '-' : [...available].join(',')}`;
  return { ...fields, notes: [...notes, ...stageNote(c, fields), capacity] };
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
        fields: fieldsOf(c, input.now),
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
            fields: fieldsOf(c, input.now),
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
