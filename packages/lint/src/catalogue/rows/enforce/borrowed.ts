import type { CatalogueRow } from '../../row-types.ts';
import { plan } from '../factory.ts';

const CODE_AS_STRING_BAN = Object.freeze({
  goal: 'Borrowed: no string is run as code (QG-02)',
  severity: 'error',
  needs: 'syntax',
  fix: 'none',
  letter: 'RS',
  kind: 'borrowed',
  status: 'built',
  docRow: 'lint-and-tooling-plan §4.2',
} as const);

const OUTCOME_LOSS_BAN = Object.freeze({
  goal: 'Borrowed: no outcome is lost to a statement in finally or an async executor (G1)',
  severity: 'error',
  needs: 'syntax',
  fix: 'none',
  letter: 'RS',
  kind: 'borrowed',
  status: 'built',
  docRow: 'lint-and-tooling-plan §4.2',
} as const);

const DROPPED_VALUE_BAN = Object.freeze({
  goal: 'Borrowed: no value or cause is dropped in a promise executor or a rethrow (G1)',
  needs: 'syntax',
  fix: 'none',
  letter: 'S',
  kind: 'borrowed',
  status: 'built',
  docRow: 'kernel-types and lint-strictness review of 5 Dec 2026 (epic #1747)',
} as const);

const TYPE_AWARE_CHECK = Object.freeze({
  severity: 'error',
  needs: 'types',
  fix: 'none',
  engine: 'l2',
  kind: 'borrowed',
  status: 'built',
} as const);

const EVERY_TYPED_TIER_CHECK = Object.freeze({
  ...TYPE_AWARE_CHECK,
  letter: 'T',
  docRow: 'lint-and-tooling-plan §4.1',
} as const);

