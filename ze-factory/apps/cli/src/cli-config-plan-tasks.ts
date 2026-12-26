import { isBoolean, propertyOf } from '@better-effect/kernel/guards';
import { DEFAULT_PLAN_TASKS } from '@better-effect/zf-model';
import type { PlanTasksConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'planTasks';

export function planTasksIn(
  root: unknown,
  problems: string[],
): { readonly planTasks?: PlanTasksConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const enabled = Object.hasOwn(section, 'enabled')
    ? propertyOf(section, 'enabled', isBoolean)
    : DEFAULT_PLAN_TASKS.enabled;
  const repairs = wholeIn(section, 'repairs', DEFAULT_PLAN_TASKS.repairs);
  if (enabled === undefined) problems.push(`${KEY}.enabled`);
  if (repairs === undefined) problems.push(`${KEY}.repairs`);
  return {
    planTasks: {
      enabled: enabled ?? DEFAULT_PLAN_TASKS.enabled,
      repairs: repairs ?? DEFAULT_PLAN_TASKS.repairs,
    },
  };
}
