import { STRICT_BOOLEAN_OPTIONS } from '../catalogue/strict-boolean.ts';
import { NAMING_OPTIONS } from '../catalogue/rows/naming.ts';
import { STRICT_TYPE_CHECKED_BORROWED } from '../catalogue/rows/strict-type-checked/table.ts';
import { LIMIT_RULES } from '../limits.ts';
import { UNICORN_RULES } from './unicorn.ts';
import type { Severity } from '../types.ts';

/**
 * A rule of ESLint, typescript-eslint or eslint-plugin-unicorn that a config switches on.
 * @see https://better-effect.dev/api/lint/BorrowedRule
 */
export interface BorrowedRule {
  readonly id: string;
  readonly level: Severity;
  readonly options: readonly unknown[];
  readonly strict?: { readonly level: Severity; readonly options: readonly unknown[] };
  readonly note: string;
}

export interface Borrowed {
  readonly recommended: readonly BorrowedRule[];
  readonly typed: readonly BorrowedRule[];
  readonly unicorn: readonly BorrowedRule[];
}

const SWITCH_EXHAUSTIVENESS_OPTIONS = Object.freeze({
  considerDefaultExhaustiveForUnions: false,
  requireDefaultForNonUnion: false,
});

/**
 * The rules that a config borrows from ESLint, typescript-eslint and eslint-plugin-unicorn.
 * @see https://better-effect.dev/api/lint/borrowed
 */
export const borrowed: Borrowed = Object.freeze({
  recommended: Object.freeze([
    Object.freeze({
      id: 'no-empty',
      level: 'error',
      options: Object.freeze([Object.freeze({ allowEmptyCatch: false })]),
      note: 'A catch block is never empty: handle the error (convert it with `recover`, keyed by error name), rethrow it, or say why in a comment.',
    }),
    Object.freeze({
      id: 'no-eval',
      level: 'error',
      options: Object.freeze([]),
      note: 'A string is never run as code: pass a function, and read data with `JSON.parse` or a schema.',
    }),
    Object.freeze({
      id: 'no-new-func',
      level: 'error',
      options: Object.freeze([]),
      note: 'A string is never turned into a function: write the function in the source and pass it, or pick one from a map.',
    }),
    Object.freeze({
      id: 'no-unsafe-finally',
      level: 'error',
      options: Object.freeze([]),
      note: 'A `return` or `throw` in `finally` replaces the outcome of the `try`: move it out and keep `finally` for cleanup.',
    }),
    Object.freeze({
      id: 'no-async-promise-executor',
      level: 'error',
      options: Object.freeze([]),
      note: 'A throw in an `async` promise executor is not a rejection and the promise stays pending: remove `async` from the executor.',
    }),
    Object.freeze({
      id: 'no-promise-executor-return',
      level: 'error',
      options: Object.freeze([]),
      note: 'A value returned from the executor is lost: call resolve(value) in a block body and return nothing.',
    }),
    Object.freeze({
      id: 'preserve-caught-error',
      level: 'warn',
      options: Object.freeze([]),
      note: 'A throw in catch drops the caught error: pass it as { cause: error }. A NamedError carries its cause in its own way, so this rule only warns.',
    }),
    Object.freeze({
      id: '@typescript-eslint/no-namespace',
      level: 'warn',
      options: Object.freeze([]),
      note: 'Only erasable syntax is allowed, so declare a module or a plain object instead of a namespace.',
    }),
    Object.freeze({
      id: '@typescript-eslint/consistent-type-imports',
      level: 'error',
      options: Object.freeze([
        Object.freeze({ prefer: 'type-imports', fixStyle: 'separate-type-imports' }),
      ]),
      note: 'A type is imported as a value; use a top-level "import type" statement so the import is erased.',
    }),
    ...LIMIT_RULES,
  ]),
  typed: Object.freeze([
    Object.freeze({
      id: '@typescript-eslint/no-floating-promises',
      level: 'error',
      options: Object.freeze([Object.freeze({ ignoreVoid: false, ignoreIIFE: false })]),
      note: 'Await, return or hand every promise to a scope; "void p" and an unawaited IIFE do not count as handled.',
    }),
    Object.freeze({
      id: '@typescript-eslint/no-misused-promises',
      level: 'error',
      options: Object.freeze([]),
      note: 'Await a promise before using it where a plain value or a synchronous callback is expected.',
    }),
    Object.freeze({
      id: '@typescript-eslint/await-thenable',
      level: 'error',
      options: Object.freeze([]),
      note: 'An op is a function, so `await op` waits for nothing: inside an op write `await use(op)`, at the edge `await run(op, deps)`; await only promises.',
    }),
    Object.freeze({
      id: '@typescript-eslint/return-await',
      level: 'error',
      options: Object.freeze(['error-handling-correctness-only']),
      note: 'Inside `try`, `return await p` so the `catch` sees the rejection; everywhere else return the promise without `await`.',
    }),
    Object.freeze({
      id: '@typescript-eslint/only-throw-error',
      level: 'error',
      options: Object.freeze([]),
      note: '`recover` matches a thrown value by `name`, so a string or plain object cannot be handled: throw an `Error` for a defect, or return `fail(...)` of a named failure for an expected one.',
    }),
    Object.freeze({
      id: '@typescript-eslint/prefer-promise-reject-errors',
      level: 'error',
      options: Object.freeze([]),
      note: 'Reject with an `Error` so `recover` can match it by `name`.',
    }),
    Object.freeze({
      id: '@typescript-eslint/use-unknown-in-catch-callback-variable',
      level: 'error',
      options: Object.freeze([]),
      note: 'A `.catch` callback parameter is `any` by default: write `(error: unknown)` and narrow by `name` before use.',
    }),
    Object.freeze({
      id: '@typescript-eslint/switch-exhaustiveness-check',
      level: 'error',
      options: Object.freeze([SWITCH_EXHAUSTIVENESS_OPTIONS]),
      note: 'A `switch` over a union misses a case, so a new failure falls through, and a `default` does not hide it: add the case, or end with `default: return x satisfies never;`.',
    }),
    Object.freeze({
      id: '@typescript-eslint/no-implied-eval',
      level: 'error',
      options: Object.freeze([]),
      note: 'A string handler given to `setTimeout`, `setInterval` or `new Function` is run as code: pass a function.',
    }),
    ...STRICT_TYPE_CHECKED_BORROWED,
    Object.freeze({
      id: '@typescript-eslint/naming-convention',
      level: 'error',
      options: NAMING_OPTIONS,
      note: 'A boolean property carries no `is` prefix (`closed`, not `isClosed`), and an initialism is written in capitals (`toJSON`, `userID`).',
    }),
    Object.freeze({
      id: '@typescript-eslint/no-unsafe-type-assertion',
      level: 'error',
      options: Object.freeze([]),
      note: 'A narrowing `as` can drop failures from the error type: check the value with a type guard, or read it with `decode(schema)(input)`. Only the strictest tier reports it.',
    }),
    Object.freeze({
      id: '@typescript-eslint/strict-boolean-expressions',
      level: 'error',
      options: Object.freeze([STRICT_BOOLEAN_OPTIONS]),
      note: "A condition must be a boolean, so compare the value explicitly: write `if (items.length > 0)` in place of `if (items.length)` and `if (name !== '')` in place of `if (name)`. A nullable object may stand alone in a condition.",
    }),
  ]),
  unicorn: UNICORN_RULES,
});
