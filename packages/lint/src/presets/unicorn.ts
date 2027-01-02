import type { Severity } from '../types.ts';

interface UnicornEntry {
  readonly id: string;
  readonly level: Severity;
  readonly options: readonly unknown[];
  readonly note: string;
}

type RuleNote = readonly [name: string, note: string];

const RULES: readonly RuleNote[] = Object.freeze([
  Object.freeze([
    'error-message',
    'An `Error` without a message says nothing about the failure: pass a message that names what failed.',
  ] as const),
  Object.freeze([
    'no-abusive-eslint-disable',
    'A disable comment without a rule name hides every finding: name the rule and add `-- reason`.',
  ] as const),
  Object.freeze([
    'no-array-reduce',
    'A `reduce` with a long callback is hard to read: use a `for...of` loop with a variable for the result.',
  ] as const),
  Object.freeze([
    'no-async-iterator-callback',
    'An iterator helper such as `filter` does not await an `async` callback: use a `for...of` loop with `await`.',
  ] as const),
  Object.freeze([
    'no-await-in-promise-methods',
    'An `await` inside the list of `Promise.all` runs the work in sequence: pass the promises without `await`.',
  ] as const),
  Object.freeze([
    'no-for-each',
    '`forEach` does not wait for an `async` callback: use a `for...of` loop.',
  ] as const),
  Object.freeze([
    'no-instanceof-builtins',
    '`instanceof` fails for a value of another realm: use `Array.isArray(value)`, and compare the `name` of a failure.',
  ] as const),
  Object.freeze([
    'no-multiple-promise-resolver-calls',
    'A second call of `resolve` or `reject` is ignored: return after the first call.',
  ] as const),
  Object.freeze([
    'no-process-exit',
    '`process.exit()` skips cleanup. Fix: Replace `process.exit(code)` with `process.exitCode = code`. For shutdown, use `runMain` from `@better-effect/core`, which replaces the process-main recipe (`airlocks/main.ts`).',
  ] as const),
  Object.freeze([
    'no-single-promise-in-promise-methods',
    '`Promise.all` with one promise adds nothing: await the promise itself.',
  ] as const),
  Object.freeze([
    'no-thenable',
    '`await` treats an object with a `then` member as a promise: rename the member.',
  ] as const),
  Object.freeze([
    'no-useless-else',
    'An `else` after a branch that returns or throws adds a level: remove the `else`.',
  ] as const),
  Object.freeze([
    'no-useless-promise-resolve-reject',
    'An `async` function already wraps its result: write `return value` or `throw error`.',
  ] as const),
  Object.freeze([
    'no-using-resource-escape',
    'A `using` resource leaves its block and is already disposed there: keep every use inside the block.',
  ] as const),
  Object.freeze([
    'prefer-abort-signal-any',
    'Abort events are forwarded between signals by hand: use `AbortSignal.any([first, second])`.',
  ] as const),
  Object.freeze([
    'prefer-abort-signal-timeout',
    'A timer aborts an `AbortController` by hand: use `AbortSignal.timeout(ms)`.',
  ] as const),
  Object.freeze([
    'prefer-dispose',
    'A `finally` block closes a resource by hand: declare it with `using` or `await using`.',
  ] as const),
  Object.freeze([
    'prefer-early-return',
    'One `if` wraps the rest of the function: invert the condition and return early.',
  ] as const),
  Object.freeze([
    'prefer-node-protocol',
    'A built-in module is imported like a package: write the `node:` prefix, as in `node:fs`.',
  ] as const),
  Object.freeze([
    'prefer-promise-with-resolvers',
    'A `new Promise` only hands out `resolve` and `reject`: use `Promise.withResolvers()`.',
  ] as const),
  Object.freeze([
    'prefer-structured-clone',
    'A copy through JSON loses dates, maps and `undefined`: use `structuredClone(value)`.',
  ] as const),
]);

function borrowedEntry([name, note]: RuleNote): UnicornEntry {
  return Object.freeze({
    id: `unicorn/${name}`,
    level: 'error',
    options: Object.freeze([]),
    note,
  });
}

export const UNICORN_RULES: readonly UnicornEntry[] = Object.freeze(RULES.map(borrowedEntry));
