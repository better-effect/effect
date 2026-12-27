import { cwd } from 'node:process';
import { fallibleReturnsResultRule } from '../../src/rules/fallible-returns-result.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';

const CORE = "import { airlockSync, airlock, ok, err, unwrap, panic } from '@better-effect/core';";
const TYPES = "import type { Result, Op, SyncResult } from '@better-effect/core';";
const FILE = 'src/memo.ts';
const BORDER_FILE = 'src/airlocks/store.ts';
const GATEWAY_FILE = 'src/gateways/store.ts';
const GATEWAY_OPTIONS: unknown[] = [{ airlockDirs: ['src/gateways'] }];

const lines = (...rows: readonly string[]): string => rows.join('\n');

const BEHAVIOURS = {
  'FR-01': 'an exported function that calls the fail of its context declares a Result or an op',
  'FR-02': 'an exported function that declares a Result, a promise of a Result or an op is fine',
  'FR-03': 'a function that only panics is fine',
  'FR-04': 'an exported function that holds an airlock result declares a Result unless it unwraps',
  'FR-05': 'an exported function that calls a function declared to return a Result declares one',
  'FR-06': 'a function that is not exported is not judged outside an airlock file',
  'FR-07': 'the public methods of an exported class are judged',
  'FR-08': 'a call inside a nested function is not a call of the exported function',
  'FR-09': 'a local type alias of a Result is followed',
  'FR-10':
    'every function of an airlock file declares a Result, an op or an airlock, exported or not',
  'FR-11': 'a one-line wrapper in an airlock file is reported',
  'FR-12':
    'a function that maps the input, the output or the failure is allowed in an airlock file',
  'FR-13': 'a wrapper gets the wrapper message, not the return type message',
  'FR-14': 'the airlock file parts do not judge a file outside a border folder',
  'FR-15': 'airlockDirs adds border folders to the detected one',
  'FR-16': 'a function of a file that is not exported and is not in a border folder is not judged',
  'FR-17': 'a forwarder of unwrap in an airlock file is reported as a wrapper',
} as const;

type Behaviour = keyof typeof BEHAVIOURS;

const title = (id: Behaviour, validity: string, filename: string, code: string): string =>
  `[${id}] ${BEHAVIOURS[id]} (${validity}), ${filename}: ${code.split('\n').slice(0, 2).join(' ')}`;

const allowed = (id: Behaviour, code: string, filename = FILE): ValidCase => ({
  name: title(id, 'valid', filename, code),
  filename,
  code,
});

const reported = (
  id: Behaviour,
  code: string,
  errors: InvalidCase['errors'],
  filename = FILE,
): InvalidCase => ({
  name: title(id, 'invalid', filename, code),
  filename,
  code,
  errors,
});

const notResult = (fn: string, reason: string) => report('fallibleNotResult', { fn, reason });
const failReason = 'it calls `fail`';
const airlockReason = 'it holds the result of an airlock';
const callReason = (name: string): string => `it calls \`${name}\`, which returns a \`Result\``;
const inBorder = (fn: string) => report('airlockNotResult', { fn });
const wrapper = (fn: string, callee: string) => report('airlockWrapper', { fn, callee });

const SYNC_CALL = "airlockSync(() => JSON.parse(text), () => 'bad')";

