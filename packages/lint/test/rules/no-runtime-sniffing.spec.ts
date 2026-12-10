import { describe, expect, it } from '@rstest/core';
import { noRuntimeSniffingRule } from '../../src/rules/no-runtime-sniffing.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { FILE, NAME } from '../support/no-runtime-sniffing.ts';
import { acceptsOptions } from '../support/options.ts';

const valid: readonly ValidCase[] = [
  {
    name: `[${NAME}] valid, feature tests, source bindings and optional access are not reported`,
    filename: FILE,
    code: [
      '/* global process */',
      "export const probe = typeof Uint8Array.fromBase64 === 'function';",
      'export const cores = navigator.hardwareConcurrency;',
      "export const mode = process.env['NODE_ENV'];",
      'export function own(process: { versions: string }): string {',
      '  return process.versions;',
      '}',
      'declare const Bun: { version: string };',
      'export const bundled = Bun.version;',
      "export const spelled = 'navigator.userAgent'; // navigator.userAgent",
      'export const probes = [process?.versions, navigator?.userAgent];',
    ].join('\n'),
  },
  {
    name: `[${NAME}] exceptional: a type query reads nothing at run time`,
    filename: FILE,
    code: ['type Versions = typeof process.versions;', 'export type { Versions };'].join('\n'),
  },
  {
    name: `[${NAME}] [regression] optional access of the sniffed member and other keys are not reported`,
    filename: FILE,
    code: [
      "export const probes = [globalThis.process?.versions, self.navigator?.['userAgent']];",
      "export const others = [globalThis['constructor'], globalThis.versions, globalThis.process.env];",
      'const { ...all } = process;',
      'const { env } = process;',
      'export { all, env };',
    ].join('\n'),
  },
  {
    name: `[${NAME}] pattern targets only write`,
    filename: FILE,
    code: [
      'declare const source: Record<string, unknown>;',
      'declare const fallback: never;',
      '({ versions: process.versions } = source);',
      '[process.version] = source;',
      '({ release: globalThis.process.release } = source);',
      '({ versions: process.versions = fallback } = source);',
      '[process.version = fallback] = source;',
      '[...process.versions] = source;',
      '({ ...process.release } = source);',
    ].join('\n'),
  },
  {
    name: `[${NAME}] [regression] aliases, variable keys, nested patterns and source bindings are not judged`,
    filename: FILE,
    code: [
      'const proc = process;',
      'export const aliased = proc.versions;',
      'declare const key: string;',
      'export const keyed = process[key];',
      'const { process: { versions: deep } } = globalThis;',
      'export { deep };',
      'export function own(globalThis: { process: { versions: string } }): string {',
      '  return globalThis.process.versions;',
      '}',
      'declare const self: { navigator: { userAgent: string } };',
      'export const agent = self.navigator.userAgent;',
    ].join('\n'),
  },
  {
    name: `[${NAME}] [regression] deleting the member behind an optional holder link only writes`,
    filename: FILE,
    code: ['delete globalThis?.process.versions;', 'delete (globalThis?.process.release);'].join(
      '\n',
    ),
  },
];

const READS: readonly (readonly [number, string])[] = [
  [3, 'process.versions'],
  [4, 'process.version'],
  [5, 'process.release'],
  [6, 'navigator.userAgent'],
  [7, 'navigator.userAgentData'],
  [8, 'Deno.version'],
  [9, 'Bun.version'],
  [10, 'process.versions'],
  [13, 'process.version'],
  [15, 'process.release'],
];

const HOLDER_READS: readonly string[] = [
  'process.versions',
  'navigator.userAgent',
  'process.version',
  'process.release',
  'process.versions',
  'Bun.version',
];

