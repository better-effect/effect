import { panic } from '../panic.ts';
import { settleSync } from '../settle-sync.ts';
import type { Err, Ok } from '../result.ts';
import type { HookFields, RunContext } from '../types.ts';
import type { ResolvedContext } from './context.ts';
import { ADOPT_RUN } from './abandon.ts';
import { ENDING_SINK, hookStack } from './ending.ts';
import { JOIN_LIST } from './join.ts';

export const RUN_HOOK_OFF_BUDGET = 0.1;

export const DIRECT: unique symbol = Symbol('direct');
export type HookEntry = typeof DIRECT | { readonly abort: (reason: unknown) => void };

const RESOLVED_FIELDS: unique symbol = Symbol.for('@better-effect/kernel/resolved-fields');

interface ResolvedFields {
  readonly attempt: number;
  readonly aborted: (reason: unknown) => boolean;
}

function isObserver(value: unknown): value is (reason: unknown) => boolean {
  return typeof value === 'function';
}

function fieldsOf(candidate: object): ResolvedFields | undefined {
  const value: unknown = Reflect.getOwnPropertyDescriptor(candidate, RESOLVED_FIELDS)?.value;
  return checkedFields(value);
}

function checkedFields(value: unknown): ResolvedFields | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  if (!('attempt' in value && 'aborted' in value)) return undefined;
  const { attempt, aborted } = value;
  if (typeof attempt !== 'number' || !isObserver(aborted)) return undefined;
  return Object.freeze({ attempt, aborted });
}

type Enter<A, E, R> = (
  deps: R,
  ctx: RunContext | undefined,
  entry: HookEntry,
) => Promise<Ok<A> | Err<E>>;

const CALLER_KEYS: ReadonlySet<PropertyKey> = new Set([
  'runHook',
  'signal',
  'shutdown',
  'waitUntil',
  'detachGraceMs',
  JOIN_LIST,
  ENDING_SINK,
  ADOPT_RUN,
]);

export const MAIN_OWN_KEYS: ReadonlySet<PropertyKey> = new Set(
  [...CALLER_KEYS].filter((key) => key !== 'runHook'),
);

export function fieldsWithout(
  fields: object,
  blocked: ReadonlySet<PropertyKey>,
): Record<PropertyKey, unknown> {
  const keys = Reflect.ownKeys(fields).filter(
    (key) => !blocked.has(key) && Object.getOwnPropertyDescriptor(fields, key)?.enumerable === true,
  );
  return Object.fromEntries(
    keys.map((key): [PropertyKey, unknown] => [key, Reflect.get(fields, key)]),
  );
}

function allowedFields(fields: HookFields): Record<PropertyKey, unknown> {
  return fieldsWithout(fields, CALLER_KEYS);
}

/**
 * Reads the attempt and abort classification of one hook invocation.
 *
 * @internal
 * @see https://better-effect.dev/api/core/RunHook
 */
export function resolvedFieldsOf(
  next: object,
  ctx?: RunContext,
): ResolvedFields | undefined | null {
  const read = settleSync(() => fieldsOf(next));
  if (read.kind === 'ok' && read.value !== undefined) return read.value;
  const fallback = settleSync(() => {
    const stack = ctx === undefined ? undefined : hookStack(ctx);
    return stack === null ? null : checkedFields(stack?.at(-1));
  });
  if (fallback.kind === 'defect') return null;
  if (fallback.value !== undefined) return fallback.value;
  return read.kind === 'ok' ? undefined : null;
}

export function throughHook<A, E, R>(
  enter: Enter<A, E, R>,
  deps: R,
  ctx: RunContext | undefined,
  resolved: ResolvedContext,
  entry: HookEntry,
): Promise<Ok<A> | Err<E>> | undefined {
  const { runHook, attempt } = resolved;
  if (entry !== DIRECT || ctx === undefined || runHook === undefined) {
    return undefined;
  }
  let ending: { reason: unknown } | undefined;
  const abort = (reason: unknown): void => {
    ending = { reason };
  };
  const aborted = (reason: unknown): boolean =>
    ending !== undefined && Object.is(ending.reason, reason);
  const next = async (given: R, fields?: HookFields): Promise<Ok<A> | Err<E>> =>
    enter(given, fields === undefined ? resolved : { ...resolved, ...allowedFields(fields) }, {
      abort,
    });
  const value: ResolvedFields = Object.freeze({ attempt, aborted });
  Object.defineProperty(next, RESOLVED_FIELDS, { value });
  const stack = hookStack(resolved);
  const pushed = settleSync(() => stack?.push(value));
  const call = settleSync(() => ({ pending: runHook<A, E, R>(enter.name, deps, ctx, next) }));
  if (pushed.kind === 'ok') settleSync(() => stack?.pop());
  return call.kind === 'ok' ? call.value.pending : panic(call.defect);
}
