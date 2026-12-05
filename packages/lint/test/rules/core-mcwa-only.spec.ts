import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { coreMcwaOnlyRule } from '../../src/rules/core-mcwa-only.ts';
import { MCWA_EDITION, MCWA_GLOBALS } from '../../src/rules/core-mcwa-only/mcwa-globals.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'core-mcwa-only';
const lines = (...rows: string[]): string => rows.join('\n');

/** One expected report; `covering` is the text the feature says the report starts at. */
interface Hit {
  readonly report: ExpectedReport;
  readonly covering: string;
}

interface HitSuggestion {
  readonly messageId: string;
  readonly output: string;
  readonly data?: Record<string, unknown>;
}

function at(
  messageId: string,
  line: number,
  column: number,
  covering: string,
  data?: Record<string, unknown>,
  suggestion?: HitSuggestion,
): Hit {
  return {
    covering,
    report: {
      messageId,
      line,
      column,
      ...(data === undefined ? {} : { data }),
      ...(suggestion === undefined ? {} : { suggestions: [suggestion] }),
    },
  };
}

function invalid1(
  title: string,
  code: string,
  hits: readonly Hit[],
  output: string | null,
  extra: { options?: unknown[]; filename?: string } = {},
): InvalidCase {
  const rows = code.split('\n');
  for (const hit of hits) {
    const { line, column } = hit.report;
    const row = rows[(line ?? 1) - 1] ?? '';
    if (!row.startsWith(hit.covering, (column ?? 1) - 1))
      throw new Error(
        `bad position ${String(line)}:${String(column)} "${hit.covering}" in ${title}`,
      );
  }
  return {
    name: `[${NAME}] ${title}`,
    code,
    errors: hits.map((hit) => hit.report),
    output,
    ...(extra.options === undefined ? {} : { options: extra.options }),
    ...(extra.filename === undefined ? {} : { filename: extra.filename }),
  };
}

