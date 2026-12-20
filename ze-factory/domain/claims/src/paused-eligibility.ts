import { eligibilityView } from './candidate-snapshot.ts';
import type { ItemSnapshot } from '@better-effect/zf-model/internal/documents.ts';
import { mayWork } from '@better-effect/zf-eligibility/internal/eligibility.ts';
import type { SlotWorker } from '@better-effect/zf-eligibility/internal/eligibility.ts';
import type {
  Independence,
  VendorPolicy,
  WorkState,
} from '@better-effect/zf-model/internal/model.ts';

export type PausedAnswer =
  | { readonly kind: 'go'; readonly independence: Independence | null }
  | { readonly kind: 'refused'; readonly why: string };

export function pausedAnswer(
  snapshot: ItemSnapshot,
  worker: SlotWorker,
  state: WorkState,
  policy: VendorPolicy,
): PausedAnswer {
  const found = mayWork(eligibilityView(snapshot), worker, state, policy);
  return found.kind === 'yes'
    ? { kind: 'go', independence: found.independence }
    : { kind: 'refused', why: found.why };
}
