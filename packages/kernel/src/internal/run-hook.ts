import { notImplemented } from '../not-implemented.ts';
import type { Err, Ok } from '../result.ts';
import type { HookFields, RunContext } from '../types.ts';
import type { ResolvedContext } from './context.ts';
import { ADOPT_RUN } from './abandon.ts';
import { ENDING_SINK } from './ending.ts';
import { JOIN_LIST } from './join.ts';

export const RUN_HOOK_OFF_BUDGET = 0.1;

export const HOOKED: unique symbol = Symbol('hooked');
export const DIRECT: unique symbol = Symbol('direct');
export type HookEntry = typeof HOOKED | typeof DIRECT;

interface ResolvedFields {
  readonly attempt: number;
  readonly aborted: (reason: unknown) => boolean;
}

/**
 * Reads the attempt and abort classification of one hook invocation.
 *
 * @internal
 * @see https://better-effect.dev/api/core/RunHook
 */
export const resolvedFieldsOf: (
  next: object,
  ctx?: RunContext,
) => ResolvedFields | undefined | null = notImplemented;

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

export function throughHook<A, E, R>(
  enter: Enter<A, E, R>,
  deps: R,
  ctx: RunContext | undefined,
  resolved: ResolvedContext,
  entry: HookEntry,
): Promise<Ok<A> | Err<E>> | undefined {
  const { runHook } = resolved;
  if (entry === HOOKED || ctx === undefined || runHook === undefined) {
    return undefined;
  }
  return runHook<A, E, R>(enter.name, deps, ctx, async (given, fields) =>
    enter(
      given,
      fields === undefined ? resolved : { ...resolved, ...allowedFields(fields) },
      HOOKED,
    ),
  );
}
