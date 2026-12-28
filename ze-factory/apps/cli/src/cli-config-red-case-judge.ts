import { isArray, isString } from '@better-effect/kernel/guards';
import { settleSync } from '@better-effect/kernel';
import type { RedCaseJudgeConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'redCaseJudge';

function isPattern(value: unknown): value is string {
  return isString(value) && value !== '' && settleSync(() => new RegExp(value, 'u')).kind === 'ok';
}

export function redCaseJudgeIn(
  root: unknown,
  problems: string[],
): { readonly redCaseJudge?: RedCaseJudgeConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const { sharedIds = [] } = section;
  const patterns = isArray(sharedIds) ? sharedIds.filter(isPattern) : [];
  if (isArray(sharedIds) && patterns.length === sharedIds.length) {
    return { redCaseJudge: { sharedIds: patterns } };
  }
  problems.push(`${KEY}.sharedIds`);
  return {};
}
