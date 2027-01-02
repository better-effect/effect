import { isBoolean } from '@better-effect/kernel/guards';
import { DEFAULT_JOBS } from '@better-effect/zf-model';
import type { JobsConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

export function jobsConfigIn(root: unknown, problems: string[]): { readonly jobs?: JobsConfig } {
  const section = sectionRecordIn(root, 'jobs', problems);
  if (section === undefined) return {};
  if (!Object.hasOwn(section, 'fromAnswer')) return { jobs: DEFAULT_JOBS };
  const { fromAnswer } = section;
  if (isBoolean(fromAnswer)) return { jobs: { fromAnswer } };
  problems.push('jobs.fromAnswer');
  return {};
}