const invalid: readonly InvalidCase[] = [
  {
    name: `[${NAME}] every read of a runtime name or version on the real global is reported`,
    filename: FILE,
    code: [
      '/* global navigator */',
      'export const facts = [',
      '  process.versions.node,',
      '  process.version,',
      '  process.release.name,',
      '  navigator.userAgent,',
      '  navigator.userAgentData,',
      '  Deno.version.deno,',
      '  Bun.version,',
      '  process.versions?.node,',
      '];',
      'export function touch(): void {',
      "  process.version += '';",
      '  process.versions = {};',
      '  process.release++;',
      '  for (process.version of []) {}',
      '  delete process.release;',
      '}',
    ].join('\n'),
    errors: READS.map(([line, name]) => reportAt('runtimeSniffing', line, 3, { name })),
    output: null,
  },
  {
    name: `[${NAME}] reads through a holder or with a literal key are reported`,
    filename: FILE,
    code: [
      'export const facts = [',
      '  globalThis.process.versions?.node,',
      "  self.navigator['userAgent'],",
      "  globalThis['process'].version,",
      '  globalThis?.process.release,',
      "  process['versions'],",
      '  Bun[`version`],',
      '];',
    ].join('\n'),
    errors: HOLDER_READS.map((name, index) => reportAt('runtimeSniffing', index + 2, 3, { name })),
    output: null,
  },
  {
    name: `[${NAME}] destructured sniffed keys are reported on the property`,
    filename: FILE,
    code: [
      'const { versions } = process;',
      'const { versions: own, release } = globalThis.process;',
      "const { ['userAgent']: agent } = self.navigator;",
      'let found: unknown;',
      '({ version: found } = Bun);',
      'export const later = versions;',
    ].join('\n'),
    errors: [
      reportAt('runtimeSniffing', 1, 9, { name: 'process.versions' }),
      reportAt('runtimeSniffing', 2, 9, { name: 'process.versions' }),
      reportAt('runtimeSniffing', 2, 24, { name: 'process.release' }),
      reportAt('runtimeSniffing', 3, 9, { name: 'navigator.userAgent' }),
      reportAt('runtimeSniffing', 5, 4, { name: 'Bun.version' }),
    ],
    output: null,
  },
  {
    name: `[${NAME}] [regression] a destructured sniffed key written as a quoted name is reported`,
    filename: FILE,
    code: ["const { 'versions': quoted } = process;", 'export const later = quoted;'].join('\n'),
    errors: [reportAt('runtimeSniffing', 1, 9, { name: 'process.versions' })],
    output: null,
  },
  {
    name: `[${NAME}] [regression] reads inside a pattern are reported`,
    filename: FILE,
    code: [
      'declare const source: Record<string, unknown>;',
      'let own: unknown;',
      'let first: unknown;',
      'let key: unknown;',
      '({ versions: own = process.versions } = source);',
      '[first = process.version] = source;',
      '({ [process.version]: key } = source);',
    ].join('\n'),
    errors: [
      reportAt('runtimeSniffing', 5, 20, { name: 'process.versions' }),
      reportAt('runtimeSniffing', 6, 10, { name: 'process.version' }),
      reportAt('runtimeSniffing', 7, 5, { name: 'process.version' }),
    ],
    output: null,
  },
  {
    name: `[${NAME}] [regression] reads behind an optional holder link are reported`,
    filename: FILE,
    code: [
      'const { versions } = globalThis?.process;',
      'export const grouped = (globalThis?.process).release;',
      'delete globalThis?.process.versions.node;',
      'export { versions };',
    ].join('\n'),
    errors: [
      reportAt('runtimeSniffing', 1, 9, { name: 'process.versions' }),
      reportAt('runtimeSniffing', 2, 24, { name: 'process.release' }),
      reportAt('runtimeSniffing', 3, 8, { name: 'process.versions' }),
    ],
    output: null,
  },
];

runRuleCases(
  'no-runtime-sniffing',
  noRuntimeSniffingRule,
  { valid, invalid },
  {
    hosts: ['eslint', 'oxlint'],
  },
);

describe('no-runtime-sniffing options', () => {
  it(`[${NAME}] the rule takes no options`, () => {
    expect(acceptsOptions(NAME, noRuntimeSniffingRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noRuntimeSniffingRule, [{ allow: [] }])).toBe(false);
  });
});