export const BORROWED_ENFORCE_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    plan({
      id: 'no-floating-promises',
      goal: 'Borrowed: promises are awaited or handled',
      ...EVERY_TYPED_TIER_CHECK,
      what: 'A promise is created and neither awaited nor handled',
      how: 'Put `await` in front of the promise, and start a program with `runMain` from `@better-effect/core`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-misused-promises',
      goal: 'Borrowed: promises are not used where a value is expected',
      ...EVERY_TYPED_TIER_CHECK,
      what: 'A promise is passed where a plain value or a synchronous callback is expected',
      how: 'Put `await` on the promise before the call',
    }),
  ),
  Object.freeze(
    plan({
      id: 'await-thenable',
      goal: 'Borrowed: await is applied only to promises (an op is a function)',
      ...EVERY_TYPED_TIER_CHECK,
      what: 'An `await` is applied to a value that is not a promise (an op is a function)',
      how: 'Remove the `await`; inside an op write `await use(op)`, at the edge `await run(op, deps)`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'return-await',
      goal: 'Borrowed: a promise returned inside try is awaited, so the catch sees its rejection',
      ...EVERY_TYPED_TIER_CHECK,
      what: 'A promise is returned without `await` inside `try`, so the `catch` never sees its rejection',
      how: 'Await the promise inside `try`, and return it without `await` elsewhere',
    }),
  ),
  Object.freeze(
    plan({
      id: 'only-throw-error',
      goal: 'Borrowed: only errors are thrown, so recover can match them by name',
      ...EVERY_TYPED_TIER_CHECK,
      what: 'A value that is not an `Error` is thrown, so `recover` cannot match it by `name`',
      how: 'Throw `new Error(...)` instead',
    }),
  ),
  Object.freeze(
    plan({
      id: 'prefer-promise-reject-errors',
      goal: 'Borrowed: promises are rejected only with errors',
      ...EVERY_TYPED_TIER_CHECK,
      what: 'A promise is rejected with a value that is not an `Error`, so `recover` cannot match it by `name`',
      how: 'Pass an `Error` to `reject`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'use-unknown-in-catch-callback-variable',
      goal: 'Borrowed: a .catch callback takes an unknown error',
      ...EVERY_TYPED_TIER_CHECK,
      what: 'The parameter of a `.catch` callback is typed `any`, so nothing forces a check before it is used',
      how: 'Write the parameter as `(error: unknown)` and narrow it by `name`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'switch-exhaustiveness-check',
      goal: 'Borrowed: a switch over a union names every member',
      ...EVERY_TYPED_TIER_CHECK,
      what: 'A `switch` over a union has no case for one member, so a new failure falls through',
      how: 'Add the missing `case`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-implied-eval',
      goal: 'Borrowed: no timer or Function constructor runs a string as code',
      ...EVERY_TYPED_TIER_CHECK,
      what: 'A string is passed where a function is expected, so it is run as code',
      how: 'Pass a function, as in `() => work()`, instead of a string',
    }),
  ),
  Object.freeze(
    plan({
      id: 'strict-boolean-expressions',
      goal: 'Borrowed: allow nullable booleans and objects in conditions and require explicit checks for strings and numbers',
      ...TYPE_AWARE_CHECK,
      letter: 'TS',
      docRow: 'D1 DL-464',
      what: 'A condition relies on truthiness and can mistake an empty string or zero for a missing value, while nullable booleans and objects are allowed',
      how: 'Compare the value explicitly, as in `if (items.length > 0)` in place of `if (items.length)`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-namespace',
      goal: 'Borrowed: namespaces are not erasable syntax',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'RS',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A namespace is declared, but only erasable syntax is allowed',
      how: 'Replace the `namespace` with a module',
    }),
  ),
  Object.freeze(
    plan({
      id: 'consistent-type-imports',
      goal: 'Borrowed: a type-only name comes from import type (DL-166)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'A name used only as a type is imported as a value, so the import is not erased',
      how: 'Write a top-level `import type { Name }` statement; with ESLint, register the typescript-eslint plugin for `.ts` files',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-empty',
      goal: 'Borrowed: errors are handled, not dropped (G6)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.1',
      renamedFrom: 'no-empty-catch',
      what: 'A block is empty; an empty `catch` swallows the error and the outcome is lost',
      how: 'Handle the error: convert it with `recover`, keyed by error `name`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-eval',
      ...CODE_AS_STRING_BAN,
      what: '`eval` runs a string as code, which the type checker, the debugger and type stripping cannot see',
      how: 'Pass a function instead of a code string; read data with `JSON.parse`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-new-func',
      ...CODE_AS_STRING_BAN,
      what: '`new Function` builds a function from a string of code, which the type checker cannot see',
      how: 'Write the function in the source, as in `(x) => x + 1`, and pass it',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unsafe-type-assertion',
      goal: 'Borrowed: a narrowing as can drop failures from the error type',
      ...TYPE_AWARE_CHECK,
      letter: 'TS',
      docRow: 'lint-and-tooling-plan §4.1',
      what: 'An `as` assertion narrows a type, so a failure can be dropped from the error type and the compiler does not notice',
      how: 'Use `await use(decode(schema)(input))` to check the value at run time',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unsafe-finally',
      ...OUTCOME_LOSS_BAN,
      what: 'A `return`, `throw`, `break` or `continue` in `finally` replaces the outcome of the `try`, so a failure or an abort is lost',
      how: 'Move the statement out of `finally`, and keep `finally` for cleanup that must always run',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-async-promise-executor',
      ...OUTCOME_LOSS_BAN,
      what: 'The executor of `new Promise` is `async`, so a throw inside it is not a rejection and the promise stays pending',
      how: 'Remove `async` from the executor',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-promise-executor-return',
      ...DROPPED_VALUE_BAN,
      severity: 'error',
      what: 'The executor of `new Promise` returns a value, which is ignored, so the promise is never resolved with it',
      how: 'Call `resolve(value)` inside a block body and return nothing',
    }),
  ),
  Object.freeze(
    plan({
      id: 'preserve-caught-error',
      ...DROPPED_VALUE_BAN,
      severity: 'warn',
      what: 'A `throw` inside `catch` drops the caught error, so the original failure is lost',
      how: 'Pass the caught error as `{ cause: error }` to the new error',
    }),
  ),
  Object.freeze(
    plan({
      id: 'complexity',
      goal: 'Borrowed: a function has few branches (EA-01)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'RS',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.2',
      what: 'A function has too many branches to follow',
      how: 'Move a group of branches into a named helper function, as in `const kind = kindOf(input)`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'max-depth',
      goal: 'Borrowed: blocks are not nested deeply (EA-01)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'RS',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.2',
      what: 'Blocks are nested too deeply to follow',
      how: 'Return early to remove a level of nesting, as in `if (!ready) return;`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'max-lines-per-function',
      goal: 'Borrowed: a function is short enough to read at a glance (EA-04)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'RS',
      kind: 'borrowed',
      status: 'built',
      docRow: 'lint-and-tooling-plan §4.2',
      what: 'A function is too long to read at a glance',
      how: 'Extract named steps into functions of their own, as in `const parsed = parseInput(input)`',
    }),
  ),
  Object.freeze(
    plan({
      id: 'consistent-type-assertions',
      goal: 'Borrowed: no type assertion hides the real shape of a value (DL-301)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'none',
      kind: 'borrowed',
      status: 'built',
      docRow: 'D1 DL-219 and #1748',
      what: 'A type assertion overrides what the compiler knows about a value, so a wrong shape is not caught',
      how: 'Check the shape at run time with a type guard; `as const` stays allowed',
    }),
  ),
]);