const valid: readonly ValidCase[] = [
  allowed(
    'FR-02',
    lines(
      TYPES,
      "export function a({ fail }: { fail: (e: string) => never }, n: number): Result<number, string> { return n > 0 ? fail('no') : fail('no'); }",
    ),
  ),
  allowed(
    'FR-02',
    lines(
      CORE,
      TYPES,
      `export async function a(text: string): Promise<Result<unknown, string>> { return ${SYNC_CALL}; }`,
    ),
  ),
  allowed(
    'FR-02',
    lines(
      CORE,
      TYPES,
      `export const a = (text: string): SyncResult<unknown, string> => ${SYNC_CALL};`,
    ),
  ),
  allowed(
    'FR-02',
    lines(
      TYPES,
      'export function a(ctx: { fail: (e: string) => never }): Op<number, string> { return ctx.fail("no"); }',
    ),
  ),
  allowed(
    'FR-03',
    lines(
      CORE,
      "export function a(n: number): number { return n > 0 ? n : panic(new Error('bad')); }",
    ),
  ),
  allowed('FR-03', 'export function a(n: number): number { return n + 1; }'),
  allowed(
    'FR-04',
    lines(CORE, `export function a(text: string): unknown { return unwrap(${SYNC_CALL}); }`),
  ),
  allowed(
    'FR-04',
    lines(
      CORE,
      'export function a(text: string): unknown {',
      `  const parsed = ${SYNC_CALL};`,
      "  return parsed.kind === 'ok' ? parsed.value : undefined;",
      '}',
    ),
  ),
  allowed(
    'FR-05',
    lines(
      TYPES,
      "function load(): Result<number, string> { return { kind: 'ok', value: 1 }; }",
      'export function a(): number { const r = load(); return r.kind === "ok" ? r.value : 0; }',
    ),
  ),
  allowed(
    'FR-06',
    lines(
      CORE,
      `function a(text: string): unknown { return ${SYNC_CALL}; }`,
      'export const b = 1;',
    ),
  ),
  allowed(
    'FR-08',
    lines(
      CORE,
      `export function a(texts: readonly string[]): unknown { return texts.map((text) => ${SYNC_CALL}); }`,
    ),
  ),
  allowed(
    'FR-09',
    lines(
      CORE,
      TYPES,
      'type Parsed<T> = Result<T, string>;',
      `export function a(text: string): Parsed<unknown> { return ${SYNC_CALL}; }`,
    ),
  ),
  allowed(
    'FR-10',
    lines(
      CORE,
      TYPES,
      `const parse = (text: string): SyncResult<unknown, string> => ${SYNC_CALL};`,
      'export async function read(path: string): Promise<Result<string, string>> { return ok(path.trim()); }',
      'export const use = (): Op<number, string> => async () => ok(1);',
      'export const none = 1;',
    ),
    BORDER_FILE,
  ),
  allowed(
    'FR-12',
    lines(
      TYPES,
      'declare function inner(a: string, b: number): Result<string, string>;',
      'export const swapped = (b: number, a: string): Result<string, string> => inner(a, b);',
      'export const extra = (a: string): Result<string, string> => inner(a, 1);',
      'export const mapped = (a: string): Result<string, string> => inner(a.trim(), 1);',
      'export const fewer = (a: string, b: number): Result<string, string> => inner(a, b + 1);',
    ),
    BORDER_FILE,
  ),
  allowed(
    'FR-12',
    lines(
      TYPES,
      'declare function inner(a: string): Result<string, string>;',
      'export const output = (a: string): Result<string, string> => mapOutput(inner(a));',
      'declare function mapOutput(r: Result<string, string>): Result<string, string>;',
      'export const block = (a: string): Result<string, string> => { const r = inner(a); return r; };',
    ),
    BORDER_FILE,
  ),
  allowed(
    'FR-10',
    lines(
      CORE,
      "import type { Airlock } from '@better-effect/core';",
      'export const failing = (label: string): Airlock<string> => airlock({ classify: () => label });',
    ),
    BORDER_FILE,
  ),
  allowed(
    'FR-14',
    lines(
      'declare function inner(a: string): number;',
      'export const x = (a: string) => inner(a);',
    ),
    FILE,
  ),
  allowed(
    'FR-15',
    lines(CORE, `const a = (text: string): unknown => ${SYNC_CALL};`),
    BORDER_FILE.replace('airlocks', 'other'),
  ),
  {
    ...allowed(
      'FR-15',
      'export const a = (): Result<void, string> => ok(undefined);',
      GATEWAY_FILE,
    ),
    options: GATEWAY_OPTIONS,
  },
  allowed('FR-16', 'const a = (): void => undefined;\nexport const b = 1;'),
];

