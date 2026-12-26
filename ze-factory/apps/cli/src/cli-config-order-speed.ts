import { isBoolean, propertyOf } from '@better-effect/kernel/guards';
import { DEFAULT_ORDER_SPEED } from '@better-effect/zf-model';
import type { OrderSpeedConfig } from '@better-effect/zf-model';
import { prepareStepsOf, requestStepsOf } from './cli-config-prepare-steps.ts';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';
import { harnessListOf } from './cli-config-warm.ts';

const KEY = 'orderSpeed';

function flagIn(
  source: Record<string, unknown>,
  key: 'upfrontScratch',
  problems: string[],
): boolean {
  if (!Object.hasOwn(source, key)) return DEFAULT_ORDER_SPEED[key];
  const found = propertyOf(source, key, isBoolean);
  if (found === undefined) problems.push(`${KEY}.${key}`);
  return found ?? DEFAULT_ORDER_SPEED[key];
}

function millisecondsIn(source: Record<string, unknown>, problems: string[]): number {
  const key = 'nextQuestionCacheMs';
  const found = wholeIn(source, key, DEFAULT_ORDER_SPEED[key], 0);
  if (found === undefined) problems.push(`${KEY}.${key}`);
  return found ?? DEFAULT_ORDER_SPEED[key];
}

function questionWaitIn(
  source: Record<string, unknown>,
  problems: string[],
): Pick<OrderSpeedConfig, 'nextQuestionWaitMs'> {
  const key = 'nextQuestionWaitMs';
  if (!Object.hasOwn(source, key)) return {};
  const nextQuestionWaitMs = wholeIn(source, key, 0, 0);
  if (nextQuestionWaitMs !== undefined) return { nextQuestionWaitMs };
  problems.push(`${KEY}.${key}`);
  return {};
}

function lazyRoomIn(
  source: Record<string, unknown>,
  problems: string[],
): Pick<OrderSpeedConfig, 'lazyRoomHarnesses'> {
  const key = 'lazyRoomHarnesses';
  if (!Object.hasOwn(source, key)) return {};
  const lazyRoomHarnesses = harnessListOf(source[key]);
  if (lazyRoomHarnesses !== undefined) return { lazyRoomHarnesses };
  problems.push(`${KEY}.${key}`);
  return {};
}

function prepareStepsIn(
  source: Record<string, unknown>,
  problems: string[],
): Pick<OrderSpeedConfig, 'prepareSteps'> {
  const key = 'prepareSteps';
  if (!Object.hasOwn(source, key)) return {};
  const prepareSteps = prepareStepsOf(source[key]);
  if (prepareSteps !== undefined) return { prepareSteps };
  problems.push(`${KEY}.${key}`);
  return {};
}

type Switches = Pick<OrderSpeedConfig, 'keepUntouchedBuild' | 'parallelRuns'>;

function switchIn(
  source: Record<string, unknown>,
  key: keyof Switches,
  problems: string[],
): Switches {
  if (!Object.hasOwn(source, key)) return {};
  const found = propertyOf(source, key, isBoolean);
  if (found !== undefined) return { [key]: found };
  problems.push(`${KEY}.${key}`);
  return {};
}

function requestStepsIn(
  source: Record<string, unknown>,
  problems: string[],
): Pick<OrderSpeedConfig, 'requestSteps'> {
  const key = 'requestSteps';
  if (!Object.hasOwn(source, key)) return {};
  const requestSteps = requestStepsOf(source[key]);
  if (requestSteps !== undefined) return { requestSteps };
  problems.push(`${KEY}.${key}`);
  return {};
}

export function orderSpeedIn(
  root: unknown,
  problems: string[],
): { readonly orderSpeed?: OrderSpeedConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  return {
    orderSpeed: {
      nextQuestionCacheMs: millisecondsIn(section, problems),
      upfrontScratch: flagIn(section, 'upfrontScratch', problems),
      ...questionWaitIn(section, problems),
      ...lazyRoomIn(section, problems),
      ...prepareStepsIn(section, problems),
      ...switchIn(section, 'parallelRuns', problems),
      ...requestStepsIn(section, problems),
      ...switchIn(section, 'keepUntouchedBuild', problems),
    },
  };
}
