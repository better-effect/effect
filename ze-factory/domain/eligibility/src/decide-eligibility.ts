import { decideRefusal, pickFieldsOf } from '@better-effect/tools-pick';
import type { DecideRefusal, PickFields } from '@better-effect/tools-pick';
import type { SkipCode, VendorPolicy } from '@better-effect/zf-model';
import type { Eligibility, EligibilitySnapshot, SlotWorker } from './eligibility-types.ts';
import { refused } from './eligibility-types.ts';

export function askerVendorOf(body: string): string | undefined {
  const named = new Set<string>();
  for (const found of body.matchAll(/^Asker-vendor:[ \t]*(\S.*?)[ \t]*\r?$/gmu))
    named.add((found[1] ?? '').toLowerCase());
  const [only] = named;
  return named.size === 1 && only !== undefined && only !== '' ? only : undefined;
}

const CODES: Readonly<Record<DecideRefusal, SkipCode>> = Object.freeze({
  'not a top model': 'vendor-rule',
  'asker unknown': 'unknown',
  'asker vendor, asker worker unknown': 'vendor-rule',
  'worker asked the question': 'not-pickable',
  'worker picked already': 'not-pickable',
  'two picks stand': 'not-pickable',
});

function picksOf(s: EligibilitySnapshot): readonly PickFields[] {
  return s.issueComments
    .toSorted((a, b) => {
      const gap = Date.parse(a.createdAt) - Date.parse(b.createdAt);
      return gap === 0 ? a.id - b.id : gap;
    })
    .flatMap((comment) => pickFieldsOf(comment.body) ?? []);
}

function topEligibility(
  s: EligibilitySnapshot,
  worker: SlotWorker,
  policy: VendorPolicy,
  topModels: readonly string[],
): Eligibility {
  const refusal = decideRefusal(
    { body: s.body, picks: picksOf(s), rules: policy.vendors ?? [], topModels },
    { id: worker.agentId, model: worker.model, vendor: worker.vendor },
  );
  return refusal === undefined
    ? { kind: 'yes', independence: null }
    : refused(CODES[refusal], refusal);
}

export function decideEligibility(
  s: EligibilitySnapshot,
  worker: SlotWorker,
  policy: VendorPolicy,
): Eligibility {
  if (policy.topModels !== undefined) return topEligibility(s, worker, policy, policy.topModels);
  const asker = askerVendorOf(s.body);
  const own = worker.vendor.toLowerCase();
  if (asker === undefined) return refused('unknown', 'asker vendor unknown');
  if (asker === own) return refused('vendor-rule', 'asker vendor');
  if (s.labels.some((label) => label.toLowerCase() === `picked-by:${own}`)) {
    return refused('vendor-rule', 'vendor represented');
  }
  return { kind: 'yes', independence: null };
}
