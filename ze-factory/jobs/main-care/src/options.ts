import { settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { JSONValue } from '@better-effect/zf-model';

export interface MainCareOptions {
  readonly personMerges: readonly string[];
}

export const DEFAULT_PERSON_MERGES: readonly string[] = Object.freeze([]);

function validPattern(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return settleSync(() => new RegExp(value, 'u')).kind === 'ok';
}
function patterns(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(validPattern);
}
export function optionProblems(value: JSONValue): readonly string[] {
  if (!isRecord(value)) return ['personMerges'];
  return Object.keys(value).filter((key) => key !== 'personMerges' || !patterns(value[key]));
}
export function optionsOf(value: JSONValue | undefined): MainCareOptions {
  const list = isRecord(value) ? value['personMerges'] : undefined;
  return { personMerges: patterns(list) ? list : DEFAULT_PERSON_MERGES };
}