const invalid: readonly InvalidCase[] = [
  reported(
    'FR-01',
    "export function a({ fail }: { fail: (e: string) => never }, n: number): number { return n > 0 ? 1 : fail('no'); }",
    [notResult('a', failReason)],
  ),
  reported(
    'FR-01',
    "export const a = (ctx: { fail: (e: string) => never }): number => ctx.fail('no');",
    [notResult('a', failReason)],
  ),
  reported(
    'FR-04',
    lines(CORE, `export function a(text: string): unknown { return ${SYNC_CALL}; }`),
    [notResult('a', airlockReason)],
  ),
  reported(
    'FR-04',
    lines(
      CORE,
      "const door = airlock({ classify: () => 'bad' });",
      'export function a(text: string) { return door(async () => text); }',
    ),
    [notResult('a', airlockReason)],
  ),
  reported(
    'FR-04',
    lines(
      CORE,
      "export function a(text: string) { return airlock({ classify: () => 'bad' })(async () => text); }",
    ),
    [notResult('a', airlockReason)],
  ),
  reported(
    'FR-05',
    lines(
      TYPES,
      "function load(): Result<number, string> { return { kind: 'ok', value: 1 }; }",
      'export function a(): unknown { return load(); }',
    ),
    [notResult('a', callReason('load'))],
  ),
  reported(
    'FR-05',
    lines(
      TYPES,
      "export const load = async (): Promise<Result<number, string>> => ({ kind: 'ok', value: 1 });",
      'export async function a(): Promise<number> { await load(); return 1; }',
    ),
    [notResult('a', callReason('load'))],
  ),
  reported(
    'FR-07',
    lines(
      CORE,
      `export class Reader { read(text: string): unknown { return ${SYNC_CALL}; } private skip(text: string): unknown { return ${SYNC_CALL}; } }`,
    ),
    [notResult('read', airlockReason)],
  ),
  reported(
    'FR-09',
    lines(
      CORE,
      'type Parsed = string;',
      `export function a(text: string): Parsed { return ${SYNC_CALL}; }`,
    ),
    [notResult('a', airlockReason)],
  ),
  reported(
    'FR-10',
    lines(
      CORE,
      TYPES,
      'const helper = (n: number) => n + 1;',
      'export function read(path: string): string { return path; }',
      'export const size = (path: string): number => path.length;',
    ),
    [inBorder('helper'), inBorder('read'), inBorder('size')],
    BORDER_FILE,
  ),
  reported(
    'FR-10',
    lines(
      CORE,
      TYPES,
      'export class Store { get(key: string): string { return key; } put(key: string): Result<string, string> { return ok(key.trim()); } }',
    ),
    [inBorder('get')],
    BORDER_FILE,
  ),
  reported(
    'FR-11',
    lines(
      TYPES,
      'declare function pgGetUser(id: string): Result<string, string>;',
      'export const getUser = (id: string) => pgGetUser(id);',
    ),
    [wrapper('getUser', 'pgGetUser')],
    BORDER_FILE,
  ),
  reported(
    'FR-11',
    lines(
      TYPES,
      'declare const db: { find: (id: string, flag: boolean) => Result<string, string> };',
      'export function find(id: string, flag: boolean): Result<string, string> { return db.find(id, flag); }',
    ),
    [wrapper('find', 'db.find')],
    BORDER_FILE,
  ),
  reported(
    'FR-11',
    lines(
      TYPES,
      'declare function send(...parts: string[]): Promise<Result<void, string>>;',
      'export const post = async (...parts: string[]): Promise<Result<void, string>> => await send(...parts);',
    ),
    [wrapper('post', 'send')],
    BORDER_FILE,
  ),
  reported(
    'FR-11',
    lines(
      TYPES,
      'declare function tick(): Result<number, string>;',
      'export const now = (): Result<number, string> => { return tick(); };',
    ),
    [wrapper('now', 'tick')],
    BORDER_FILE,
  ),
  reported(
    'FR-13',
    lines(
      'declare function inner(a: string): number;',
      'export const x = (a: string) => inner(a);',
    ),
    [wrapper('x', 'inner')],
    BORDER_FILE,
  ),
  reported(
    'FR-15',
    lines(CORE, `const a = (text: string): unknown => ${SYNC_CALL};`),
    [inBorder('a')],
    GATEWAY_FILE,
  ),
  {
    ...reported(
      'FR-17',
      lines(
        CORE,
        'export function valueOrThrow(result: never): unknown { return unwrap(result); }',
      ),
      [wrapper('valueOrThrow', 'unwrap')],
      BORDER_FILE,
    ),
    name: `[FR-17][regression] ${BEHAVIOURS['FR-17']} (invalid)`,
  },
].map((entry) =>
  entry.filename === GATEWAY_FILE ? { ...entry, options: GATEWAY_OPTIONS } : entry,
);

runRuleCases(
  'fallible-returns-result',
  fallibleReturnsResultRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);
