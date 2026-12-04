import type { EffectMember } from '../../kit/effect-bindings.ts';

export const SPEC_PRESERVING: ReadonlySet<string> = new Set(['map', 'tap', 'shield']);

export const EFFECT_FOR_EACH = 'Effect.forEach';
export const EFFECT_CATCH_TAG = 'Effect.catchTag';
const EFFECT_RECOVERING: ReadonlySet<string> = new Set(['Effect.catchTags', EFFECT_CATCH_TAG]);
const EFFECT_OPAQUE = 'effect:*';
export const EFFECT_PRESERVING: ReadonlySet<string> = new Set(['Effect.map', 'Effect.as']);

export const RECOVERING: ReadonlySet<string> = new Set(['recover', ...EFFECT_RECOVERING]);

export const SPEC_UNKNOWN: ReadonlySet<string> = new Set([
  'mapError',
  'orElse',
  ...RECOVERING,
  EFFECT_OPAQUE,
]);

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

export function effectFormOf(used: EffectMember | undefined): string | undefined {
  if (used === undefined) return undefined;
  const key = `${used.module}.${used.member}`;
  const readable =
    key === EFFECT_FOR_EACH || EFFECT_RECOVERING.has(key) || EFFECT_PRESERVING.has(key);
  return readable ? key : EFFECT_OPAQUE;
}
