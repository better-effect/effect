import { isRecord, isNonNegativeSafeInteger } from '@better-effect/kernel/guards';
import { recordOfJSON } from '@better-effect/tools-io';
import { EXIT } from '@better-effect/zf-model';
import type { HealState } from './supervisor-heal.ts';
import type { SupervisorPlace } from './supervisor.ts';

export interface Handover extends SupervisorPlace {
  readonly heal: HealState;
}

export interface Launch {
  readonly attempt: string;
  readonly from: Handover | undefined;
}

function reference(value: unknown): value is string | undefined {
  return (
    value === undefined ||
    (typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(value))
  );
}

function healOf(value: unknown): HealState | undefined {
  if (!isRecord(value)) return undefined;
  const { startHead, lastGood, failHead, fails, badTip, installed } = value;
  if (
    !isNonNegativeSafeInteger(fails) ||
    !reference(startHead) ||
    !reference(lastGood) ||
    !reference(failHead) ||
    !reference(badTip) ||
    !reference(installed)
  )
    return undefined;
  return { startHead, lastGood, failHead, fails, badTip, installed };
}

function handoverIn(value: unknown): Handover | undefined {
  if (!isRecord(value)) return undefined;
  const { restart, last } = value;
  const heal = healOf(value['heal']);
  if (!isNonNegativeSafeInteger(restart) || restart < 1 || !heal || !isRecord(last))
    return undefined;
  const { code, signal, livedMs } = last;
  if (
    (code !== EXIT.resume && code !== EXIT.selfUpdate) ||
    signal !== null ||
    !isNonNegativeSafeInteger(livedMs)
  )
    return undefined;
  return { restart, last: { code, signal, livedMs }, heal };
}

export function readLegacy(text: string): Handover | undefined {
  const value = recordOfJSON(text);
  return value && !('version' in value) && !('attempt' in value) ? handoverIn(value) : undefined;
}

export function launchText(attempt: string, from?: Handover): string {
  return JSON.stringify({ version: 1, attempt, from });
}

export function readLaunch(text: string): Launch | undefined {
  const value = recordOfJSON(text);
  if (value?.['version'] !== 1) return undefined;
  const attempt = value['attempt'];
  if (
    typeof attempt !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(attempt)
  )
    return undefined;
  const from = handoverIn(value['from']);
  if ('from' in value && from === undefined) return undefined;
  return { attempt, from };
}
