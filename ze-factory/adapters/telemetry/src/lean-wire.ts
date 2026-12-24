import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isArray, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import { OtelReportError } from './errors.ts';
import type { PromptLine, ScanFile, ScanJob } from './lean-model.ts';
import { isHarnessID } from '@better-effect/zf-model';
import type { HarnessID } from '@better-effect/zf-model';
import type { UsageEvent } from './model.ts';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';

export interface Numbered<A> {
  readonly index: number;
  readonly value: A;
}

function harnessOf(value: unknown): HarnessID | undefined {
  return isHarnessID(value) ? value : undefined;
}

function promptOf(value: unknown): PromptLine | undefined {
  if (!isRecord(value)) return undefined;
  const harness = harnessOf(value['harness']);
  const { sessionID, time, text } = value;
  if (harness === undefined || !isString(sessionID) || !isNumber(time) || !isString(text)) {
    return undefined;
  }
  return { harness, sessionID, time, text };
}

function writtenOf(value: unknown): { readonly tokensCacheWrite?: number } {
  return isNumber(value) ? { tokensCacheWrite: value } : {};
}

function requestsOf(value: unknown): { readonly requests?: number } {
  return isNumber(value) ? { requests: value } : {};
}

function usageOf(value: unknown): UsageEvent | undefined {
  if (!isRecord(value)) return undefined;
  const harness = harnessOf(value['harness']);
  const { sessionID, time, model, tokensIn, tokensCacheWrite, tokensCached, tokensOut } = value;
  const { requests, cost } = value;
  if (harness === undefined || !isString(sessionID) || !isString(model)) return undefined;
  if (!isNumber(time) || !isNumber(tokensIn) || !isNumber(tokensCached)) return undefined;
  if (!isNumber(tokensOut) || !isNumber(cost)) return undefined;
  const written = writtenOf(tokensCacheWrite);
  const sums = requestsOf(requests);
  return {
    harness,
    sessionID,
    time,
    model,
    tokensIn,
    ...written,
    tokensCached,
    tokensOut,
    ...sums,
    cost,
  };
}

function listOf<A>(
  value: unknown,
  parse: (entry: unknown) => A | undefined,
): readonly A[] | undefined {
  if (!isArray(value)) return undefined;
  const parsed = value.map((entry) => parse(entry));
  const found = parsed.filter((entry) => entry !== undefined);
  return found.length === parsed.length ? found : undefined;
}

export function jobMessage(index: number, job: ScanJob): Readonly<Record<string, unknown>> {
  return { index, kind: job.kind, file: job.file, since: job.since };
}

export function jobOfMessage(message: unknown): Numbered<ScanJob> | undefined {
  if (!isRecord(message)) return undefined;
  const { index, kind, file, since } = message;
  if (!isNumber(index) || !isString(file) || !isNumber(since)) return undefined;
  if (kind !== 'logs' && kind !== 'traces') return undefined;
  return { index, value: { kind, file, since } };
}

export function answerMessage(
  index: number,
  result: SyncResult<ScanFile, OtelReportError>,
): Readonly<Record<string, unknown>> {
  if (result.kind === 'ok')
    return { index, prompts: result.value.prompts, usage: result.value.usage };
  const message = result.kind === 'failure' ? result.error.message : 'the scan failed';
  return { index, failure: message };
}

export function answerOfMessage(
  message: unknown,
): Numbered<SyncResult<ScanFile, OtelReportError>> | undefined {
  if (!isRecord(message) || !isNumber(message['index'])) return undefined;
  if (isString(message['failure'])) {
    return {
      index: message['index'],
      value: err(new OtelReportError({ message: message['failure'] })),
    };
  }
  const prompts = listOf(message['prompts'], promptOf);
  const usage = listOf(message['usage'], usageOf);
  if (prompts === undefined || usage === undefined) return undefined;
  return { index: message['index'], value: ok({ prompts, usage }) };
}

export interface ScanWorkerData {
  readonly harnesses: readonly string[];
}

export function workerDataOf(entries: readonly HarnessTelemetry[]): ScanWorkerData {
  return { harnesses: entries.map((entry) => entry.harness) };
}

export function entriesOfWorkerData(
  all: readonly HarnessTelemetry[],
  data: unknown,
): readonly HarnessTelemetry[] | undefined {
  if (!isRecord(data) || !isArray(data['harnesses'])) return undefined;
  const ids = data['harnesses'].filter(isString);
  if (ids.length !== data['harnesses'].length) return undefined;
  return all.filter((entry) => ids.includes(entry.harness));
}
