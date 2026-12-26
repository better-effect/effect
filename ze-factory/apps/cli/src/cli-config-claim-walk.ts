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

function flagsFrom(
  section: Record<string, unknown>,
  problems: string[],
): Pick<ClaimWalkConfig, 'findPull' | 'stopOnLimit' | 'listSlots'> {
  const isOn = (key: string): boolean => flagFrom(section, key, problems);
  return {
    ...(isOn('findPull') ? { findPull: true } : {}),
    ...(isOn('stopOnLimit') ? { stopOnLimit: true } : {}),
    ...(isOn('listSlots') ? { listSlots: true } : {}),
  };
}

function writesFrom(
  section: Record<string, unknown>,
  problems: string[],
): Pick<ClaimWalkConfig, 'writeWidth' | 'parallelClaims' | 'laneWaitSeconds' | 'shareNewWork'> {
  const writeWidth = wholeFrom(section, { key: 'writeWidth', least: 0 }, problems);
  const parallelClaims = wholeFrom(section, { key: 'parallelClaims', least: 0 }, problems);
  const laneWaitSeconds = wholeFrom(section, { key: 'laneWaitSeconds', least: 0 }, problems);
  return {
    ...(writeWidth === undefined ? {} : { writeWidth }),
    ...(parallelClaims === undefined ? {} : { parallelClaims }),
    ...(laneWaitSeconds === undefined ? {} : { laneWaitSeconds }),
    ...(flagFrom(section, 'shareNewWork', problems) ? { shareNewWork: true } : {}),
  };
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
      ...flagsFrom(section, problems),
      ...(warmWidth === undefined ? {} : { warmWidth }),
      ...writesFrom(section, problems),
    },
  };
}
