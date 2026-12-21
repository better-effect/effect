import { readFileSync } from 'node:fs';
import { isRecord } from '../../src/kit/ast.ts';

export const RULE_ID = '@better-effect/no-duplicate-error-name';
export const REPO_ROOT = new URL('../../../../', import.meta.url);
export const REPO_MODULES: readonly string[] = [
  '@better-effect/kernel',
  'packages/kernel/src/named-error',
];

export function levelIn(entry: Readonly<Record<string, unknown>>): unknown {
  const rules = entry['rules'];
  return isRecord(rules) ? rules[RULE_ID] : undefined;
}

export function jsonFile(path: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(new URL(path, REPO_ROOT), 'utf8'));
  return isRecord(parsed) ? parsed : {};
}
