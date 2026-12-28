import { isArray, isBoolean, isNumber } from '@better-effect/kernel/guards';
import { FAULTS_OFF } from '@better-effect/zf-model';
import type { FaultsConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'faults';
const WAITS_KEY = 'retryWaitsSeconds';
const KEEP_KEY = 'keepMainOutputs';
const MERGE_KEY = 'mergeMainInRun';
const REPEAT_KEY = 'requeueUntilRepeat';
const LIMIT_KEY = 'waitForLimit';
const AFTER_MAIN_KEY = 'testsAfterMain';

function waitsIn(source: Record<string, unknown>, problems: string[]): readonly number[] {
  if (!Object.hasOwn(source, WAITS_KEY)) return FAULTS_OFF.retryWaitsSeconds;
  const found = source[WAITS_KEY];
  const waits = isArray(found) ? found.filter(isNumber) : [];
  const valid =
    isArray(found) &&
    waits.length === found.length &&
    waits.every((wait) => Number.isInteger(wait) && wait >= 0);
  if (!valid) problems.push(`${KEY}.${WAITS_KEY}`);
  return valid ? waits : FAULTS_OFF.retryWaitsSeconds;
}

function flagIn(source: Record<string, unknown>, key: string, problems: string[]): boolean {
  if (!Object.hasOwn(source, key)) return false;
  const found = source[key];
  if (isBoolean(found)) return found;
  problems.push(`${KEY}.${key}`);
  return false;
}

function sectionOf(source: Record<string, unknown>, problems: string[]): FaultsConfig {
  const whole = (key: 'requeues' | 'requeueSeconds' | 'generateTries', min: number): number => {
    const off = FAULTS_OFF[key] ?? 0;
    const found = wholeIn(source, key, off, min);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? off;
  };
  return {
    retryWaitsSeconds: waitsIn(source, problems),
    requeues: whole('requeues', 0),
    requeueSeconds: whole('requeueSeconds', 1),
    generateTries: whole('generateTries', 0),
    keepMainOutputs: flagIn(source, KEEP_KEY, problems),
    mergeMainInRun: flagIn(source, MERGE_KEY, problems),
    ...(Object.hasOwn(source, REPEAT_KEY)
      ? { requeueUntilRepeat: flagIn(source, REPEAT_KEY, problems) }
      : {}),
    ...(Object.hasOwn(source, LIMIT_KEY)
      ? { waitForLimit: flagIn(source, LIMIT_KEY, problems) }
      : {}),
    ...(Object.hasOwn(source, AFTER_MAIN_KEY)
      ? { testsAfterMain: flagIn(source, AFTER_MAIN_KEY, problems) }
      : {}),
  };
}

export function faultsIn(root: unknown, problems: string[]): { readonly faults?: FaultsConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  return section === undefined ? {} : { faults: sectionOf(section, problems) };
}
