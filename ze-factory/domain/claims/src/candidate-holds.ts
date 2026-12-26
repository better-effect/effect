import {
  runnerHeld,
  sessionErrored,
  slotParked,
  vendorHeld,
  vendorScopeOf,
} from '@better-effect/zf-model';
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

const RUNNER_PROBE_SHARE = 3;

function runnerAllowance(state: DirectorState, holds: readonly HoldRecord[]): number {
  const wide = holds.find((record) => record.scope === 'runner' && record.probing);
  if (wide?.cause !== 'failed-runs') return 1;
  const workers = state.slots.filter((record) => record.role === 'worker').length;
  return Math.max(1, Math.floor(workers / RUNNER_PROBE_SHARE));
}

export function probeAllowance(state: DirectorState): (slot: SlotRecord) => boolean {
  const holds = holdsOf(state);
  const runnerProbe = probing(holds, 'runner');
  const allowance = runnerAllowance(state, holds);
  const busy = (match: (record: SlotRecord) => boolean): number =>
    state.slots.filter((record) => record.role === 'worker' && record.run !== null && match(record))
      .length;
  let passed = 0;
  const vendors = new Set<string>();
  return (slot) => {
    if (runnerProbe && passed + busy(() => true) >= allowance) return false;
    const vendorProbe = probing(holds, vendorScopeOf(slot.vendor));
    if (
      vendorProbe &&
      (vendors.has(slot.vendor) ||
        busy((each) => each.vendor === slot.vendor && !sessionErrored(each.run)) > 0)
    ) {
      return false;
    }
    passed += 1;
    vendors.add(slot.vendor);
    return true;
  };
}
