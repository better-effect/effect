export interface UnicornSample {
  readonly name: string;
  readonly code: string;
  readonly note: string;
}

export const UNICORN_SAMPLES: readonly UnicornSample[] = [
  {
    name: 'error-message',
    code: 'export const failure = new Error();\n',
    note: 'An `Error` without a message says nothing about the failure: pass a message that names what failed.',
  },
  {
    name: 'no-abusive-eslint-disable',
    code: '// eslint-disable-next-line\nexport const count = 1;\n',
    note: 'A disable comment without a rule name hides every finding: name the rule and add `-- reason`.',
  },
  {
    name: 'no-array-reduce',
    code: 'export const total = [1, 2].reduce((sum, item) => {\n  const next = sum + item;\n  return next;\n}, 0);\n',
    note: 'A `reduce` with a long callback is hard to read: use a `for...of` loop with a variable for the result.',
  },
  {
    name: 'no-async-iterator-callback',
    code: 'export const kept = new Set([1]).values().filter(async (item) => item > 0);\n',
    note: 'An iterator helper such as `filter` does not await an `async` callback: use a `for...of` loop with `await`.',
  },
  {
    name: 'no-await-in-promise-methods',
    code: 'declare const load: () => Promise<number>;\nexport const both = Promise.all([await load(), load()]);\n',
    note: 'An `await` inside the list of `Promise.all` runs the work in sequence: pass the promises without `await`.',
  },
  {
    name: 'no-for-each',
    code: 'declare const save: (item: number) => void;\n[1, 2].forEach((item) => {\n  save(item);\n});\n',
    note: '`forEach` does not wait for an `async` callback: use a `for...of` loop.',
  },
  {
    name: 'no-instanceof-builtins',
    code: 'export const isList = (value: unknown): boolean => value instanceof Array;\n',
    note: '`instanceof` fails for a value of another realm: use `Array.isArray(value)`, and compare the `name` of a failure.',
  },
  {
    name: 'no-multiple-promise-resolver-calls',
    code: 'export const twice = new Promise<number>((resolve) => {\n  resolve(1);\n  resolve(2);\n});\n',
    note: 'A second call of `resolve` or `reject` is ignored: return after the first call.',
  },
  {
    name: 'no-process-exit',
    code: 'process.exit(1);\n',
    note: '`process.exit()` skips cleanup. Fix: Replace `process.exit(code)` with `process.exitCode = code`. For shutdown, use `runMain` from `@better-effect/core`, which replaces the process-main recipe (`airlocks/main.ts`).',
  },
  {
    name: 'no-single-promise-in-promise-methods',
    code: 'declare const load: () => Promise<number>;\nexport const one = await Promise.all([load()]);\n',
    note: '`Promise.all` with one promise adds nothing: await the promise itself.',
  },
  {
    name: 'no-thenable',
    code: 'export const result = { then(): number { return 1; } };\n',
    note: '`await` treats an object with a `then` member as a promise: rename the member.',
  },
  {
    name: 'no-useless-else',
    code: 'export function size(big: boolean): number {\n  if (big) {\n    return 2;\n  } else {\n    return 1;\n  }\n}\n',
    note: 'An `else` after a branch that returns or throws adds a level: remove the `else`.',
  },
  {
    name: 'no-useless-promise-resolve-reject',
    code: 'export async function one(): Promise<number> {\n  return Promise.resolve(1);\n}\n',
    note: 'An `async` function already wraps its result: write `return value` or `throw error`.',
  },
  {
    name: 'no-using-resource-escape',
    code: 'declare const open: () => Disposable;\nexport function leak(): Disposable {\n  using handle = open();\n  return handle;\n}\n',
    note: 'A `using` resource leaves its block and is already disposed there: keep every use inside the block.',
  },
  {
    name: 'prefer-abort-signal-any',
    code: "export function join(firstSignal: AbortSignal, secondSignal: AbortSignal): Promise<Response> {\n  const controller = new AbortController();\n  firstSignal.addEventListener('abort', () => controller.abort());\n  secondSignal.addEventListener('abort', () => controller.abort());\n  return fetch('/', { signal: controller.signal });\n}\n",
    note: 'Abort events are forwarded between signals by hand: use `AbortSignal.any([first, second])`.',
  },
  {
    name: 'prefer-abort-signal-timeout',
    code: "export function load(): Promise<Response> {\n  const controller = new AbortController();\n  setTimeout(() => controller.abort(), 1000);\n  return fetch('/', { signal: controller.signal });\n}\n",
    note: 'A timer aborts an `AbortController` by hand: use `AbortSignal.timeout(ms)`.',
  },
  {
    name: 'prefer-dispose',
    code: 'declare const open: () => { read(): void; close(): void };\nexport function read(): void {\n  const handle = open();\n  try {\n    handle.read();\n  } finally {\n    handle.close();\n  }\n}\n',
    note: 'A `finally` block closes a resource by hand: declare it with `using` or `await using`.',
  },
  {
    name: 'prefer-early-return',
    code: 'declare const step: () => void;\nexport function start(ready: boolean): void {\n  if (ready) {\n    step();\n    step();\n  }\n}\n',
    note: 'One `if` wraps the rest of the function: invert the condition and return early.',
  },
  {
    name: 'prefer-node-protocol',
    code: "import fs from 'fs';\nexport const read = fs.readFileSync;\n",
    note: 'A built-in module is imported like a package: write the `node:` prefix, as in `node:fs`.',
  },
  {
    name: 'prefer-promise-with-resolvers',
    code: 'let settle: (value: number) => void;\nexport const later = new Promise<number>((resolve) => {\n  settle = resolve;\n});\nexport const finish = (): void => settle(1);\n',
    note: 'A `new Promise` only hands out `resolve` and `reject`: use `Promise.withResolvers()`.',
  },
  {
    name: 'prefer-structured-clone',
    code: 'export const copy = (value: object): unknown => JSON.parse(JSON.stringify(value));\n',
    note: 'A copy through JSON loses dates, maps and `undefined`: use `structuredClone(value)`.',
  },
];

export const CLEAN_CODE =
  "import { readFileSync } from 'node:fs';\n\nexport function load(path: string): string {\n  return readFileSync(path, 'utf8');\n}\n";
