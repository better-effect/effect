import { settleSync } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { JSONValue } from '@better-effect/zf-model';

export interface MainCareOptions {
  readonly lintRules?: LintRulesOption;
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
  return Object.keys(value).filter((key) =>
    key === 'lintRules' ? !validRules(value[key]) : key !== 'personMerges' || !patterns(value[key]),
  );
}
export function optionsOf(value: JSONValue | undefined): MainCareOptions {
  const list = isRecord(value) ? value['personMerges'] : undefined;
  const lint = isRecord(value) ? value['lintRules'] : undefined;
  return {
    ...(validRules(lint) ? { lintRules: lint } : {}),
    personMerges: patterns(list) ? list : DEFAULT_PERSON_MERGES,
  };
}

export interface LintRulesOption {
  readonly list: string;
  readonly sources: Readonly<Record<string, readonly string[]>>;
}
function safePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9._{}][a-zA-Z0-9._/{}-]*$/u.test(value) &&
    !value.includes('..')
  );
}
function validSource(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((p) => safePath(p) && p.includes('{rule}'))
  );
}
function validRules(value: unknown): value is LintRulesOption {
  if (!isRecord(value) || !safePath(value['list']) || !isRecord(value['sources'])) return false;
  return Object.entries(value['sources']).every(
    ([prefix, paths]) => prefix !== '' && validSource(paths),
  );
}
