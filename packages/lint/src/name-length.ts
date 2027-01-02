import type { BorrowedRule } from './presets/borrowed.ts';

export const SHORT_NAMES: readonly string[] = Object.freeze(['db', 'deps', 'ms', 'op']);

export const NAME_LENGTH_RULE: BorrowedRule = Object.freeze({
  id: 'id-length',
  level: 'error',
  options: Object.freeze([Object.freeze({ min: 2, exceptions: SHORT_NAMES, properties: 'never' })]),
  note: 'Give the name a whole word that says its role, as in `scope(async (group) => ...)` in place of `scope(async (s) => ...)`.',
});
