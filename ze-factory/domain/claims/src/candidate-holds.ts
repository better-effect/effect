import { runnerHeld, slotParked, vendorHeld } from '@better-effect/zf-model';
import type { DirectorState, HoldRecord, SlotRecord } from '@better-effect/zf-model';

function holdsOf(state: DirectorState): readonly HoldRecord[] {
  return state.holds ?? [];
}

export function slotHeld(state: DirectorState, slot: SlotRecord): boolean {
  const holds = holdsOf(state);
  return (
    runnerHeld(holds) ||
    slotParked(holds, slot.slot) ||
    vendorHeld(holds, slot.vendor) ||
    vendorHeld(holds, slot.harness)
  );
}

function probing(holds: readonly HoldRecord[], scope: string): boolean {
  return holds.some((record) => record.scope === scope && record.probing);
}

export function probeAllowance(state: DirectorState): (slot: SlotRecord) => boolean {
  const holds = holdsOf(state);
  const runnerProbe = probing(holds, 'runner');
  const busy = (match: (record: SlotRecord) => boolean): boolean =>
    state.slots.some((record) => record.role === 'worker' && record.run !== null && match(record));
  let passed = 0;
  const vendors = new Set<string>();
  return (slot) => {
    if (runnerProbe && (passed > 0 || busy(() => true))) return false;
    const vendorProbe = probing(holds, `vendor:${slot.vendor}`);
    if (vendorProbe && (vendors.has(slot.vendor) || busy((each) => each.vendor === slot.vendor))) {
      return false;
    }
    passed += 1;
    vendors.add(slot.vendor);
    return true;
  };
}
