import { isArray, isNonNegativeInteger, propertyOf } from './guards.ts';
import { panic } from './panic.ts';
import { DEFAULT_CLOCK } from './clock.ts';
import { checkMs } from './internal/context.ts';
import { currentHost } from './internal/main-host.ts';
import type { HostProcess } from './internal/main-host.ts';
import { MAIN_OWN_KEYS, fieldsWithout } from './internal/run-hook.ts';
import { TimeoutLimitError } from './named-error.ts';
import type { Result } from './result.ts';
import { run } from './run.ts';
import type { Op, RunContext } from './types.ts';

/**
 * The name of a process signal that `runMain` can listen to.
 * @see https://better-effect.dev/api/core/MainSignal
 */
export type MainSignal = 'SIGINT' | 'SIGTERM' | 'SIGHUP' | 'SIGQUIT' | 'SIGBREAK';

/**
 * The options of `runMain`, which it reads once at the call.
 * @see https://better-effect.dev/api/core/MainOptions
 */
export interface MainOptions<A, E, R> {
  readonly deps?: R;
  readonly context?: MainContext;
  readonly exitCode?: (failure: E) => number;
  readonly report?: false | ((result: Result<A, E>) => void);
  readonly onShutdown?: () => void | PromiseLike<void>;
  readonly exitTimeout?: number;
  readonly signals?: readonly MainSignal[] | { readonly once: readonly MainSignal[] };
}

/**
 * The arguments of `runMain` after the op, with required options when the op needs deps.
 * @see https://better-effect.dev/api/core/MainArgs
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export type MainArgs<A, E, R> = {} extends R
  ? [options?: MainOptions<A, E, R>]
  : [options: MainOptions<A, E, R> & { readonly deps: R }];

/**
 * The signals that `runMain` listens to when the options have no `signals`.
 * @see https://better-effect.dev/api/core/DEFAULT_SIGNALS
 */
export const DEFAULT_SIGNALS: readonly MainSignal[] = Object.freeze<MainSignal[]>([
  'SIGINT',
  'SIGTERM',
]);

/**
 * The most milliseconds that the shutdown of `runMain` may take when the options have no `exitTimeout`.
 * @see https://better-effect.dev/api/core/DEFAULT_EXIT_TIMEOUT
 */
export const DEFAULT_EXIT_TIMEOUT = 10_000;

/**
 * The context fields that `runMain` gives to every op of the program.
 * @see https://better-effect.dev/api/core/MainContext
 */
export type MainContext = Omit<RunContext, 'signal' | 'shutdown' | 'waitUntil' | 'detachGraceMs'>;

const SIGNAL_NUMBERS: Readonly<Record<MainSignal, number>> = Object.freeze({
  SIGHUP: 1,
  SIGINT: 2,
  SIGQUIT: 3,
  SIGTERM: 15,
  SIGBREAK: 21,
});

const SIGNAL_EXIT_BASE = 128;
const FAILURE_EXIT_CODE = 1;
const LARGEST_EXIT_CODE = 255;
const EXIT_TIMEOUT_MESSAGE = 'runMain: exitTimeout must be 0 or more milliseconds';
const EXIT_CODE_MESSAGE = 'runMain: exitCode must return a whole number from 0 to 255';
const NOT_ONCE_ARRAY_MESSAGE = 'runMain: signals must be an array or an object with a once array';
const INVALID_ONCE_SIGNAL_MESSAGE = 'runMain: invalid signal in once';

type SignalSelection = NonNullable<MainOptions<unknown, unknown, object>['signals']>;

interface SelectedSignals {
  readonly once: boolean;
  readonly names: Iterable<MainSignal>;
}

type Attempt<T> =
  | { readonly done: true; readonly value: T }
  | { readonly done: false; readonly thrown: unknown };

type Bounded<T> = { readonly late: false; readonly value: T } | { readonly late: true };

interface Settings<A, E> {
  readonly context: Readonly<Record<PropertyKey, unknown>>;
  readonly deps: object | undefined;
  readonly exitCode: MainOptions<A, E, object>['exitCode'];
  readonly exitTimeout: number;
  readonly onShutdown: MainOptions<A, E, object>['onShutdown'];
  readonly report: MainOptions<A, E, object>['report'];
  readonly signals: SignalSelection;
}

interface Listening {
  readonly signal: AbortSignal;
  readonly received: readonly MainSignal[];
  readonly arrival: Promise<undefined>;
  readonly release: () => void;
}

