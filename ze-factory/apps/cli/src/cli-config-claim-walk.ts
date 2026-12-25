import { isNumber } from '@better-effect/kernel/guards';
import { DEFAULT_CLAIM_WALK } from '@better-effect/zf-model';
import type { ClaimWalkConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

export function claimWalkIn(
  root: unknown,
  problems: string[],
): { readonly claimWalk?: ClaimWalkConfig } {
  const section = sectionRecordIn(root, 'claimWalk', problems);
  if (section === undefined) return {};
  if (!Object.hasOwn(section, 'freshReads')) return { claimWalk: DEFAULT_CLAIM_WALK };
  const freshReads = section['freshReads'];
  if (!isNumber(freshReads) || !Number.isInteger(freshReads) || freshReads < 1) {
    problems.push('claimWalk.freshReads');
    return {};
  }
  return { claimWalk: { freshReads } };
}
