import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface StandInNames {
  readonly callback: 'async' | 'callback';
  readonly succeed: 'succeed';
  readonly fail: 'fail';
  readonly die: 'die';
  readonly interrupt: 'interrupt';
  readonly runPromiseExit: 'runPromiseExit';
  readonly exitReader: 'isSuccess' | 'match';
  readonly failReader: 'failures' | 'isFailReason';
  readonly dieReader: 'defects' | 'isDieReason';
  readonly interruptReader: 'isInterrupted' | 'isInterruptReason';
}

export const EFFECT_V4_CAUSE_DOC = 'https://effect.website/docs/v4/data-types/cause';

export const STAND_IN_NAMES: Readonly<Record<3 | 4, StandInNames>> = {
  3: {
    callback: 'async',
    succeed: 'succeed',
    fail: 'fail',
    die: 'die',
    interrupt: 'interrupt',
    runPromiseExit: 'runPromiseExit',
    exitReader: 'isSuccess',
    failReader: 'failures',
    dieReader: 'defects',
    interruptReader: 'isInterrupted',
  },
  4: {
    callback: 'callback',
    succeed: 'succeed',
    fail: 'fail',
    die: 'die',
    interrupt: 'interrupt',
    runPromiseExit: 'runPromiseExit',
    exitReader: 'match',
    failReader: 'isFailReason',
    dieReader: 'isDieReason',
    interruptReader: 'isInterruptReason',
  },
};

function standInSource(major: 3 | 4): string {
  const names = STAND_IN_NAMES[major];
  const failReaders =
    major === 3
      ? 'failures: track("Cause.failures", (cause) => cause.reasons.filter((reason) => reason._tag === "Fail").map((reason) => reason.error)),'
      : 'isFailReason: track("Cause.isFailReason", (reason) => reason._tag === "Fail"),';
  const dieReaders =
    major === 3
      ? 'defects: track("Cause.defects", (cause) => cause.reasons.filter((reason) => reason._tag === "Die").map((reason) => reason.defect)),'
      : 'isDieReason: track("Cause.isDieReason", (reason) => reason._tag === "Die"),';
  const interruptReader =
    major === 3
      ? 'isInterrupted: track("Cause.isInterrupted", (cause) => cause.reasons.some((reason) => reason._tag === "Interrupt")),'
      : 'isInterruptReason: track("Cause.isInterruptReason", (reason) => reason._tag === "Interrupt"),';
  const exitReader =
    major === 3
      ? 'isSuccess: track("Exit.isSuccess", (exit) => exit._tag === "Success"),'
      : 'match: track("Exit.match", (exit, handlers) => exit._tag === "Success" ? handlers.onSuccess(exit.value) : handlers.onFailure(exit.cause)),';
  return `
export const calls = [];
export const reads = [];
const track = (name, run) => (...args) => { calls.push(name); return run(...args); };
const cause = (reasons) => ({ reasons });
const succeed = (value) => ({ _tag: 'Success', value });
const failCause = (error) => ({ _tag: 'Failure', cause: cause([{ _tag: 'Fail', error }]) });
const dieCause = (defect) => ({ _tag: 'Failure', cause: cause([{ _tag: 'Die', defect }]) });
const interruptCause = (fiberId) => ({ _tag: 'Failure', cause: cause([{ _tag: 'Interrupt', fiberId }]) });
const finish = (value, options) => value && typeof value.run === 'function' ? value.run(options) : Promise.resolve(value);
const compound = (reasons) => ({ run: async ({ signal } = {}) => {
  if (reasons.some((reason) => reason._tag === 'Interrupt') && !signal?.aborted) {
    await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
  }
  return { _tag: 'Failure', cause: cause(reasons) };
} });
const callback = (register) => ({ run: ({ signal } = {}) => new Promise((resolve, reject) => {
  const controller = new AbortController();
  let finalizer;
  let registered = false;
  let settled = false;
  let completed = false;
  let completion;
  const settle = async () => {
    if (settled) return;
    settled = true;
    signal?.removeEventListener('abort', onAbort);
    try { if (finalizer !== undefined) await finish(finalizer); resolve(completion); }
    catch (error) { reject(error); }
  };
  const complete = (value) => {
    if (completed) return;
    completed = true;
    completion = value;
    if (registered) void settle();
  };
  const onAbort = () => {
    controller.abort(signal.reason);
    complete(interruptCause(undefined));
  };
  if (signal?.aborted) controller.abort(signal.reason);
  else signal?.addEventListener('abort', onAbort, { once: true });
  try {
    finalizer = register(complete, controller.signal);
    registered = true;
    if (signal?.aborted) complete(interruptCause(undefined));
    if (completed) void settle();
  } catch (error) { reject(error); }
}) });
const Effect = {
  ${names.callback}: track('Effect.${names.callback}', callback),
  succeed: track('Effect.succeed', succeed),
  fail: track('Effect.fail', (error) => failCause(error)),
  die: track('Effect.die', (defect) => dieCause(defect)),
  get interrupt() { reads.push('Effect.interrupt'); return interruptCause(undefined); },
  runPromiseExit: track('Effect.runPromiseExit', async (effect, options) => finish(effect, options)),
};
const Cause = {
  ${failReaders}
  ${dieReaders}
  ${interruptReader}
};
const Exit = {
  ${exitReader}
};
export { Cause, Effect, Exit, compound };
`;
}

