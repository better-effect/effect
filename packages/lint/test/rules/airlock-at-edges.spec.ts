/*
Feature: lint/airlock-at-edges (packages/lint, src/rules/airlock-at-edges.ts)

  `airlock` turns throwing third-party code into typed failures, so it belongs on the border of a package (DL-196).
  This rule is for our repository only: catalogue letter I, preset `internal`, never a user preset.
  Report: message id `airlockOutsideEdge`, data `{ borders }` = the border folders joined by ", ", on the whole call. No fix.
  Identity: the callee, once type syntax is removed, stands for `airlock` when it is a value import named `airlock`
  (renamed or not) from `@better-effect/core`, `@better-effect/kernel` or a relative specifier that names a module of
  the option `airlockModules`; the member `airlock` of a namespace import of such a module; or a `const` alias of
  either, also one destructured from the namespace. Names are resolved through scopes.
  Where a call is allowed: the file, with "." and ".." resolved, lies below the project root and below a folder of the
  option `borderDirs` (default `src/airlocks` and `packages/*\/src/airlocks`) or `allowDirs` (default none), counted
  from that root. Test files get no exemption of their own.
  Not judged: a reference that is never called, `let` and `var` aliases, `.call` and `.apply`, `airlock` passed as an
  argument, a re-export through another module and a dynamic import.

  Background:
    Given the rule `airlock-at-edges` is enabled at severity error
    And CORE is the line `import { airlock } from '@better-effect/core';`
    And CALL is the line `export const readStore = airlock(async (key: string) => key, { classify: () => 'defect' });`
    And a position is line:column of the report
    And a scenario with a source gives the same result in ESLint (typescript-eslint parser) and in oxlint, unless it
    names ESLint

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-01] a call outside a border folder is reported (invalid)
    Given the file `src/memo.ts` with CORE and CALL
    When the rule runs with no options
    Then there is one finding at 2:26 whose data `borders` is `src/airlocks, packages/*\/src/airlocks`

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-02] a call in a border folder and a call of what it exports are fine (valid)
    Given the files `src/airlocks/store.ts` and `packages/cache/src/airlocks/http/fetch.ts` with CORE and CALL
    And the file `src/memo.ts` with these lines:
      """ts
      import { readStore } from './airlocks/store.ts';
      export const value = readStore('key');
      """
    When the rule runs
    Then there is no finding

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-03] a call in an allowed folder is fine (valid)
    Given the option `allowDirs: ['packages/kernel']`
    And the file `packages/kernel/src/memo.ts` with `import { airlock } from '@better-effect/kernel';` and CALL
    When the rule runs
    Then there is no finding

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-04] a path that only looks like a border folder is reported (invalid)
    Given CORE and CALL in `packages/kernel-tools/src/x.ts` with the option `allowDirs: ['packages/kernel']`
    And in `src/airlocks.ts`
    And in `packages/cache/test/airlocks/example.spec.ts`
    And in `packages/cache/test/fixtures/packages/kernel/src/example.ts` with the same `allowDirs`
    And in `src/airlocks/../memo.ts`
    When the rule runs
    Then each has one finding at 2:26

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-05] a renamed import is followed (invalid)
    Given the file `src/memo.ts` with these lines:
      """ts
      import { airlock as lock } from '@better-effect/core';
      export const guarded = lock({ classify: () => 'defect' })(async () => 1);
      """
    When the rule runs
    Then there is one finding at 2:24

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-06] the member of a namespace import is followed, written with a dot or a key (invalid)
    Given the file `src/memo.ts` with these lines:
      """ts
      import * as be from '@better-effect/core';
      export const viaDot = be.airlock(async () => 1, { classify: () => 'defect' });
      export const viaKey = be['airlock'](async () => 1, { classify: () => 'defect' });
      """
    When the rule runs
    Then there are findings at 2:23 and 3:23

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-07] the kernel's airlock is judged too (invalid)
    Given the file `src/memo.ts` with `import { airlock } from '@better-effect/kernel';` and CALL
    When the rule runs with no options
    Then there is one finding at 2:26

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-08] another airlock is not judged (valid)
    Given in `src/memo.ts` each of: a local `function airlock` that is called; `airlock` imported from `other-lib`
    and called; CORE with a parameter named `airlock` that is called; `import type { airlock }` used only in
    `typeof airlock`; the call `op()(async () => 1)`
    And in `packages/cache/src/memo.ts` CALL with `airlock` imported from `./airlock.ts`, and from
    `../../core/src/other.ts`
    When the rule runs
    Then there is no finding

  @rule:airlock-at-edges @fix:none @DL-196 @DL-194
  Scenario: [AA-09] a test file gets no exemption (invalid)
    Given the file `test/memo.spec.ts` with CORE and CALL
    When the rule runs
    Then there is one finding at 2:26

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-10] a call inside a function is reported (invalid)
    Given the file `src/memo.ts` with these lines:
      """ts
      import { airlock } from '@better-effect/core';
      export function make(): unknown {
        return airlock(async () => 1, { classify: () => 'defect' });
      }
      """
    When the rule runs
    Then there is one finding at 3:10

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-11] the border folders are an option (invalid)
    Given the option `borderDirs: ['src/gateways']`
    When the rule runs on CORE and CALL in `src/gateways/store.ts` and in `src/airlocks/store.ts`
    Then the first has no finding
    And the second has one finding whose data `borders` is `src/gateways`

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-12] ESLint validates the options (exceptional)
    Given the rule is loaded by ESLint
    When it gets no options, or `{ borderDirs: ['x'], allowDirs: ['packages/kernel'], airlockModules: ['a'] }`
    Then there is no configuration error
    And `{ borderDirs: 3 }` and `{ airlockModules: 'a' }` give an error that holds "should be array"
    And `{ borderDirs: [] }` gives an error that holds "should NOT have fewer than 1 items"
    And `{ allowDirs: [''] }` gives an error that holds "should NOT be shorter than 1 characters"
    And `{ edgeDirs: ['x'] }` gives an error that holds "should NOT have additional properties"

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-13] the real airlock imported by a relative path is judged (invalid)
    Given CALL with `airlock` imported from `../src/airlock.ts`, from `../src/index.ts` and from `../src` in
    `packages/core/test/memo.spec.ts`
    And from `./airlock.js` in `packages/core/src/memo.ts`
    When the rule runs
    Then each has one finding at 2:26
    And these lines in `packages/core/test/memo.spec.ts` have one finding at 2:18:
      """ts
      import * as be from '../src/index.ts';
      export const y = be.airlock({});
      """

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-14] const aliases are followed (invalid)
    Given the file `src/memo.ts` with these lines:
      """ts
      import { airlock } from '@better-effect/core';
      const lock = airlock;
      export const y = lock({});
      """
    When the rule runs
    Then there is one finding at 3:18
    And these lines have one finding at 5:18:
      """ts
      import * as be from '@better-effect/core';
      const core = be;
      const { airlock: lock } = core;
      const again = lock as typeof lock;
      export const y = again({});
      """

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-15] an optional call is a call (invalid)
    Given the file `src/memo.ts` with CORE and the line `export const y = airlock?.({});`
    When the rule runs
    Then there is one finding at 2:18

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-16] what is not a call of airlock is not judged (valid)
    Given in `src/memo.ts` each of: CORE with `export const lock = airlock;` and `export const list = [airlock];`;
    CORE with `let lock = airlock;` and `export const y = lock({});`; CORE with
    `export const f = (): unknown => { const lock = (x: number) => x; return lock(1); };`; `const a: any = a;` with
    `export const y = a();`; the namespace import of core with `const { op: lock } = be;` and `export const y = lock();`
    When the rule runs
    Then there is no finding

  @rule:airlock-at-edges @fix:none @DL-196
  Scenario: [AA-17] a project on a Windows drive is judged in ESLint (invalid)
    Given an ESLint linter whose working folder is `C:\repo` and the option `allowDirs: ['packages/kernel']`
    When it lints the source of AA-07
    Then `C:\repo\packages\kernel\src\x.ts` has no message
    And `C:\repo\packages\cache\src\x.ts` and `C:\repo\packages\kernel\..\cache\x.ts` each have one
    `airlockOutsideEdge`

The text above is the feature file verbatim; only the comment terminator inside a path pattern is written `*\/`.
Unit tests are generated from this BDD description.
*/

