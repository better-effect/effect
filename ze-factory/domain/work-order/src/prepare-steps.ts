import type { OrderSpeedConfig, WorkState } from '@better-effect/zf-model';

export const BUILT_STEPS: readonly string[] = Object.freeze(['install', 'build-lint']);
const HOOKS_STEP = 'hooks';
const ALL_TEXT = 'It is installed and built, and its hooks are installed.';
const BUILT_TEXT = 'It is installed and built. Its git hooks are not installed.';
const BARE_TEXT =
  'It is not installed and not built. A `run-tests` or `run-target` request installs and builds it before its run.';

export function orderStepsOf(
  speed: OrderSpeedConfig | undefined,
  state: WorkState,
): readonly string[] | undefined {
  return speed?.prepareSteps?.[state];
}

export function isBuilt(steps: readonly string[] | undefined): boolean {
  return steps === undefined || BUILT_STEPS.every((step) => steps.includes(step));
}

export function withBuilt(steps: readonly string[]): readonly string[] {
  return [...new Set([...BUILT_STEPS, ...steps])];
}

export function scratchStepsOf(
  speed: OrderSpeedConfig | undefined,
  state: WorkState,
): readonly string[] | undefined {
  const steps = orderStepsOf(speed, state);
  return steps === undefined ? undefined : withBuilt(steps);
}

export function preparedText(steps: readonly string[] | undefined): string {
  if (!isBuilt(steps)) return BARE_TEXT;
  return steps?.includes(HOOKS_STEP) === false ? BUILT_TEXT : ALL_TEXT;
}
