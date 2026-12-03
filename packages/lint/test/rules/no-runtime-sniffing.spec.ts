/*
Feature: lint/no-runtime-sniffing (packages/lint, src/rules/no-runtime-sniffing.ts)

  Our libraries find out what a platform offers by looking for the feature, not by asking which runtime they are on.
  This rule is the named check of G8 PC-011. It is for our repository only: catalogue letter I, preset `internal`, never a user preset.
  Report: message id `runtimeSniffing`, data `{ name }` = the global and the member joined by a dot, on the member expression. No fix.
  Text: "`{{name}}` reads the name or version of the runtime, so the code depends on which runtime runs it instead of on what the runtime can do. Fix: check for the feature itself, for example `typeof Uint8Array.fromBase64 === 'function'`, or import the entry point that provides it"
  Judged: a dotted read (not computed, not optional on the global) of `process.version`, `process.versions`, `process.release`, `navigator.userAgent`, `navigator.userAgentData`, `Deno.version` and `Bun.version`. A compound assignment and an update read the value, so they count.
  The real global: a name that resolves to nothing, or to a global variable with no definition in the source (a library type, a configured global). Any binding of the source (parameter, local, module-level `declare const`) is not the global.
  Not judged: write-only uses (the target of a plain `=`, the target of a `for…of` or `for…in` head, the operand of `delete`), optional access on the global (owner decision Q89.5), other members such as `process.env` or `navigator.hardwareConcurrency`, strings, comments and type queries.
  Indirect forms (holders, computed keys, destructuring) are not judged here (#613).

  Background:
    Given the rule `no-runtime-sniffing` is enabled at severity error
    And the file under lint is `src/sample.ts`
    And the rule has no options
    And a scenario with a source gives the same result in ESLint (typescript-eslint parser) and in oxlint

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: every read of a runtime name or version on the real global is reported
    Given line 1 of the source is a block comment that declares the global `navigator` (`global navigator`)
    And lines 2 to 18 are:
      """ts
      export const facts = [
        process.versions.node,
        process.version,
        process.release.name,
        navigator.userAgent,
        navigator.userAgentData,
        Deno.version.deno,
        Bun.version,
        process.versions?.node,
      ];
      export function touch(): void {
        process.version += '';
        process.versions = {};
        process.release++;
        for (process.version of []) {}
        delete process.release;
      }
      """
    When the rule runs
    Then it reports `runtimeSniffing` exactly ten times, each at column 3
    And lines 3 to 9 name `process.versions`, `process.version`, `process.release`, `navigator.userAgent`, `navigator.userAgentData`, `Deno.version` and `Bun.version`
    And line 10 names `process.versions`: an optional link after the member does not make the read of the member optional
    And line 13 names `process.version` (a compound assignment) and line 15 names `process.release` (an update)
    And lines 14, 16 and 17 are not reported, because they only write
    And lines 6 and 7 are reported although the comment makes `navigator` a resolved global with no definition in the source

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: valid, feature tests, source bindings and optional access are not reported
    Given a block comment that declares the global `process` (`global process`)
    And a presence test `typeof Uint8Array.fromBase64 === 'function'`, `navigator.hardwareConcurrency` and `process.env['NODE_ENV']`
    And a function whose parameter is named `process` and that returns `process.versions`
    And a module-level `declare const Bun: { version: string };` with a read of `Bun.version`
    And a string and a comment that spell `navigator.userAgent`
    And at module level `export const probes = [process?.versions, navigator?.userAgent];`, which is feature detection (owner decision Q89.5)
    Then nothing is reported

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: exceptional: a type query reads nothing at run time
    Given `type Versions = typeof process.versions;` and `export type { Versions };`
    Then nothing is reported

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: the rule takes no options
    When ESLint loads the rule with no option
    Then it accepts the configuration
    And when ESLint loads it with `{ allow: [] }`, it rejects the configuration

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { noRuntimeSniffingRule } from '../../src/rules/no-runtime-sniffing.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';

const NAME = 'no-runtime-sniffing';
const FILE = 'src/sample.ts';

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
];

/** The line and the sniffed member of each expected report; every one starts at column 3. */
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
];

runRuleCases(NAME, noRuntimeSniffingRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-runtime-sniffing options', () => {
  it(`[${NAME}] the rule takes no options`, () => {
    expect(acceptsOptions(NAME, noRuntimeSniffingRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noRuntimeSniffingRule, [{ allow: [] }])).toBe(false);
  });
});
