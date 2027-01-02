import { isArray, isBoolean, isString } from '@better-effect/kernel/guards';
import { settleSync } from '@better-effect/kernel';
import { DEFAULT_LINT_PARTS } from '@better-effect/zf-model';
import type { LintPartsConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'lintParts';

function isPattern(value: unknown): value is string {
  return isString(value) && value !== '' && settleSync(() => new RegExp(value, 'u')).kind === 'ok';
}

export function lintPartsIn(
  root: unknown,
  problems: string[],
): { readonly lintParts?: LintPartsConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const { beside = DEFAULT_LINT_PARTS.beside, alone = DEFAULT_LINT_PARTS.alone } = section;
  const patterns = isArray(alone) ? alone.filter(isPattern) : [];
  const besideRight = isBoolean(beside);
  const aloneRight = isArray(alone) && patterns.length === alone.length;
  if (!besideRight) problems.push(`${KEY}.beside`);
  if (!aloneRight) problems.push(`${KEY}.alone`);
  return besideRight && aloneRight ? { lintParts: { beside, alone: patterns } } : {};
}
