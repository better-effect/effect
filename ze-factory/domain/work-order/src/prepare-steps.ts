import type { OrderSpeedConfig, ResultRequest, WorkState } from '@better-effect/zf-model';
import { PREPARE_STEPS } from '@better-effect/zf-worktrees';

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

export type StepsAsker = Extract<
  ResultRequest,
  { kind: 'run-tests' | 'run-target' | 'scratch-worktree' }
>;

export const ALL_STEPS: readonly string[] = Object.freeze(PREPARE_STEPS.map((step) => step.key));
export const BUILD_STEP = 'build-lint';
export const SYNC_STEP = 'sync-website';
const SYNC_PROJECT = 'website';
const SYNC_FOLDER = `/${SYNC_PROJECT}/`;
const MAIN_BASE = 'origin/main';

function readsSynced(request: StepsAsker): boolean {
  if (request.kind === 'scratch-worktree') return false;
  if (request.patch?.includes(SYNC_FOLDER) === true) return true;
  if (request.kind === 'run-tests') return request.specs.some((one) => one.includes(SYNC_FOLDER));
  if (request.project === SYNC_PROJECT) return true;
  return request.target === 'changed-lint' && request.base !== MAIN_BASE;
}

export function requestStepsOf(
  speed: OrderSpeedConfig | undefined,
  request: StepsAsker,
): readonly string[] | undefined {
  const steps = speed?.requestSteps;
  if (steps === undefined) return undefined;
  const wanted = withBuilt(steps);
  return readsSynced(request) ? [...new Set([...wanted, SYNC_STEP])] : wanted;
}
