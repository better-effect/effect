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

const valid: readonly ValidCase[] = [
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

  it('[NLC-06] [regression] the list of platform calls is frozen and holds each call (valid)', () => {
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