function standInDeclarations(major: 3 | 4): string {
  const names = STAND_IN_NAMES[major];
  const causeReader =
    major === 3
      ? 'failures(cause: Cause): readonly unknown[]; defects(cause: Cause): readonly unknown[]; isInterrupted(cause: Cause): boolean;'
      : 'isFailReason(reason: Reason): reason is FailReason; isDieReason(reason: Reason): reason is DieReason; isInterruptReason(reason: Reason): reason is InterruptReason;';
  const exitReader =
    major === 3
      ? 'isSuccess(exit: Exit): exit is Success;'
      : 'match<A, B>(exit: Exit, handlers: { readonly onSuccess: (value: A) => B; readonly onFailure: (cause: Cause) => B }): B;';
  return `
export interface FailReason { readonly _tag: 'Fail'; readonly error: unknown }
export interface DieReason { readonly _tag: 'Die'; readonly defect: unknown }
export interface InterruptReason { readonly _tag: 'Interrupt'; readonly fiberId?: number }
export type Reason = FailReason | DieReason | InterruptReason;
export interface Cause { readonly reasons: readonly Reason[] }
export interface Success { readonly _tag: 'Success'; readonly value: unknown }
export interface Failure { readonly _tag: 'Failure'; readonly cause: Cause }
export type Exit = Success | Failure;
export declare const calls: string[];
export declare function compound(reasons: readonly Reason[]): unknown;
export declare const Effect: {
  readonly ${names.callback}: (register: (resume: (effect: unknown) => void, signal: AbortSignal) => unknown) => unknown;
  readonly succeed: (value: unknown) => unknown;
  readonly fail: (error: unknown) => unknown;
  readonly die: (defect: unknown) => unknown;
  readonly interrupt: unknown;
  readonly runPromiseExit: (effect: unknown, options?: { readonly signal?: AbortSignal }) => Promise<Exit>;
};
export declare const Cause: { ${causeReader} };
export declare const Exit: { ${exitReader} };
`;
}

export async function writeOldEffectStandIn(dir: string, major: 3 | 4): Promise<void> {
  const folder = join(dir, 'node_modules', 'effect');
  await mkdir(folder, { recursive: true });
  await Promise.all([
    writeFile(
      join(folder, 'package.json'),
      '{"name":"effect","type":"module","exports":"./index.js"}',
    ),
    writeFile(join(folder, 'index.js'), standInSource(major)),
    writeFile(join(folder, 'index.d.ts'), standInDeclarations(major)),
  ]);
  await mkdir(dirname(join(dir, 'node_modules', '@better-effect', 'core')), { recursive: true });
}