const valid: ValidCase[] = [
  {
    name: '[core-mcwa-only] valid, language built-ins and Minimum Common Web API globals',
    code: lines(
      'export const controller = new AbortController();',
      'export const timer = setTimeout(() => {}, 1);',
      'queueMicrotask(() => {});',
      'export const copy = structuredClone({ a: 1 });',
      "export const bytes = new TextEncoder().encode('a');",
      'export const id = crypto.randomUUID();',
      'export const now = performance.now();',
      'export const when = Date.now();',
      'export const total = Promise.all([Promise.resolve(Math.max(1, 2))]);',
      'export const dispose = Symbol.asyncDispose;',
      'export const same = globalThis === globalThis;',
      "export const url = new URL('https://example.test');",
      'console.log(JSON.stringify(new Map([[1, 2]])));',
    ),
  },
  {
    name: '[core-mcwa-only] valid, a local binding shadows a non-MCWA name',
    code: lines(
      'let process = 1;',
      'process++;',
      'export const value = process;',
      'export function make(Buffer: number): number {',
      '  return Buffer + 1;',
      '}',
    ),
  },
  {
    name: '[core-mcwa-only] valid, property keys and member names are not references',
    code: lines(
      'declare const holder: { process: number; Buffer: number };',
      'export const a = { process: 1, global: 2 };',
      'export const b = holder.process + holder.Buffer;',
      'export class Box {',
      '  window = 1;',
      '  require(): number {',
      '    return this.window;',
      '  }',
      '}',
    ),
  },
  {
    name: '[core-mcwa-only] valid, type-only imports and type positions are ignored',
    code: lines(
      "import type { EventEmitter } from 'node:events';",
      "import { type Stats } from 'node:fs';",
      'export type Handle = NodeJS.Timeout;',
      'export type Proc = typeof process;',
      'export type Emitter = EventEmitter;',
      'export type Info = Stats;',
    ),
  },
  {
    name: '[core-mcwa-only] valid, a package that only starts like a built-in name is not a Node module',
    code: lines(
      "import { pathToRegexp } from 'path-to-regexp';",
      "import extra from 'fs-extra';",
      'export const all2 = [pathToRegexp, extra];',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    '`process` is reported as a non-MCWA global',
    lines("export const home = process.env['HOME'];"),
    [at('nonMcwaGlobal', 1, 21, 'process', { name: 'process' })],
    null,
    {},
  ),
  invalid1(
    'several Node and browser globals are each reported on their own reference',
    lines(
      'setImmediate(() => {});',
      'export const bytes = Buffer.alloc(1);',
      "export const lib = require('x');",
      'export const dir = __dirname;',
      'export const root = global;',
      'export const view = window;',
    ),
    [
      at('nonMcwaGlobal', 1, 1, 'setImmediate', { name: 'setImmediate' }),
      at('nonMcwaGlobal', 2, 22, 'Buffer', { name: 'Buffer' }),
      at('nonMcwaGlobal', 3, 20, 'require', { name: 'require' }),
      at('nonMcwaGlobal', 4, 20, '__dirname', { name: '__dirname' }),
      at('nonMcwaGlobal', 5, 21, 'global', { name: 'global' }),
      at('nonMcwaGlobal', 6, 21, 'window', { name: 'window' }),
    ],
    null,
    {},
  ),
  invalid1(
    'a second reference of the same global is reported again',
    lines('export const a = process.pid;', 'export const b = process.platform;'),
    [
      at('nonMcwaGlobal', 1, 18, 'process', { name: 'process' }),
      at('nonMcwaGlobal', 2, 18, 'process', { name: 'process' }),
    ],
    null,
    {},
  ),
  invalid1(
    'imports of `node:` modules and bare Node built-ins are reported on the specifier',
    lines(
      "import { readFile } from 'node:fs/promises';",
      "import fs from 'fs';",
      "import { setTimeout as wait } from 'timers/promises';",
      'export const all = [readFile, fs, wait];',
    ),
    [
      at('nonMcwaImport', 1, 26, "'node:fs/promises'", { source: 'node:fs/promises' }),
      at('nonMcwaImport', 2, 16, "'fs'", { source: 'fs' }),
      at('nonMcwaImport', 3, 36, "'timers/promises'", { source: 'timers/promises' }),
    ],
    null,
    {},
  ),
  invalid1(
    're-exports and dynamic imports of Node modules are reported',
    lines("export { join } from 'node:path';", "export const loadOs = () => import('os');"),
    [
      at('nonMcwaImport', 1, 22, "'node:path'", { source: 'node:path' }),
      at('nonMcwaImport', 2, 36, "'os'", { source: 'os' }),
    ],
    null,
    {},
  ),
  invalid1(
    'a `typeof` probe is allowed, the use after it is reported',
    lines(
      "export const hasProcess = typeof process !== 'undefined';",
      "export const env = typeof process !== 'undefined' ? process.env : {};",
    ),
    [at('nonMcwaGlobal', 2, 53, 'process.env', { name: 'process' })],
    null,
    {},
  ),
  invalid1(
    'the option `allow` adds a global to the allow-list',
    lines('export const bytes2 = Buffer.alloc(1);', 'setImmediate(() => {});'),
    [at('nonMcwaGlobal', 2, 1, 'setImmediate', { name: 'setImmediate' })],
    null,
    { options: [{ allow: ['Buffer'] }] },
  ),
  invalid1(
    'without the option the same `Buffer` use is reported',
    lines("export const bytes3 = Buffer.from('a');"),
    [at('nonMcwaGlobal', 1, 23, 'Buffer', { name: 'Buffer' })],
    null,
    {},
  ),
  invalid1(
    'same diagnostics in every host',
    lines("import { cpus } from 'node:os';", 'export const cores = [cpus, process.arch];'),
    [
      at('nonMcwaImport', 1, 22, "'node:os'", { source: 'node:os' }),
      at('nonMcwaGlobal', 2, 29, 'process', { name: 'process' }),
    ],
    null,
    {},
  ),
];

runRuleCases(NAME, coreMcwaOnlyRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('core-mcwa-only options', () => {
  it('[core-mcwa-only] invalid options are configuration errors', () => {
    for (const accepted of [{}, { allow: ['Buffer'] }]) {
      expect(acceptsOptions(NAME, coreMcwaOnlyRule, [accepted])).toBe(true);
    }
    const rejections: readonly unknown[] = [{ allow: 'Buffer' }, { allow: [1] }, { unknown: [] }];
    for (const rejected of rejections) {
      expect(acceptsOptions(NAME, coreMcwaOnlyRule, [rejected])).toBe(false);
    }
  });
});

describe('core-mcwa-only allow-list data', () => {
  it('[core-mcwa-only] the allow-list data file carries its edition stamp and the names the contract promises', () => {
    expect(MCWA_EDITION).toMatch(/ECMA-429/);
    expect(MCWA_EDITION).toMatch(/edition/i);
    for (const name of [
      'AbortController',
      'AbortSignal',
      'setTimeout',
      'queueMicrotask',
      'structuredClone',
      'TextEncoder',
      'crypto',
      'performance',
      'fetch',
      'ReadableStream',
      'Promise',
      'globalThis',
    ]) {
      expect(MCWA_GLOBALS).toContain(name);
    }
    for (const name of [
      'process',
      'Buffer',
      'setImmediate',
      'require',
      '__dirname',
      '__filename',
      'global',
      'window',
      'document',
    ]) {
      expect(MCWA_GLOBALS).not.toContain(name);
    }
  });
});