import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { airlockAtEdgesRule } from '../../src/rules/airlock-at-edges.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { optionsError } from '../support/options.ts';

const NAME = 'airlock-at-edges';
const MESSAGE_ID = 'airlockOutsideEdge';
const CORE = "import { airlock } from '@better-effect/core';";
const NAMESPACE = "import * as be from '@better-effect/core';";
const CALL =
  "export const readStore = airlock(async (key: string) => key, { classify: () => 'defect' });";
const FILE = 'src/memo.ts';
const KERNEL_OPTIONS: unknown[] = [{ allowDirs: ['packages/kernel'] }];
const GATEWAY_OPTIONS: unknown[] = [{ borderDirs: ['src/gateways'] }];

const lines = (...rows: readonly string[]): string => rows.join('\n');
const source = lines(CORE, CALL);
const callFrom = (specifier: string): string =>
  lines(`import { airlock } from '${specifier}';`, CALL);
const hit = (line: number, column: number) => reportAt(MESSAGE_ID, line, column);

const allowed = (tag: string, filename: string, code: string): ValidCase => ({
  name: `[${tag}] valid, ${filename}: ${code.split('\n').slice(0, 2).join(' ')}`,
  filename,
  code,
});

const reported = (
  tag: string,
  filename: string,
  code: string,
  errors: InvalidCase['errors'],
): InvalidCase => ({
  name: `[${tag}] invalid, ${filename}: ${code.split('\n').slice(0, 2).join(' ')}`,
  filename,
  code,
  errors,
});

