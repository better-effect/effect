import { isBoolean, isNumber } from '@better-effect/kernel/guards';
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

function flagFrom(section: Record<string, unknown>, key: string, problems: string[]): boolean {
  if (!Object.hasOwn(section, key)) return false;
  const value = section[key];
  if (!isBoolean(value)) problems.push(`${KEY}.${key}`);
  return value === true;
}

export function claimWalkIn(
  root: unknown,
  problems: string[],
): { readonly claimWalk?: ClaimWalkConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const freshReads = wholeFrom(section, { key: 'freshReads', least: 0 }, problems);
  const queueWaitMinutes = wholeFrom(section, { key: 'queueWaitMinutes', least: 0 }, problems);
  const warmWidth = wholeFrom(section, { key: 'warmWidth', least: 1 }, problems);
  return {
    claimWalk: {
      freshReads: freshReads ?? DEFAULT_CLAIM_WALK.freshReads,
      ...(queueWaitMinutes === undefined ? {} : { queueWaitMinutes }),
      ...(flagFrom(section, 'findPull', problems) ? { findPull: true } : {}),
      ...(flagFrom(section, 'stopOnLimit', problems) ? { stopOnLimit: true } : {}),
      ...(flagFrom(section, 'listSlots', problems) ? { listSlots: true } : {}),
      ...(warmWidth === undefined ? {} : { warmWidth }),
    },
  };
}
