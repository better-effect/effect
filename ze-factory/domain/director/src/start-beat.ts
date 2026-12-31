import { op, settle } from '@better-effect/kernel';
import type { SlotPass } from '@better-effect/zf-claims';
import { BEAT_EVERY_MS, messageOf } from '@better-effect/zf-model';
import type { DirectorState, SlotRecord } from '@better-effect/zf-model';
import { isoStamp } from '@better-effect/zf-team-log';
import type { SlotLine, SlotState } from '@better-effect/zf-process-rules';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export interface PreviousLine {
  readonly state: SlotState;
  readonly since: string;
}

export interface SlotFacts {
  readonly now: number;
  readonly startedAt: string;
  readonly retiring: readonly string[];
  readonly starting: ReadonlySet<string>;
  readonly lastTry: ReadonlyMap<string, number>;
  readonly waitingSince: (slot: string) => number | undefined;
  readonly passes: ReadonlyMap<string, SlotPass>;
  readonly runsAtStart: ReadonlyMap<string, number>;
  readonly previous: ReadonlyMap<string, PreviousLine>;
}

const NOT_STARTED: readonly string[] = Object.freeze(['not-started', 'needs-person', 'lost']);

function startingNow(record: SlotRecord, facts: SlotFacts): boolean {
  return record.session.state === 'not-started' && facts.starting.has(record.slot);
}

function stateOf(record: SlotRecord, facts: SlotFacts): SlotState {
  if (record.role !== 'worker') return 'job';
  if (facts.waitingSince(record.slot) !== undefined) return 'waits-heavy';
  if (record.run !== null) return 'works';
  if (facts.retiring.includes(record.slot)) return 'retired';
  if (startingNow(record, facts)) return 'starts';
  return NOT_STARTED.includes(record.session.state) ? 'not-started' : 'idle';
}

function timeOf(text: string | null | undefined): number | undefined {
  const parsed = text === null || text === undefined ? Number.NaN : Date.parse(text);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function idleSince(record: SlotRecord, facts: SlotFacts): string {
  const pass = facts.passes.get(record.slot);
  if (pass?.idleSince !== undefined) return isoStamp(pass.idleSince);
  const earlier = facts.previous.get(record.slot);
  return earlier?.state === 'idle' ? earlier.since : isoStamp(facts.now);
}

function sinceOf(state: SlotState, record: SlotRecord, facts: SlotFacts): string {
  const started = timeOf(facts.startedAt) ?? facts.now;
  const found = {
    job: timeOf(record.run?.phaseAt) ?? started,
    'waits-heavy': facts.waitingSince(record.slot),
    works: timeOf(record.run?.phaseAt),
    retired: started,
    starts: facts.lastTry.get(record.slot),
    'not-started': timeOf(record.session.lastTryAt) ?? started,
    idle: undefined,
  }[state];
  return state === 'idle' ? idleSince(record, facts) : isoStamp(found ?? facts.now);
}

function itemOf(state: SlotState, record: SlotRecord): number | undefined {
  return state === 'works' || state === 'waits-heavy' ? record.run?.issue : undefined;
}

function idleSkips(record: SlotRecord, facts: SlotFacts): SlotLine['skips'] {
  const pass = facts.passes.get(record.slot);
  return pass === undefined || pass.ended === 'claimed' ? new Map() : pass.skips;
}

export function slotLineOf(record: SlotRecord, facts: SlotFacts): SlotLine {
  const state = stateOf(record, facts);
  return {
    slot: record.slot,
    state,
    since: sinceOf(state, record, facts),
    item: itemOf(state, record),
    runs: Math.max(0, record.runsDone - (facts.runsAtStart.get(record.slot) ?? 0)),
    skips: state === 'idle' ? idleSkips(record, facts) : new Map(),
  };
}

export function slotLinesOf(state: DirectorState, facts: SlotFacts): readonly SlotLine[] {
  return state.slots.map((record) => slotLineOf(record, facts));
}

export function launchStartBeat(context: LoopContext, memory: LoopMemory): void {
  if (memory.startBeat.task !== undefined || memory.signal.kind === 'now') return;
  memory.startBeat.task = memory.spawn(
    op('loop-start-beat')(async (task) => {
      for (;;) {
        await context.deps.clock.sleep(BEAT_EVERY_MS, { signal: task.signal });
        const now = context.deps.clock.now();
        await task.use(settle(context.steps.followSweepLog({ now })));
        const beaten = await task.use(settle(context.steps.beatStartLine({ now })));
        if (beaten.kind === 'failure' || beaten.kind === 'defect') {
          context.deps.log.warn(`contribute: the start beat failed: ${messageOf(beaten)}`);
        }
      }
    }),
  );
}
