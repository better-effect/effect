import type { Severity } from '../types.ts';

interface UnicornEntry {
  readonly id: string;
  readonly level: Severity;
  readonly options: readonly unknown[];
  readonly note: string;
}

type RuleNote = readonly [name: string, note: string];

function ruleNote(name: string, note: string): RuleNote {
  return Object.freeze([name, note]);
}

const RULES: readonly RuleNote[] = Object.freeze([
  ruleNote(
    'error-message',
    'An `Error` without a message says nothing about the failure: pass a message that names what failed.',
  ),
  ruleNote(
    'no-abusive-eslint-disable',
    'A disable comment without a rule name hides every finding: name the rule and add `-- reason`.',
  ),
  ruleNote(
    'no-array-reduce',
    'A `reduce` with a long callback is hard to read: use a `for...of` loop with a variable for the result.',
  ),
  ruleNote(
    'no-async-iterator-callback',
    'An iterator helper such as `filter` does not await an `async` callback: use a `for...of` loop with `await`.',
  ),
  ruleNote(
    'no-await-in-promise-methods',
    'An `await` inside the list of `Promise.all` runs the work in sequence: pass the promises without `await`.',
  ),
  ruleNote(
    'no-for-each',
    '`forEach` does not wait for an `async` callback: use a `for...of` loop.',
  ),
  ruleNote(
    'no-instanceof-builtins',
    '`instanceof` fails for a value of another realm: use `Array.isArray(value)`, and compare the `name` of a failure.',
  ),
  ruleNote(
    'no-multiple-promise-resolver-calls',
    'A second call of `resolve` or `reject` is ignored: return after the first call.',
  ),
  ruleNote(
    'no-process-exit',
    '`process.exit()` skips cleanup: set `process.exitCode` and let the program end.',
  ),
  ruleNote(
    'no-single-promise-in-promise-methods',
    '`Promise.all` with one promise adds nothing: await the promise itself.',
  ),
  ruleNote(
    'no-thenable',
    '`await` treats an object with a `then` member as a promise: rename the member.',
  ),
  ruleNote(
    'no-useless-else',
    'An `else` after a branch that returns or throws adds a level: remove the `else`.',
  ),
  ruleNote(
    'no-useless-promise-resolve-reject',
    'An `async` function already wraps its result: write `return value` or `throw error`.',
  ),
  ruleNote(
    'no-using-resource-escape',
    'A `using` resource leaves its block and is already disposed there: keep every use inside the block.',
  ),
  ruleNote(
    'prefer-abort-signal-any',
    'Abort events are forwarded between signals by hand: use `AbortSignal.any([first, second])`.',
  ),
  ruleNote(
    'prefer-abort-signal-timeout',
    'A timer aborts an `AbortController` by hand: use `AbortSignal.timeout(ms)`.',
  ),
  ruleNote(
    'prefer-dispose',
    'A `finally` block closes a resource by hand: declare it with `using` or `await using`.',
  ),
  ruleNote(
    'prefer-early-return',
    'One `if` wraps the rest of the function: invert the condition and return early.',
  ),
  ruleNote(
    'prefer-node-protocol',
    'A built-in module is imported like a package: write the `node:` prefix, as in `node:fs`.',
  ),
  ruleNote(
    'prefer-promise-with-resolvers',
    'A `new Promise` only hands out `resolve` and `reject`: use `Promise.withResolvers()`.',
  ),
  ruleNote(
    'prefer-structured-clone',
    'A copy through JSON loses dates, maps and `undefined`: use `structuredClone(value)`.',
  ),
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
