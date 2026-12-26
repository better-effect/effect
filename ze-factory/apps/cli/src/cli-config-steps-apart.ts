import { isBoolean } from '@better-effect/kernel/guards';
import type { HeavyQueueConfig } from '@better-effect/zf-model';

const APART_KEY = 'prepareStepsApart';

export function stepsApartIn(
  section: Record<string, unknown>,
  problems: string[],
): Pick<HeavyQueueConfig, 'prepareStepsApart'> {
  if (!Object.hasOwn(section, APART_KEY)) return {};
  const prepareStepsApart = section[APART_KEY];
  if (isBoolean(prepareStepsApart)) return { prepareStepsApart };
  problems.push(`heavyQueue.${APART_KEY}`);
  return {};
}
