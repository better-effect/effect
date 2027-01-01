import type { MissingPart } from './decisions.ts';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import type { NamedQuestion } from '@better-effect/zf-process-rules';
import { QUEUE_PARTS } from './queue-body.ts';
import type { QueuePart } from './queue-body.ts';
export interface KeptFacts {
  readonly part: QueuePart;
  readonly said: string;
  readonly more: readonly string[];
  readonly title: string;
  readonly sha: string | undefined;
  readonly again: 'never' | 'free' | 'right' | number;
  readonly waitsFor?: NamedQuestion;
}
export interface KeptWait {
  readonly u: string;
  readonly facts: KeptFacts;
}
export interface KeptDecision {
  readonly u: string;
  readonly missing: MissingPart;
}
export interface QuestionsStore {
  readonly decisions?: Readonly<Record<string, KeptDecision>>;
  readonly closing?: readonly number[];
  readonly closed?: readonly number[];
  readonly version: 1;
  readonly waits: Readonly<Record<string, KeptWait>>;
}
function againOf(value: unknown): KeptFacts['again'] | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return (['never', 'free', 'right'] as const).find((word) => word === value);
}
function namedOf(value: unknown): Pick<KeptFacts, 'waitsFor'> {
  if (!isRecord(value)) return {};
  const { id, issue } = value;
  return isString(id) && isString(issue) ? { waitsFor: { id, issue } } : {};
}
function factsOf(value: Record<string, unknown>): KeptFacts | undefined {
  const { title, said, more, sha, again, waitsFor } = value;
  const part = QUEUE_PARTS.find((p) => p === value['part']);
  const next = againOf(again);
  if (
    part === undefined ||
    next === undefined ||
    !isString(title) ||
    !isString(said) ||
    !isArray(more) ||
    !more.every(isString)
  )
    return undefined;
  return {
    title,
    said,
    more,
    part,
    again: next,
    sha: isString(sha) ? sha : undefined,
    ...namedOf(waitsFor),
  };
}
export function storeOf(value: unknown): QuestionsStore {
  const waits: Record<string, KeptWait> = {};
  if (isRecord(value) && value['version'] === 1 && isRecord(value['waits'])) {
    for (const [key, entry] of Object.entries(value['waits'])) {
      if (!isRecord(entry) || !isString(entry['u']) || !isRecord(entry['facts'])) continue;
      const facts = factsOf(entry['facts']);
      if (facts !== undefined) waits[key] = { u: entry['u'], facts };
    }
  }
  return { version: 1, waits };
}
