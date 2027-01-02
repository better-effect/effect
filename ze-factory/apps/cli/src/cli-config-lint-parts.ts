import { DEFAULT_LINT_PARTS } from '@better-effect/zf-model';
import type { LintPartsConfig } from '@better-effect/zf-model';
import { flag, list, pattern, section, sectionRecordIn } from './cli-config-section.ts';

const KEY = 'lintParts';

export const LINT_PARTS = Object.freeze(
  section({
    beside: flag(DEFAULT_LINT_PARTS.beside),
    alone: list(DEFAULT_LINT_PARTS.alone, pattern),
  }),
);

export function lintPartsIn(
  root: unknown,
  problems: string[],
): { readonly lintParts?: LintPartsConfig } {
  const found = sectionRecordIn(root, KEY, problems);
  if (found === undefined) return {};
  const count = problems.length;
  const beside = found['beside'];
  const alone = found['alone'];
  const lintParts = LINT_PARTS.read(
    {
      beside: beside === undefined ? DEFAULT_LINT_PARTS.beside : beside,
      alone: alone === undefined ? DEFAULT_LINT_PARTS.alone : alone,
    },
    KEY,
    problems,
  );
  return count === problems.length ? { lintParts } : {};
}
