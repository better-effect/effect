import { eligibilityView } from './candidate-snapshot.ts';
import type {
  ItemSnapshot,
  Independence,
  Skip,
  VendorPolicy,
  WorkState,
} from '@better-effect/zf-model';
import { mayWork } from '@better-effect/zf-eligibility';
import type { SlotWorker } from '@better-effect/zf-eligibility';

export type PausedAnswer =
  | { readonly kind: 'go'; readonly independence: Independence | null }
  | ({ readonly kind: 'refused' } & Skip);

export function pausedAnswer(
  snapshot: ItemSnapshot,
  worker: SlotWorker,
  state: WorkState,
  policy: VendorPolicy,
): PausedAnswer {
  const found = mayWork(eligibilityView(snapshot), worker, state, policy);
  return found.kind === 'yes'
    ? { kind: 'go', independence: found.independence }
    : { kind: 'refused', code: found.kind === 'no' ? found.code : 'unknown', why: found.why };
}
