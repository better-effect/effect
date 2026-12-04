import type { EffectMember } from '../../kit/effect-bindings.ts';

/** Core combinators whose result keeps the errors and deps of their first (op) argument. */
export const SPEC_PRESERVING: ReadonlySet<string> = new Set(['map', 'tap', 'shield']);

/**
 * Classifier keys of the Effect members the codemod rewrites into a core combinator (T-1370): a generator can be
 * converted while its `yield*` operand is still in the Effect form, so the operand is read as its core form.
 * `Effect.forEach(xs, f, options)` becomes `all(xs.map(f), options)`; `Effect.catchTags(op, handlers)` and
 * `Effect.catchTag(op, tag, handler)` become `recover(op, { ... })`.
 */
export const EFFECT_FOR_EACH = 'Effect.forEach';
export const EFFECT_CATCH_TAG = 'Effect.catchTag';
const EFFECT_RECOVERING: ReadonlySet<string> = new Set(['Effect.catchTags', EFFECT_CATCH_TAG]);
/** Classifier key of any other member of an `effect` module: a call of it has no query (never `typeof Effect.x`). */
const EFFECT_OPAQUE = 'effect:*';
/**
 * Effect forms that keep the errors and deps of their first (op) argument (T-1417): `Effect.map(op, f)` and
 * `Effect.as(op, value)` become core `map`, whose callback is plain (a throw is a defect, never an error). Both are
 * read only in their data-first form with two arguments. `Effect.tap` is not here: its callback may return an effect
 * that adds its own errors and deps.
 */
export const EFFECT_PRESERVING: ReadonlySet<string> = new Set(['Effect.map', 'Effect.as']);

/** Combinators that keep the deps of their first (op) argument and take their errors from handlers. */
export const RECOVERING: ReadonlySet<string> = new Set(['recover', ...EFFECT_RECOVERING]);

/**
 * Generic core combinators whose result spec the syntax cannot state: `ReturnType<typeof f>` of one loses its type
 * arguments, so the caller falls back. `mapError`/`orElse` take the new failure from the return type of a callback;
 * `recover` needs the return types of its handlers, so it is read only when every handler can be named at the op
 * spec: a path (T-1383) or an inline arrow over module names (T-1389).
 */
export const SPEC_UNKNOWN: ReadonlySet<string> = new Set([
  'mapError',
  'orElse',
  ...RECOVERING,
  EFFECT_OPAQUE,
]);

/** Callees `queryOf` reads through their operands instead of `ReturnType<typeof callee>`. */
export const COMBINATORS: ReadonlySet<string> = new Set([
  ...SPEC_PRESERVING,
  ...EFFECT_PRESERVING,
  ...SPEC_UNKNOWN,
  'settle',
  'timeout',
  'provide',
  'all',
  'race',
  'any',
  EFFECT_FOR_EACH,
]);

/**
 * Classifier key of a resolved `effect` member for `queryOf`/`callSpecOf` (compose it after a `CoreCallee`): the key
 * of an Effect form with a core counterpart, `EFFECT_OPAQUE` for any other member, undefined when nothing resolved.
 */
export function effectFormOf(used: EffectMember | undefined): string | undefined {
  if (used === undefined) return undefined;
  const key = `${used.module}.${used.member}`;
  const readable =
    key === EFFECT_FOR_EACH || EFFECT_RECOVERING.has(key) || EFFECT_PRESERVING.has(key);
  return readable ? key : EFFECT_OPAQUE;
}
