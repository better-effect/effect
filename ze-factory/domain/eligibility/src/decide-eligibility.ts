import type { Eligibility, EligibilitySnapshot, SlotWorker } from './eligibility-types.ts';
import { refused } from './eligibility-types.ts';

export function askerVendorOf(body: string): string | undefined {
  const named = new Set<string>();
  for (const found of body.matchAll(/^Asker-vendor:[ \t]*(\S.*?)[ \t]*\r?$/gmu))
    named.add((found[1] ?? '').toLowerCase());
  const [only] = named;
  return named.size === 1 && only !== undefined && only !== '' ? only : undefined;
}

export function decideEligibility(s: EligibilitySnapshot, worker: SlotWorker): Eligibility {
  const asker = askerVendorOf(s.body);
  const own = worker.vendor.toLowerCase();
  if (asker === undefined) return refused('unknown', 'asker vendor unknown');
  if (asker === own) return refused('vendor-rule', 'asker vendor');
  if (s.labels.some((label) => label.toLowerCase() === `picked-by:${own}`)) {
    return refused('vendor-rule', 'vendor represented');
  }
  return { kind: 'yes', independence: null };
}
