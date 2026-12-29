import { DEFAULT_CLOCK, panic, settleSync } from '@better-effect/core';
import type { Work } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { captured } from './captured.ts';
import type { ErrorReporter } from './error-reporter.ts';
import { holds } from './values.ts';

/**
 * The options for detached work of a wiring: how long disposal waits for it, in milliseconds.
 * @see https://better-effect.dev/api/wire/BackgroundOptions
 */
export interface BackgroundOptions {
  readonly deadline?: number;
}

type Describe = (value: unknown) => string;

export interface BackgroundScope {
  readonly waitUntil: (work: Work) => void;
  readonly shutdown: AbortSignal;
  readonly drain: (reason: unknown) => Promise<void> | undefined;
}

const INVALID_BACKGROUND_MESSAGE = 'wire: background must be an object, got ';
const INVALID_DEADLINE_MESSAGE =
  'wire: background.deadline must be a number of milliseconds, 0 or more (Infinity waits for all work), got ';
const INVALID_RESULT_MESSAGE = 'wire: a detached task must end with a result, got ';
const INVALID_ERRORS_MESSAGE = 'wire: the errors of a detached task must be an array, got ';

const PAYLOADS: ReadonlyMap<unknown, string> = new Map([
  ['failure', 'error'],
  ['defect', 'defect'],
  ['aborted', 'reason'],
]);

export function checkedDeadline(background: unknown, fallback: number, describe: Describe): number {
  if (background === undefined) return fallback;
  if (typeof background !== 'object' || background === null) {
    return panic(new TypeError(`${INVALID_BACKGROUND_MESSAGE}${describe(background)}`));
  }
  const deadline: unknown = Reflect.get(background, 'deadline');
  if (deadline === undefined) return fallback;
  const message = `${INVALID_DEADLINE_MESSAGE}${describe(deadline)}`;
  if (typeof deadline !== 'number') return panic(new TypeError(message));
  return deadline >= 0 ? deadline : panic(new RangeError(message));
}

function malformed(got: string, cause: unknown): TypeError {
  return new TypeError(`${INVALID_RESULT_MESSAGE}${got}`, { cause });
}

function errorsOf(result: unknown, shutdown: AbortSignal, describe: Describe): readonly unknown[] {
  if (typeof result !== 'object' || result === null) {
    return [malformed(describe(result), result)];
  }
  const kind = settleSync((): unknown => Reflect.get(result, 'kind'));
  if (kind.kind !== 'ok') return [kind.defect];
  if (kind.value === 'ok') return [];
  const field = PAYLOADS.get(kind.value);
  if (field === undefined) return [malformed(`kind ${describe(kind.value)}`, result)];
  const found: unknown[] = [];
  const add = (error: unknown): void => {
    if (!holds(found, error)) found.push(error);
  };
  const main = settleSync((): unknown => Reflect.get(result, field));
  add(main.kind === 'ok' ? main.value : main.defect);
  const rest = settleSync((): void => {
    const errors: unknown = Reflect.get(result, 'errors');
    if (errors === undefined) return;
    if (!Array.isArray(errors)) {
      add(new TypeError(`${INVALID_ERRORS_MESSAGE}${describe(errors)}`, { cause: errors }));
      return;
    }
    const list: readonly unknown[] = errors;
    for (const error of list) {
      if (!(shutdown.aborted && Object.is(error, shutdown.reason))) add(error);
    }
  });
  if (rest.kind !== 'ok') add(rest.defect);
  return found;
}

export function backgroundScope(
  deadline: number,
  report: ErrorReporter,
  describe: Describe,
): BackgroundScope {
  const { signal: shutdown, abort } = cancellation();
  const running = new Map<object, Promise<void>>();
  const observe = async (key: object, work: Work): Promise<void> => {
    const [ended] = await captured(async () => errorsOf(await work, shutdown, describe));
    const errors: readonly unknown[] = ended.status === 'fulfilled' ? ended.value : [ended.reason];
    for (const error of errors) report(error);
    running.delete(key);
  };
  const waitUntil = (work: Work): void => {
    const key = {};
    running.set(key, observe(key, work));
  };
  const expire = async (reason: unknown, cancelled: AbortSignal): Promise<void> => {
    const [slept] = await captured(async () =>
      DEFAULT_CLOCK.sleep(deadline, { signal: cancelled }),
    );
    if (slept.status === 'fulfilled') abort(reason);
  };
  const settleAll = async (reason: unknown): Promise<void> => {
    const timer = cancellation();
    const expiry = expire(reason, timer.signal);
    while (running.size > 0) await Promise.all(running.values());
    abort(reason);
    timer.abort();
    await expiry;
  };
  const drain = (reason: unknown): Promise<void> | undefined => {
    if (running.size > 0) return settleAll(reason);
    abort(reason);
    return undefined;
  };
  return { waitUntil, shutdown, drain };
}
