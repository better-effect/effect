import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { PREPARE_STEPS } from '@better-effect/zf-worktrees';

const BUILT: readonly string[] = Object.freeze(['install', 'build-lint']);
const NEEDED: ReadonlyMap<string, readonly string[]> = new Map([
  ['code-review', []],
  ['red-review', BUILT],
]);
const FIRST_STEP = 'install';

function stepListOf(found: unknown, needed: readonly string[]): readonly string[] | undefined {
  if (!isArray(found)) return undefined;
  const steps = found.filter(isString);
  const known = steps.filter((step) => PREPARE_STEPS.some((each) => each.key === step));
  if (known.length !== found.length || new Set(known).size !== known.length) return undefined;
  if (known.length > 0 && !known.includes(FIRST_STEP)) return undefined;
  return needed.every((step) => known.includes(step)) ? known : undefined;
}

export function prepareStepsOf(
  found: unknown,
  at: string,
  problems: string[],
): Readonly<Record<string, readonly string[]>> | undefined {
  if (!isRecord(found)) {
    problems.push(at);
    return undefined;
  }
  const entries: [string, readonly string[]][] = [];
  const wrong = new Set<string>();
  for (const [state, list] of Object.entries(found)) {
    const needed = NEEDED.get(state);
    const steps = needed === undefined ? undefined : stepListOf(list, needed);
    if (steps !== undefined) entries.push([state, steps]);
    else wrong.add(needed === undefined ? `${at}.${state} (an unknown key)` : at);
  }
  for (const problem of wrong) problems.push(problem);
  return wrong.size === 0 ? Object.fromEntries(entries) : undefined;
}

export function requestStepsOf(found: unknown): readonly string[] | undefined {
  return stepListOf(found, BUILT);
}