const valid: readonly ValidCase[] = [
  allowed('AA-02', 'src/airlocks/store.ts', source),
  allowed('AA-02', 'packages/cache/src/airlocks/http/fetch.ts', source),
  allowed(
    'AA-02',
    FILE,
    lines(
      "import { readStore } from './airlocks/store.ts';",
      "export const value = readStore('key');",
    ),
  ),
  {
    ...allowed('AA-03', 'packages/kernel/src/memo.ts', callFrom('@better-effect/kernel')),
    options: KERNEL_OPTIONS,
  },
  allowed(
    'AA-08',
    FILE,
    lines(
      'function airlock(x: number): number {',
      '  return x;',
      '}',
      'export const y = airlock(1);',
    ),
  ),
  allowed(
    'AA-08',
    FILE,
    lines("import { airlock } from 'other-lib';", 'export const y = airlock(1);'),
  ),
  allowed(
    'AA-08',
    FILE,
    lines(CORE, 'export const f = (airlock: (n: number) => number): number => airlock(1);'),
  ),
  allowed(
    'AA-08',
    FILE,
    lines(
      "import type { airlock } from '@better-effect/core';",
      'declare const f: typeof airlock;',
      'export const y = f;',
    ),
  ),
  allowed(
    'AA-08',
    FILE,
    lines("import { op } from '@better-effect/core';", 'export const y = op()(async () => 1);'),
  ),
  allowed('AA-08', 'packages/cache/src/memo.ts', callFrom('./airlock.ts')),
  allowed('AA-08', 'packages/cache/src/memo.ts', callFrom('../../core/src/other.ts')),
  { ...allowed('AA-11', 'src/gateways/store.ts', source), options: GATEWAY_OPTIONS },
  allowed(
    'AA-16',
    FILE,
    lines(CORE, 'export const lock = airlock;', 'export const list = [airlock];'),
  ),
  allowed('AA-16', FILE, lines(CORE, 'let lock = airlock;', 'export const y = lock({});')),
  allowed(
    'AA-16',
    FILE,
    lines(
      CORE,
      'export const f = (): unknown => { const lock = (x: number) => x; return lock(1); };',
    ),
  ),
  allowed('AA-16', FILE, lines('const a: any = a;', 'export const y = a();')),
  allowed('AA-16', FILE, lines(NAMESPACE, 'const { op: lock } = be;', 'export const y = lock();')),
];