function textOf(value: unknown): string {
  if (value instanceof Error) {
    return value.stack ?? `${value.name}: ${value.message}`;
  }
  try {
    return String(value);
  } catch {
    return 'a value that cannot be printed';
  }
}

/**
 * Writes an error that no caller receives to `console.error`, unchanged.
 *
 * @internal
 * @see https://better-effect.dev/api/core/runMain
 */
export function writeConsoleError(value: unknown): void {
  // eslint-disable-next-line no-console -- prints an error that no caller receives: runMain once per ending (DL-240), and the default reporter of wire
  console.error(value);
}

function print(value: unknown): void {
  writeConsoleError(textOf(value));
}

function guardedCode<T>(call: () => T): Attempt<T> {
  try {
    return { done: true, value: call() };
  } catch (error) {
    return { done: false, thrown: error };
  }
}

async function afterStep(step: () => unknown): Promise<Attempt<void>> {
  try {
    await step();
    return { done: true, value: undefined };
  } catch (error) {
    return { done: false, thrown: error };
  }
}

async function dispose(deps: unknown): Promise<void> {
  if (typeof deps !== 'object' || deps === null) {
    return;
  }
  const asyncDispose: unknown = Reflect.get(deps, Symbol.asyncDispose);
  if (typeof asyncDispose === 'function') {
    await Reflect.apply(asyncDispose, deps, []);
    return;
  }
  const syncDispose: unknown = Reflect.get(deps, Symbol.dispose);
  if (typeof syncDispose === 'function') {
    Reflect.apply(syncDispose, deps, []);
  }
}

function defectOf<A, E>(defect: unknown): Result<A, E> {
  return { kind: 'defect', defect };
}

async function shutdown<A, E>(
  running: Promise<Result<A, E>>,
  onShutdown: MainOptions<A, E, object>['onShutdown'],
  deps: unknown,
): Promise<Result<A, E>> {
  const ended = await running;
  const hook = await afterStep(async () => onShutdown?.());
  const disposal = await afterStep(async () => dispose(deps));
  if (!hook.done) {
    return defectOf(hook.thrown);
  }
  return disposal.done ? ended : defectOf(disposal.thrown);
}

async function finished<T>(work: Promise<T>): Promise<Bounded<T>> {
  return { late: false, value: await work };
}

async function elapsed(ms: number, signal: AbortSignal): Promise<Bounded<never>> {
  await afterStep(async () => DEFAULT_CLOCK.sleep(ms, { signal }));
  return { late: true };
}

async function within<T>(ms: number, work: Promise<T>): Promise<Bounded<T>> {
  const timer = new AbortController();
  try {
    return await Promise.race([finished(work), elapsed(ms, timer.signal)]);
  } finally {
    timer.abort();
  }
}

function isSignalName(value: unknown): value is MainSignal {
  return typeof value === 'string' && Object.hasOwn(SIGNAL_NUMBERS, value);
}

function* distinctSignalNames(values: readonly unknown[]): Generator<MainSignal, void> {
  const seen = new Set<MainSignal>();
  for (const value of values) {
    if (!isSignalName(value)) {
      return panic(new TypeError(INVALID_ONCE_SIGNAL_MESSAGE));
    }
    if (!seen.has(value)) {
      seen.add(value);
      yield value;
    }
  }
}

function signalNames(selection: SignalSelection): SelectedSignals {
  if (isArray(selection)) {
    return { once: false, names: selection };
  }
  const values = propertyOf(selection, 'once', isArray);
  if (values === undefined) {
    return panic(new TypeError(NOT_ONCE_ARRAY_MESSAGE));
  }
  return { once: true, names: distinctSignalNames(values) };
}

function listen(host: HostProcess, selection: SignalSelection): Listening {
  const controller = new AbortController();
  const arrival = Promise.withResolvers<undefined>();
  const received: MainSignal[] = [];
  const installed: (readonly [MainSignal, () => void])[] = [];
  const release = (): void => {
    for (const [name, listener] of installed.splice(0)) {
      host.off(name, listener);
    }
  };
  try {
    const { once, names } = signalNames(selection);
    for (const name of names) {
      const listener = (): void => {
        if (once) {
          release();
        }
        received.push(name);
        controller.abort(new DOMException(`runMain: received ${name}`, 'AbortError'));
        arrival.resolve(undefined);
      };
      installed.push([name, listener]);
      host.on(name, listener);
    }
  } catch (error) {
    release();
    return panic(error);
  }
  return { signal: controller.signal, received, arrival: arrival.promise, release };
}

