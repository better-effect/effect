import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isCodeHarness, slotParked } from '@better-effect/zf-model';
import type { SlotRecord, StateError } from '@better-effect/zf-model';
import { holdsOf, patchSlot } from '@better-effect/zf-state';
import { recordOf } from './session-kit.ts';
import type { SessionDeps } from './session-kit.ts';
import { recordFor, upserted } from './session-place.ts';
import type { Planned, View } from './session-place.ts';
import type { EndInput, SlotReport } from './session-types.ts';

export const PARKED_WHY = 'the slot rests until its hold ends';
export const BUSY_WHY = 'the last pass of its old harness ends first';

export function isCodePlan(change: Planned): boolean {
  return isCodeHarness(change.plan.harness);
}

function isSettled(record: SlotRecord): boolean {
  return record.terminal === null && record.session.state === 'cleared';
}

function codeRecord(change: Planned, previous: SlotRecord | undefined): SlotRecord {
  const made = recordFor(change.plan, null, previous);
  return { ...made, session: { ...made.session, state: 'cleared' } };
}

export function codeSlot(
  deps: SessionDeps,
  view: View,
  change: Planned,
): Op<SlotReport, StateError> {
  return op<{ errors: StateError }>('ensure-code-slot')(async (ctx) => {
    const { slot, harness, model } = change.plan;
    const previous = change.kind === 'new' ? undefined : change.record;
    if (change.kind === 'changed' && change.record.phase !== 'free') {
      return { slot, harness, model, start: 'reused', why: BUSY_WHY };
    }
    if (slotParked(holdsOf(deps.book.get()), slot)) {
      return { slot, harness, model, start: 'reused', why: PARKED_WHY };
    }
    if (change.kind === 'same' && isSettled(change.record)) {
      return { slot, harness, model, start: 'ready', why: undefined };
    }
    if (previous !== undefined && previous.terminal !== null) {
      view.warnings.push(
        `${slot}: left its terminal ${previous.terminal.name} open; a person ends it`,
      );
    }
    await ctx.use(deps.book.update((state) => upserted(state, codeRecord(change, previous))));
    return { slot, harness, model, start: 'ready', why: undefined };
  });
}

export function becomeCodeSlot(
  deps: SessionDeps,
  slot: string,
  next: NonNullable<EndInput['next']>,
): Op<void, StateError> {
  return op<{ errors: StateError }>('become-code-slot')(async (ctx) => {
    const terminal = recordOf(deps, slot)?.terminal ?? null;
    if (terminal !== null) {
      deps.log.event({ slot, event: 'terminal-left', detail: { terminal: terminal.name } });
    }
    await ctx.use(
      patchSlot(deps.book, slot, (record) => ({
        ...record,
        ...next,
        terminal: null,
        session: { ...record.session, state: 'cleared' },
      })),
    );
  });
}