const invalid: readonly InvalidCase[] = [
  reported('AA-01', FILE, source, [
    reportAt(MESSAGE_ID, 2, 26, { borders: 'src/airlocks, packages/*/src/airlocks' }),
  ]),
  {
    ...reported('AA-04', 'packages/kernel-tools/src/x.ts', source, [hit(2, 26)]),
    options: KERNEL_OPTIONS,
  },
  reported('AA-04', 'src/airlocks.ts', source, [hit(2, 26)]),
  reported('AA-04', 'packages/cache/test/airlocks/example.spec.ts', source, [hit(2, 26)]),
  {
    ...reported('AA-04', 'packages/cache/test/fixtures/packages/kernel/src/example.ts', source, [
      hit(2, 26),
    ]),
    options: KERNEL_OPTIONS,
  },
  reported('AA-04', 'src/airlocks/../memo.ts', source, [hit(2, 26)]),
  reported(
    'AA-05',
    FILE,
    lines(
      "import { airlock as lock } from '@better-effect/core';",
      "export const guarded = lock({ classify: () => 'defect' })(async () => 1);",
    ),
    [hit(2, 24)],
  ),
  reported(
    'AA-06',
    FILE,
    lines(
      NAMESPACE,
      "export const viaDot = be.airlock(async () => 1, { classify: () => 'defect' });",
      "export const viaKey = be['airlock'](async () => 1, { classify: () => 'defect' });",
    ),
    [hit(2, 23), hit(3, 23)],
  ),
  reported('AA-07', FILE, callFrom('@better-effect/kernel'), [hit(2, 26)]),
  reported('AA-09', 'test/memo.spec.ts', source, [hit(2, 26)]),
  reported(
    'AA-10',
    FILE,
    lines(
      CORE,
      'export function make(): unknown {',
      "  return airlock(async () => 1, { classify: () => 'defect' });",
      '}',
    ),
    [hit(3, 10)],
  ),
  {
    ...reported('AA-11', 'src/airlocks/store.ts', source, [
      { messageId: MESSAGE_ID, data: { borders: 'src/gateways' } },
    ]),
    options: GATEWAY_OPTIONS,
  },
  reported('AA-13', 'packages/core/test/memo.spec.ts', callFrom('../src/airlock.ts'), [hit(2, 26)]),
  reported('AA-13', 'packages/core/test/memo.spec.ts', callFrom('../src/index.ts'), [hit(2, 26)]),
  reported('AA-13', 'packages/core/test/memo.spec.ts', callFrom('../src'), [hit(2, 26)]),
  reported('AA-13', 'packages/core/src/memo.ts', callFrom('./airlock.js'), [hit(2, 26)]),
  reported(
    'AA-13',
    'packages/core/test/memo.spec.ts',
    lines("import * as be from '../src/index.ts';", 'export const y = be.airlock({});'),
    [hit(2, 18)],
  ),
  reported('AA-14', FILE, lines(CORE, 'const lock = airlock;', 'export const y = lock({});'), [
    hit(3, 18),
  ]),
  reported(
    'AA-14',
    FILE,
    lines(
      NAMESPACE,
      'const core = be;',
      'const { airlock: lock } = core;',
      'const again = lock as typeof lock;',
      'export const y = again({});',
    ),
    [hit(5, 18)],
  ),
  reported('AA-15', FILE, lines(CORE, 'export const y = airlock?.({});'), [hit(2, 18)]),
];

runRuleCases(NAME, airlockAtEdgesRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

/** The message ids ESLint reports for the source of AA-07 in a project at `C:\repo` that allows the kernel. */
function onDrive(filename: string): readonly (string | undefined)[] {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-drive' },
    rules: { [NAME]: airlockAtEdgesRule },
  });
  const rules = plugin.rules as unknown as Record<string, Rule.RuleModule>;
  const messages = new Linter({ cwd: 'C:\\repo' }).verify(
    callFrom('@better-effect/kernel'),
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { h: { rules } },
        rules: { [`h/${NAME}`]: ['error', ...KERNEL_OPTIONS] },
      },
    ],
    filename,
  );
  return messages.map((message) => message.messageId);
}

describe(`${NAME} options and drives`, () => {
  it('[AA-12] ESLint validates the options (exceptional)', () => {
    const errorOf = (options: readonly unknown[]): string | undefined =>
      optionsError(NAME, airlockAtEdgesRule, options);
    expect(errorOf([])).toBeUndefined();
    expect(
      errorOf([{ borderDirs: ['x'], allowDirs: ['packages/kernel'], airlockModules: ['a'] }]),
    ).toBeUndefined();
    expect(errorOf([{ borderDirs: 3 }])).toContain('should be array');
    expect(errorOf([{ airlockModules: 'a' }])).toContain('should be array');
    expect(errorOf([{ borderDirs: [] }])).toContain('should NOT have fewer than 1 items');
    expect(errorOf([{ allowDirs: [''] }])).toContain('should NOT be shorter than 1 characters');
    expect(errorOf([{ edgeDirs: ['x'] }])).toContain('should NOT have additional properties');
  });

  it('[AA-17] a project on a Windows drive is judged in ESLint (invalid)', () => {
    expect(onDrive('C:\\repo\\packages\\kernel\\src\\x.ts')).toEqual([]);
    expect(onDrive('C:\\repo\\packages\\cache\\src\\x.ts')).toEqual([MESSAGE_ID]);
    expect(onDrive('C:\\repo\\packages\\kernel\\..\\cache\\x.ts')).toEqual([MESSAGE_ID]);
  });
});