function mappedCode<E>(error: E, exitCode: ((failure: E) => number) | undefined): number {
  if (exitCode === undefined) {
    return FAILURE_EXIT_CODE;
  }
  const mapped = guardedCode(() => exitCode(error));
  if (!mapped.done) {
    print(mapped.thrown);
    return FAILURE_EXIT_CODE;
  }
  const code = mapped.value;
  if (isNonNegativeInteger(code) && code <= LARGEST_EXIT_CODE) {
    return code;
  }
  print(new RangeError(`${EXIT_CODE_MESSAGE}, got ${String(code)}`));
  return FAILURE_EXIT_CODE;
}

function exitCodeOf<A, E>(
  result: Result<A, E>,
  exitCode: ((failure: E) => number) | undefined,
  signal: MainSignal | undefined,
): number {
  switch (result.kind) {
    case 'ok':
      return 0;
    case 'failure':
      return mappedCode(result.error, exitCode);
    case 'defect':
      return FAILURE_EXIT_CODE;
    case 'aborted':
      return signal === undefined ? FAILURE_EXIT_CODE : SIGNAL_EXIT_BASE + SIGNAL_NUMBERS[signal];
    default:
      return result satisfies never;
  }
}

function printResult<A, E>(result: Result<A, E>): void {
  if (result.kind === 'failure') {
    print(result.error);
  } else if (result.kind === 'defect') {
    print(result.defect);
  }
}

function reportOf<A, E>(
  result: Result<A, E>,
  report: MainOptions<A, E, unknown>['report'],
): boolean {
  if (report === false) {
    return true;
  }
  if (report === undefined) {
    printResult(result);
    return true;
  }
  const reported = guardedCode(() => {
    report(result);
  });
  if (!reported.done) {
    print(reported.thrown);
  }
  return reported.done;
}

type Checked = Pick<Settings<never, never>, 'context' | 'exitTimeout'>;

function settingsOf<A, E>(options: MainOptions<A, E, object>, checked: Checked): Settings<A, E> {
  return {
    ...checked,
    deps: options.deps,
    exitCode: options.exitCode,
    onShutdown: options.onShutdown,
    report: options.report,
    signals: options.signals ?? DEFAULT_SIGNALS,
  };
}

async function boundedShutdown<A, E>(
  main: Op<A, E, object>,
  settings: Settings<A, E>,
  listening: Listening,
): Promise<Bounded<Result<A, E>>> {
  try {
    const context = { ...settings.context, signal: listening.signal };
    const running = run(main, settings.deps ?? {}, context);
    await Promise.race([running, listening.arrival]);
    const ending = shutdown(running, settings.onShutdown, settings.deps);
    return await within(settings.exitTimeout, ending);
  } finally {
    listening.release();
  }
}

async function supervise<A, E>(
  host: HostProcess,
  main: Op<A, E, object>,
  options: MainOptions<A, E, object>,
  checked: Checked,
): Promise<void> {
  const settings = settingsOf(options, checked);
  const listening = listen(host, settings.signals);
  const bounded = await boundedShutdown(main, settings, listening);
  const result = bounded.late
    ? defectOf<A, E>(new TimeoutLimitError({ ms: settings.exitTimeout }))
    : bounded.value;
  const code = exitCodeOf(result, settings.exitCode, listening.received[0]);
  const reported = reportOf(result, settings.report);
  host.exitCode = reported ? code : FAILURE_EXIT_CODE;
  if (bounded.late) {
    host.exit(host.exitCode);
  }
}

function crashed(host: HostProcess, thrown: unknown): void {
  print(thrown);
  host.exitCode = FAILURE_EXIT_CODE;
}

/**
 * Runs one op as the whole program and sets the process exit code.
 * @see https://better-effect.dev/api/core/runMain
 */
export function runMain<A, E, R>(main: Op<A, E, R>, ...args: MainArgs<A, E, R>): void;
export function runMain(
  main: Op<unknown, unknown, object>,
  options: MainOptions<unknown, unknown, object> = {},
): void {
  const exitTimeout = options.exitTimeout ?? DEFAULT_EXIT_TIMEOUT;
  checkMs(exitTimeout, EXIT_TIMEOUT_MESSAGE);
  const context = fieldsWithout(options.context ?? {}, MAIN_OWN_KEYS);
  const host = currentHost();
  // eslint-disable-next-line promise/prefer-await-to-then -- the process edge ends the chain, nothing can await it
  supervise(host, main, options, { context, exitTimeout }).catch((error: unknown) => {
    crashed(host, error);
  });
}
