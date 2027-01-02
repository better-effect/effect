import { isBoolean, isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_DETACHED_JOBS } from '@better-effect/zf-model';
import type { DetachedJobsConfig } from '@better-effect/zf-model';

export function detachedJobsIn(
  root: Record<string, unknown>,
  problems: string[],
): { readonly detachedJobs?: DetachedJobsConfig } {
  if (!Object.hasOwn(root, 'detachedJobs')) return {};
  const section = root['detachedJobs'];
  if (!isRecord(section)) {
    problems.push('detachedJobs');
    return {};
  }
  if (!Object.hasOwn(section, 'enabled')) return { detachedJobs: DEFAULT_DETACHED_JOBS };
  const enabled = section['enabled'];
  if (!isBoolean(enabled)) {
    problems.push('detachedJobs.enabled');
    return {};
  }
  return { detachedJobs: { enabled } };
}
