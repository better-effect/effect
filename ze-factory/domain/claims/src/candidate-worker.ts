import type { Worker } from '@better-effect/tools-pick';
import type { SlotWorker } from '@better-effect/zf-eligibility';
import type { SlotRecord, VendorPolicy } from '@better-effect/zf-model';
import { statesOf } from './pick-states.ts';

export function workerOf(
  slot: SlotRecord,
  policy?: VendorPolicy,
  noDecision?: readonly string[],
  allowed?: readonly string[],
): Worker {
  const own = statesOf(slot.model, noDecision);
  const vendor = policy?.vendorOf(slot.model) ?? slot.vendor;
  return {
    id: slot.agentId,
    model: slot.model,
    vendor,
    states: allowed === undefined ? own : own.filter((state) => allowed.includes(state)),
    sameVendorAllowed: policy?.unknownAuthorsAllowed === true,
    sameVendorReviewer: policy?.sameVendorReviewers.includes(vendor) === true,
    vendorRules: policy?.vendors ?? [],
  };
}

export function slotWorkerOf(slot: SlotRecord): SlotWorker {
  return { agentId: slot.agentId, model: slot.model, vendor: slot.vendor };
}
