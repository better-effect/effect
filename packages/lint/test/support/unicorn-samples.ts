export interface UnicornSample {
  readonly name: string;
  readonly code: string;
}

export const UNICORN_SAMPLES: readonly UnicornSample[] = [
  { name: 'error-message', code: 'export const failure = new Error();\n' },
  {
    name: 'no-abusive-eslint-disable',
    code: '// eslint-disable-next-line\nexport const count = 1;\n',
  },
  {
    name: 'no-array-reduce',
    code: 'export const total = [1, 2].reduce((sum, item) => {\n  const next = sum + item;\n  return next;\n}, 0);\n',
  },
  {
    name: 'no-async-iterator-callback',
    code: 'export const kept = new Set([1]).values().filter(async (item) => item > 0);\n',
  },
  {
    name: 'no-await-in-promise-methods',
    code: 'declare const load: () => Promise<number>;\nexport const both = Promise.all([await load(), load()]);\n',
  },
  {
    name: 'no-for-each',
    code: 'declare const save: (item: number) => void;\n[1, 2].forEach((item) => {\n  save(item);\n});\n',
  },
  {
    name: 'no-instanceof-builtins',
    code: 'export const isList = (value: unknown): boolean => value instanceof Array;\n',
  },
  {
    name: 'no-multiple-promise-resolver-calls',
    code: 'export const twice = new Promise<number>((resolve) => {\n  resolve(1);\n  resolve(2);\n});\n',
  },
  { name: 'no-process-exit', code: 'process.exit(1);\n' },
  {
    name: 'no-single-promise-in-promise-methods',
    code: 'declare const load: () => Promise<number>;\nexport const one = await Promise.all([load()]);\n',
  },
  { name: 'no-thenable', code: 'export const result = { then(): number { return 1; } };\n' },
  {
    name: 'no-useless-else',
    code: 'export function size(big: boolean): number {\n  if (big) {\n    return 2;\n  } else {\n    return 1;\n  }\n}\n',
  },
  {
    name: 'no-useless-promise-resolve-reject',
    code: 'export async function one(): Promise<number> {\n  return Promise.resolve(1);\n}\n',
  },
  {
    name: 'no-using-resource-escape',
    code: 'declare const open: () => Disposable;\nexport function leak(): Disposable {\n  using handle = open();\n  return handle;\n}\n',
  },
  {
    name: 'prefer-abort-signal-any',
    code: "export function join(firstSignal: AbortSignal, secondSignal: AbortSignal): Promise<Response> {\n  const controller = new AbortController();\n  firstSignal.addEventListener('abort', () => controller.abort());\n  secondSignal.addEventListener('abort', () => controller.abort());\n  return fetch('/', { signal: controller.signal });\n}\n",
  },
  {
    name: 'prefer-abort-signal-timeout',
    code: "export function load(): Promise<Response> {\n  const controller = new AbortController();\n  setTimeout(() => controller.abort(), 1000);\n  return fetch('/', { signal: controller.signal });\n}\n",
  },
  {
    name: 'prefer-dispose',
    code: 'declare const open: () => { read(): void; close(): void };\nexport function read(): void {\n  const handle = open();\n  try {\n    handle.read();\n  } finally {\n    handle.close();\n  }\n}\n',
  },
  {
    name: 'prefer-early-return',
    code: 'declare const step: () => void;\nexport function start(ready: boolean): void {\n  if (ready) {\n    step();\n    step();\n  }\n}\n',
  },
  {
    name: 'prefer-node-protocol',
    code: "import fs from 'fs';\nexport const read = fs.readFileSync;\n",
  },
  {
    name: 'prefer-promise-with-resolvers',
    code: 'let settle: (value: number) => void;\nexport const later = new Promise<number>((resolve) => {\n  settle = resolve;\n});\nexport const finish = (): void => settle(1);\n',
  },
  {
    name: 'prefer-structured-clone',
    code: 'export const copy = (value: object): unknown => JSON.parse(JSON.stringify(value));\n',
  },
];

export const CLEAN_CODE =
  "import { readFileSync } from 'node:fs';\n\nexport function load(path: string): string {\n  return readFileSync(path, 'utf8');\n}\n";
