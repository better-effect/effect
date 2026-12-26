import { DEFAULT_CODE_REVIEW } from '@better-effect/zf-model';
import type { CodeReviewConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'codeReview';

export function codeReviewIn(
  root: unknown,
  problems: string[],
): { readonly codeReview?: CodeReviewConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  if (!Object.hasOwn(section, 'redChecks')) return { codeReview: DEFAULT_CODE_REVIEW };
  const { redChecks } = section;
  if (redChecks === 'runner' || redChecks === 'session') return { codeReview: { redChecks } };
  problems.push(`${KEY}.redChecks`);
  return {};
}
