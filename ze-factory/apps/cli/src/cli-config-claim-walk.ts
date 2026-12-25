import { isNumber } from '@better-effect/kernel/guards';
import { DEFAULT_CLAIM_WALK } from '@better-effect/zf-model';
import type { ClaimWalkConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'claimWalk';

function wholeFrom(
  section: Record<string, unknown>,
  input: { readonly key: string; readonly least: number },
  problems: string[],
): number | undefined {
  const { key, least } = input;
  if (!Object.hasOwn(section, key)) return undefined;
  const value = section[key];
  if (isNumber(value) && Number.isInteger(value) && value >= least) return value;
  problems.push(`${KEY}.${key}`);
  return undefined;
}

export function claimWalkIn(
  root: unknown,
  problems: string[],
): { readonly claimWalk?: ClaimWalkConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const freshReads = wholeFrom(section, { key: 'freshReads', least: 1 }, problems);
  const queueWaitMinutes = wholeFrom(section, { key: 'queueWaitMinutes', least: 0 }, problems);
  return {
    claimWalk: {
      freshReads: freshReads ?? DEFAULT_CLAIM_WALK.freshReads,
      ...(queueWaitMinutes === undefined ? {} : { queueWaitMinutes }),
    },
  };
}
