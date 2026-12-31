import { cwd } from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import {
  THROWING_PLATFORM_CALLS,
  airlockNeedsLibraryCallRule,
} from '../../src/rules/airlock-needs-library-call.ts';
import { eslintRuleOf, runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { makeProjects, removeProjects } from '../support/airlock-projects.ts';
import { textsOf } from '../support/catalogue-constants.ts';

const MESSAGE_ID = 'noLibraryCall';
const FILE = 'src/airlocks/x.ts';
const GATEWAY_FILE = 'src/gateways/x.ts';
const PLAIN = 'export const a = 1;';
const IN_DOOR =
  "import { airlock } from '@better-effect/kernel'; export const a = (f: () => number) => airlock(f);";
const GATEWAY_OPTIONS: unknown[] = [{ airlockDirs: ['src/gateways'] }];

const projects = makeProjects();

afterAll(() => {
  removeProjects(projects);
});

const VALID: readonly string[] = [
  "import { readFileSync } from 'node:fs'; export const a = readFileSync;",
  "import { promises } from 'node:fs'; export const a = promises;",
  "import { pipe } from 'effect'; export const a = pipe;",
  "import ts from 'typescript'; export const a = ts;",
  "import 'zod';",
  "import {} from 'zod';",
  "import { type A, b } from 'zod'; export const a: A = b;",
  "export const a = async () => import('zod/mini');",
  "export const a = JSON.parse('1');",
  "export const a = JSON?.['parse']('1');",
  "export const a = JSON.parse(JSON.parse('1'));",
  "export class A { b() { return [() => ({ c: JSON.parse('1') })]; } }",
  "export const a = (JSON.parse as (x: string) => unknown)('1');",
  "export const a = JSON!.parse!('1');",
  "export const a = (JSON satisfies object).parse('1');",
  "export const a = void JSON.parse('1');",
  "export const a = new RegExp('a');",
  "export const a = new URL('https://a.b');",
  "export const a = new/**/URL('https://a.b');",
  'export const a = structuredClone(1);',
  "export const a = atob('a');",
  "export const a = decodeURI('a');",
  "export const a = decodeURIComponent('a');",
  "export const a = globalThis.fetch('/a');",
  "export const a = fetch('/a');",
  'export const a = crypto.randomUUID();',
  "export const a = crypto.subtle.digest('SHA-1', new Uint8Array());",
  "export const a = crypto['subtle']['digest']('SHA-1', new Uint8Array());",
  "import { unwrap } from '@better-effect/core'; import { parse } from '../parse.ts'; export const a = (text: string) => unwrap(parse(text));",
  "import * as kernel from '@better-effect/kernel'; export const a = () => kernel.unwrap(kernel.ok(1));",
  "import { unwrap as open } from '@better-effect/core'; export const a = open(1);",
  "import { unwrap } from '@better-effect/core'; const open = unwrap; export const a = open(1);",
  "import { unwrap } from '@better-effect/core'; export const a = unwrap!(unwrap?.(1));",
  "import { unwrap } from '@better-effect/core'; export const a = (unwrap as (x: number) => number)(1);",
];

const INVALID: readonly string[] = [
  "import { op } from '@better-effect/kernel'; export const a = op;",
  "import { b } from '../b.ts'; export const a = b;",
  "import { b } from './b.ts'; export const a = b;",
  "import { b } from '.'; export const a = b;",
  "import { b } from '..'; export const a = b;",
  "import { b } from '#b'; export const a = b;",
  "import { b } from '~/b'; export const a = b;",
  "import { b } from '@/b'; export const a = b;",
  "import type { Stats } from 'node:fs'; export type A = Stats;",
  "import { type Stats } from 'node:fs'; export type A = Stats;",
  "export { readFileSync } from 'node:fs';",
  "export const a = async () => import('../b.ts');",
  'export const a = async (file: string) => import(file);',
  "const JSON = { parse: (x: string) => x }; export const a = JSON.parse('1');",
  'export const a = () => { { var fetch = () => 1; } return fetch(); };',
  "enum URL { A } export const a = new URL('a');",
  "namespace JSON { export const parse = (x: string) => x; } export const a = JSON.parse('1');",
  'export const a = JSON.stringify(1);',
  "export const a = ['1'].map(JSON.parse);",
  "const parse = JSON.parse; export const a = parse('1');",
  "const { parse } = JSON; export const a = parse('1');",
  "export const a = RegExp('a');",
  'export const a = new fetch();',
  'export const a = typeof fetch;',
  'globalThis.fetch = () => 1;',
  'export const a = crypto.subtle;',
  'export const a = (fetch: () => number) => fetch();',
  'export type A = typeof JSON.parse;',
  'export type A = ReturnType<typeof fetch>;',
  'export interface A extends URL {}',
  "export type A = typeof import('node:fs');",
  'export const a = "JSON.parse(1)"; // unwrap(1)',
  "import { unwrap } from '@better-effect/core'; export const a = unwrap;",
  "import { unwrap } from '@better-effect/core'; export type A = typeof unwrap;",
  "export { unwrap } from '@better-effect/core';",
  "import { unwrap } from '@better-effect/core/x'; export const a = unwrap(1);",
  "import { unwrap } from '../b.ts'; export const a = unwrap(1);",
  'const unwrap = (x: number) => x; export const a = unwrap(1);',
  "import { unwrap } from '@better-effect/core'; export const a = (unwrap: () => number) => unwrap();",
  IN_DOOR,
  "import { airlockSync } from '@better-effect/kernel'; export const a = (f: () => number) => airlockSync(f);",
  '',
  '// only a comment',
];

const INDEXED_DB_CALLS: readonly (readonly [string, string])[] = [
  ['[NLC-5758-1] the global factory opens a database (valid)', "indexedDB.open('db');"],
  [
    '[NLC-5758-2] the global holder supplies the factory (valid)',
    "globalThis.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-3] a parameter supplies the factory (valid)',
    "export const a = (host: Host) => host.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-4] the store captures its host across callbacks (valid)',
    "import { airlockSync } from '@better-effect/kernel'; export function store(port: Host) { return airlockSync(() => { const opened = async () => port.indexedDB.open(DATABASE, VERSION); return opened; }, classify); }",
  ],
  [
    '[NLC-5758-5] a literal computed key selects the factory (valid)',
    "export const a = (port: Host) => port['indexedDB']['open']('db');",
  ],
  [
    '[NLC-5758-6] optional calls preserve the parameter binding (valid)',
    "export const a = (port?: Host) => port?.indexedDB?.open?.('db');",
  ],
  [
    '[NLC-5758-7] wrappers preserve the host, factory and method (valid)',
    "export const a = (port: Host) => (((port as Host)!.indexedDB satisfies IDBFactory)!.open!)('db');",
  ],
  [
    '[NLC-5758-8] one IDB method suffices in a mixed file (valid)',
    "export const a = (port: Host) => [port.fetch(), port.indexedDB.deleteDatabase('db')];",
  ],
  [
    '[NLC-5758-9] a comment separates the holder and member (valid)',
    "void self/**/['indexedDB'].open('db');",
  ],
  [
    '[NLC-5758-10] a nested and repeated method call qualifies (valid)',
    "export const a = (h: Host) => [h.indexedDB.cmp(h.indexedDB.open('db'), 1), h.indexedDB.open('b')];",
  ],
  [
    '[NLC-5758-11] a static template key selects the factory (valid)',
    "export const a = (port: Host) => port[`indexedDB`].open('db');",
  ],
  [
    '[NLC-5758-42] a default value keeps the parameter injectable (valid)',
    "export const a = (host: Host = globalThis) => host.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-43] a destructured host with a default stays a parameter (valid)',
    "export const a = ({ host = globalThis }: Deps) => host.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-44] a write to an inner namesake leaves the parameter alone (valid)',
    "export function a(host: Host) { { let host = 1; host = 2; } return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-45] a write to another member keeps the injected factory (valid)',
    "export function a(host: Host) { host.label = 'x'; return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-46] a constructor parameter property supplies the factory (valid)',
    "export class A { constructor(private host: Host) { host.indexedDB.open('db'); } }",
  ],
];

const INDEXED_DB_NEAR_MISSES: readonly (readonly [string, string])[] = [
  [
    '[NLC-5758-12] [regression] reports reading the factory (invalid)',
    'export const a = (host: Host) => host.indexedDB;',
  ],
  [
    '[NLC-5758-13] [regression] reports calling a local imitation (invalid)',
    "const host = { indexedDB: { open: () => 1 } }; host.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-14] [regression] reports a const hiding the outer parameter (invalid)',
    "export function a(host: Host) { return () => { const host = fake; return host.indexedDB.open('db'); }; }",
  ],
  [
    '[NLC-5758-15] [regression] reports a hoisted var hiding the outer parameter (invalid)',
    "export function a(host: Host) { return function b() { { var host = fake; } return host.indexedDB.open('db'); }; }",
  ],
  [
    '[NLC-5758-16] [regression] reports a parameter hiding the global factory (invalid)',
    "export const a = (indexedDB: IDBFactory) => indexedDB.open('db');",
  ],
  [
    '[NLC-5758-17] [regression] reports a local factory hiding the global (invalid)',
    "const indexedDB = fake; indexedDB.open('db');",
  ],
  [
    '[NLC-5758-18] [regression] reports an enum hiding the global (invalid)',
    "enum indexedDB { A } indexedDB.open('db');",
  ],
  [
    '[NLC-5758-19] [regression] reports a namespace hiding the global (invalid)',
    "namespace indexedDB { export const open = () => 1; } indexedDB.open('db');",
  ],
  ['[NLC-5758-20] [regression] reports an unbound host (invalid)', "host.indexedDB.open('db');"],
  [
    '[NLC-5758-21] [regression] reports a dynamic factory key (invalid)',
    "export const a = (host: Host, key: string) => host[key].open('db');",
  ],
  [
    '[NLC-5758-22] [regression] reports a different injected API (invalid)',
    'export const a = (host: Host) => host.crypto.randomUUID();',
  ],
  [
    '[NLC-5758-23] [regression] reports passing a method as a value (invalid)',
    'export const a = (host: Host) => use(host.indexedDB.open);',
  ],
  [
    '[NLC-5758-24] [regression] reports calling the factory itself (invalid)',
    'export const a = (host: Host) => host.indexedDB();',
  ],
  [
    '[NLC-5758-25] [regression] reports constructing a member (invalid)',
    'export const a = (host: Host) => new host.indexedDB.open();',
  ],
  [
    '[NLC-5758-26] [regression] reports calling through a local alias (invalid)',
    "export function a(host: Host) { const db = host.indexedDB; return db.open('db'); }",
  ],
  [
    '[NLC-5758-27] [regression] reports calling a destructured parameter (invalid)',
    "export const a = ({ indexedDB }: Host) => indexedDB.open('db');",
  ],
  [
    '[NLC-5758-28] [regression] reports calling an alias of the method (invalid)',
    "export function a(host: Host) { const open = host.indexedDB.open; return open('db'); }",
  ],
  [
    '[NLC-5758-29] [regression] reports the key appearing only in text (invalid)',
    "export const a = \"host.indexedDB.open('db')\"; // host.indexedDB.open('db')",
  ],
  [
    '[NLC-5758-30] [regression] reports a type query and heritage clauses (invalid)',
    'export type A = typeof indexedDB.open | null; interface B extends IDBFactory {} class C implements B {}',
  ],
  [
    '[NLC-5758-31] [regression] reports assignment to the method (invalid)',
    'export const a = (host: Host) => { host.indexedDB.open = fake; };',
  ],
  [
    '[NLC-5758-32] [regression] reports a typeof operand (invalid)',
    'export const a = (host: Host) => typeof host.indexedDB.open;',
  ],
  [
    '[NLC-5758-33] [regression] reports an empty key (invalid)',
    "export const a = (host: Host) => host[''].open('db');",
  ],
  [
    '[NLC-5758-34] [regression] reports a numeric key (invalid)',
    "export const a = (host: Host) => host[0].open('db');",
  ],
  [
    '[NLC-5758-35] [regression] reports a re-export of a local binding (invalid)',
    "import { indexedDB as db } from './fake.ts'; export { db }; db.open('db');",
  ],
  [
    '[NLC-5758-36] [regression] reports a local namespace import (invalid)',
    "import * as host from './fake.ts'; host.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-37] [regression] reports an unrelated call with the same final property (invalid)',
    'export const a = (host: Host) => host.other.indexedDB();',
  ],
  [
    '[NLC-5758-38] [regression] reports an object literal receiver (invalid)',
    "({ indexedDB: fake }).indexedDB.open('db');",
  ],
  [
    '[NLC-5758-39] [regression] reports a read of the global holder (invalid)',
    'globalThis.indexedDB.open;',
  ],
  [
    '[NLC-5758-40] [regression] reports a factory property on an unrelated nested object (invalid)',
    "export const a = (host: Host) => host.local.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-47] [regression] reports a var that redeclares the parameter (invalid)',
    "export function a(host: Host) { var host = { indexedDB: { open: () => 1 } }; return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-48] [regression] reports a var in a nested block that redeclares the parameter (invalid)',
    "export function a(host: Host) { { var host = { indexedDB: { open: () => 1 } }; } return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-49] [regression] reports a parameter assigned a local object (invalid)',
    "export function a(host: Host) { host = { indexedDB: { open: () => 1 } }; return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-50] [regression] reports a parameter written by destructuring (invalid)',
    "export function a(host: Host) { ({ host } = fake); return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-51] [regression] reports a parameter reused as a loop target (invalid)',
    "export function a(host: Host) { for (host of fakes) host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-52] [regression] reports a parameter written by a logical assignment (invalid)',
    "export function a(host?: Host) { host ??= fake; return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-53] [regression] reports a parameter written in an inner function (invalid)',
    "export function a(host: Host) { const swap = () => { host = fake; }; swap(); return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-54] [regression] reports a defaulted parameter that is assigned later (invalid)',
    "export function a(host: Host = globalThis) { host = fake; return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-55] [regression] reports a replaced factory member (invalid)',
    "export function a(host: Host) { host.indexedDB = { open: () => 1 }; return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-56] [regression] reports a factory replaced through a wrapper and a quoted key (invalid)',
    "export function a(host: Host) { (host as Fake)['indexedDB'] = fake; return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-57] [regression] reports a factory replaced by destructuring (invalid)',
    "export function a(host: Host) { [host.indexedDB] = fakes; return host.indexedDB.open('db'); }",
  ],
];

const valid: readonly ValidCase[] = [
  ...INDEXED_DB_CALLS.map(([name, code]) => ({ name, filename: FILE, code })),
  ...VALID.map((code) => ({
    name: `[NLC-01] a border file with a library call, a platform call or an out door passes (valid): ${code}`,
    filename: FILE,
    code,
  })),
  ...[PLAIN, IN_DOOR].map((code) => ({
    name: `[NLC-02] a file outside the border is not judged, a door there is left to the rules of the doors (valid): ${code}`,
    filename: 'src/x.ts',
    code,
  })),
  ...(['broken', 'unreadable'] as const).map((project) => ({
    name: `[NLC-03] the detected border is not judged while the configuration is unreadable (exceptional), ${project}`,
    filename: projects.at(project, FILE),
    code: PLAIN,
  })),
];

const invalid: readonly InvalidCase[] = [
  ...INDEXED_DB_NEAR_MISSES.map(([name, code]) => ({
    name,
    filename: FILE,
    code,
    errors: [{ messageId: MESSAGE_ID, data: { borders: 'src/airlocks' } }],
  })),
  ...INVALID.map((code) => ({
    name: `[NLC-04] a border file with no library call, platform call or out door is reported (invalid): ${code === '' ? 'an empty file' : code}`,
    filename: FILE,
    code,
    errors: [{ messageId: MESSAGE_ID, data: { borders: 'src/airlocks' } }],
  })),
  {
    name: '[NLC-05] a folder in airlockDirs is a border (invalid)',
    filename: GATEWAY_FILE,
    code: PLAIN,
    options: GATEWAY_OPTIONS,
    errors: [{ messageId: MESSAGE_ID, data: { borders: 'src/airlocks, src/gateways' } }],
  },
  {
    name: '[NLC-05] an empty airlockDirs keeps the detected border (invalid)',
    filename: FILE,
    code: PLAIN,
    options: [{ airlockDirs: [] }],
    errors: [{ messageId: MESSAGE_ID, data: { borders: 'src/airlocks' } }],
  },
];

function messagesAt(
  code: string,
  workingFolder: string,
  filename: string,
  options: readonly unknown[],
): Linter.LintMessage[] {
  const rule = eslintRuleOf('airlock-needs-library-call', airlockNeedsLibraryCallRule);
  return new Linter({ cwd: workingFolder }).verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { h: { rules: { 'airlock-needs-library-call': rule } } },
        rules: { 'h/airlock-needs-library-call': ['error', ...options] },
      },
    ],
    filename,
  );
}

