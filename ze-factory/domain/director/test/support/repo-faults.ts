import { readFileSync } from 'node:fs';
import path from 'node:path';
import { panic } from '@better-effect/kernel';
import { isArray, isNumber, isRecord } from '@better-effect/kernel/guards';
import type { FaultsConfig } from '@better-effect/zf-model';

const FILE = path.resolve(import.meta.dirname, '../../../../config/ze-factory.json');

export function repoConfig(): Record<string, unknown> {
  const config: unknown = JSON.parse(readFileSync(FILE, 'utf8'));
  return isRecord(config) ? config : panic(new Error(`${FILE} holds no record`));
}

export function repoFaults(): FaultsConfig {
  const faults = repoConfig()['faults'];
  if (!isRecord(faults)) return panic(new Error(`${FILE} has no faults`));
  const { retryWaitsSeconds, requeues, requeueSeconds, generateTries } = faults;
  return isArray(retryWaitsSeconds) &&
    isNumber(requeues) &&
    isNumber(requeueSeconds) &&
    isNumber(generateTries)
    ? {
        retryWaitsSeconds: retryWaitsSeconds.map(() => 0),
        requeues,
        requeueSeconds,
        generateTries,
      }
    : panic(new Error(`${FILE} has a fault key of a wrong type`));
}
