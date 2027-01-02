import type { DirectorState, SlotRecord } from '@better-effect/zf-model';

export function slotOf(state: DirectorState, slot: string): SlotRecord | undefined {
  return state.slots.find((record) => record.slot === slot);
}