function idsAt(workingFolder: string, filename: string): readonly (string | undefined)[] {
  const messages = messagesAt(PLAIN, workingFolder, filename, GATEWAY_OPTIONS);
  return messages.map((message) => message.messageId);
}

describe('airlock-needs-library-call options, list and message', () => {
  it('[NLC-03] only the airlockDirs folders are judged while the configuration is unreadable (exceptional)', () => {
    for (const project of ['broken', 'unreadable'] as const) {
      const folder = projects.at(project);
      expect(idsAt(folder, projects.at(project, GATEWAY_FILE)), project).toStrictEqual([
        MESSAGE_ID,
      ]);
      expect(idsAt(folder, projects.at(project, FILE)), project).toStrictEqual([]);
    }
  });

  it('[NLC-04] the report is on the first statement of the file (invalid)', () => {
    const messages = messagesAt('export const a = 1;\nexport const b = 2;', cwd(), FILE, []);
    expect(
      messages.map(({ messageId, line, column, endLine, endColumn }) => ({
        messageId,
        line,
        column,
        endLine,
        endColumn,
      })),
    ).toStrictEqual([{ messageId: MESSAGE_ID, line: 1, column: 1, endLine: 1, endColumn: 20 }]);
  });

  it('[NLC-06] the list of platform calls is frozen and holds each call (valid)', () => {
    expect(Object.isFrozen(THROWING_PLATFORM_CALLS)).toBe(true);
    expect(THROWING_PLATFORM_CALLS).toStrictEqual([
      'JSON.parse',
      'new RegExp',
      'new URL',
      'structuredClone',
      'atob',
      'decodeURI',
      'decodeURIComponent',
      'fetch',
      'crypto.*',
      'indexedDB.*',
    ]);
  });

  it('[NLC-08] the message has its exact problem and fix, and both name the out door (valid)', () => {
    expect(textsOf('airlock-needs-library-call')).toStrictEqual([
      'This file is in a border folder (`{{borders}}`) but wraps no library or platform call and has no out door (`unwrap(...)`), so it only uses the privileges of the folder',
      'move the code out of `{{borders}}` into the module that uses it; a border file imports a library, and a platform call such as `JSON.parse` and an out door that calls `unwrap(...)` also count',
    ]);
  });
});

runRuleCases(
  'airlock-needs-library-call',
  airlockNeedsLibraryCallRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);
