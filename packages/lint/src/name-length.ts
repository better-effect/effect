import type { BorrowedRule } from './presets/borrowed.ts';

export const SHORT_NAMES: readonly string[] = Object.freeze(['db', 'deps', 'ms', 'op']);

/**
 * The borrowed `id-length` rule of the polish loop, with the reviewed short names as its exceptions.
 * @see https://better-effect.dev/api/lint/NAME_LENGTH_RULE
 */
export const NAME_LENGTH_RULE: BorrowedRule = Object.freeze({
  id: 'id-length',
  level: 'error',
  options: Object.freeze([Object.freeze({ min: 2, exceptions: SHORT_NAMES, properties: 'never' })]),
  note: 'Give the name a whole word that says its role, as in `scope(async (group) => ...)` in place of `scope(async (s) => ...)`.',
});
