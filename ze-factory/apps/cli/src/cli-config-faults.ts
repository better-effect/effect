import { isArray, isBoolean, isNumber } from '@better-effect/kernel/guards';
import { FAULTS_OFF } from '@better-effect/zf-model';
import type { FaultsConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'faults';
const WAITS_KEY = 'retryWaitsSeconds';
const KEEP_KEY = 'keepMainOutputs';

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

function keepIn(source: Record<string, unknown>, problems: string[]): boolean {
  if (!Object.hasOwn(source, KEEP_KEY)) return false;
  const found = source[KEEP_KEY];
  if (isBoolean(found)) return found;
  problems.push(`${KEY}.${KEEP_KEY}`);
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
    keepMainOutputs: keepIn(source, problems),
  };
}

export function faultsIn(root: unknown, problems: string[]): { readonly faults?: FaultsConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  return section === undefined ? {} : { faults: sectionOf(section, problems) };
}
