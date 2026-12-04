/*
Feature: lint/no-runtime-sniffing (packages/lint, src/rules/no-runtime-sniffing.ts)

  Our libraries find out what a platform offers by looking for the feature, not by asking which runtime they are on.
  This rule is the named check of G8 PC-011. It is for our repository only: catalogue letter I, preset `internal`, never a user preset.
  Report: message id `runtimeSniffing`, data `{ name }` = the global and the member joined by a dot, on the member expression. No fix.
  Text: "`{{name}}` reads the name or version of the runtime, so the code depends on which runtime runs it instead of on what the runtime can do. Fix: check for the feature itself, for example `typeof Uint8Array.fromBase64 === 'function'`, or import the entry point that provides it"
  Judged: a read of `process.version`, `process.versions`, `process.release`, `navigator.userAgent`, `navigator.userAgentData`, `Deno.version` or `Bun.version`, written with a dot or with a literal key (a string, or a template without placeholders). A compound assignment and an update read the value, so they count. The global may be reached through a holder, `globalThis` or `self` (`globalThis.process.versions`). An object destructuring straight from the global, or from the global behind a holder, reads each sniffed key it names. Only an optional access of the sniffed member itself is a feature test; an optional link before it (on the holder) or after it does not change that.
  The real global: a name that resolves to nothing, or to a global variable that no source declaration binds as a value (a library type, a configured global). At the top level of the file, in a script or in a module, a source `interface`, a type alias or a namespace that holds only types is erased and leaves the real global. A namespace holds only types when every statement of its body is an interface, a type alias, a namespace that holds only types, an `export` of one of those, or an `export type { … }`; an empty body counts too. Every other statement, also a `const enum` or an import alias, is a value. Any value binding of the source (parameter, local, `var`, module-level `declare const`) is not the global.
  Not judged: write-only uses (the target of a plain `=`, the target of a `for…of` or `for…in` head, the operand of `delete`, and a target inside a pattern: the value of an object pattern property, an array pattern element or the rest of either, also behind a default or `...`), while the right side of a default and a computed key inside a pattern are reads; optional access of the sniffed member (owner decision Q89.5); other members such as `process.env` or `navigator.hardwareConcurrency`; a rest element of a destructuring; strings, comments and type queries.
  Limits, because the rule reads syntax only: an alias of a global, a key held in a variable and a nested pattern from a holder are not judged. A type-only namespace inside another namespace is not judged, so nothing is reported for it. A dotted namespace name (`namespace self.inner`) is not looked into, so the read counts as the real global whatever its body holds (#899).
  Report location: the member expression of the sniffed member, which starts at the holder when there is one; for a destructuring, the property of the pattern. `name` is the global and the member, without the holder.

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

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: reads through a holder or with a literal key are reported
    Given the source:
      """ts
      export const facts = [
        globalThis.process.versions?.node,
        self.navigator['userAgent'],
        globalThis['process'].version,
        globalThis?.process.release,
        process['versions'],
        Bun[`version`],
      ];
      """
    When the rule runs
    Then it reports `runtimeSniffing` once on each of lines 2 to 7, at column 3
    And they name `process.versions`, `navigator.userAgent`, `process.version`, `process.release`, `process.versions` and `Bun.version`

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: destructured sniffed keys are reported on the property
    Given the source:
      """ts
      const { versions } = process;
      const { versions: own, release } = globalThis.process;
      const { ['userAgent']: agent } = self.navigator;
      let found: unknown;
      ({ version: found } = Bun);
      export const later = versions;
      """
    When the rule runs
    Then it reports `runtimeSniffing` at 1:9 naming `process.versions`, at 2:9 naming `process.versions`, at 2:24 naming `process.release`, at 3:9 naming `navigator.userAgent` and at 5:4 naming `Bun.version`
    And the later read of the local binding on line 6 is not reported

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: [regression] optional access of the sniffed member and other keys are not reported
    Given the source:
      """ts
      export const probes = [globalThis.process?.versions, self.navigator?.['userAgent']];
      export const others = [globalThis['constructor'], globalThis.versions, globalThis.process.env];
      const { ...all } = process;
      const { env } = process;
      export { all, env };
      """
    Then nothing is reported and nothing throws

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: pattern targets only write
    Given the source:
      """ts
      declare const source: Record<string, unknown>;
      declare const fallback: never;
      ({ versions: process.versions } = source);
      [process.version] = source;
      ({ release: globalThis.process.release } = source);
      ({ versions: process.versions = fallback } = source);
      [process.version = fallback] = source;
      [...process.versions] = source;
      ({ ...process.release } = source);
      """
    Then nothing is reported

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: [regression] reads inside a pattern are reported
    Given the source:
      """ts
      declare const source: Record<string, unknown>;
      let own: unknown;
      let first: unknown;
      let key: unknown;
      ({ versions: own = process.versions } = source);
      [first = process.version] = source;
      ({ [process.version]: key } = source);
      """
    When the rule runs
    Then it reports `runtimeSniffing` at 5:20 naming `process.versions`, at 6:10 naming `process.version` and at 7:5 naming `process.version`

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: [regression] aliases, variable keys, nested patterns and source bindings are not judged
    Given the source:
      """ts
      const proc = process;
      export const aliased = proc.versions;
      declare const key: string;
      export const keyed = process[key];
      const { process: { versions: deep } } = globalThis;
      export { deep };
      export function own(globalThis: { process: { versions: string } }): string {
        return globalThis.process.versions;
      }
      declare const self: { navigator: { userAgent: string } };
      export const agent = self.navigator.userAgent;
      """
    Then nothing is reported

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: in a script, a source declaration that only declares a type leaves the real global
    Given the file is linted as a script, not as a module
    And line 1 of each source is a block comment that declares the global named on line 3 (`global self`, `global self`, `global process`)
    And lines 2 and 3 of the three sources are:
      """ts
      interface self { name: string }
      const agent = self.navigator.userAgent;
      """
      """ts
      type self = string;
      const agent = self.navigator.userAgent;
      """
      """ts
      interface process { name: string }
      const found = process.versions;
      """
    When the rule runs on each
    Then each reports `runtimeSniffing` exactly once, on line 3
    And the first two name `navigator.userAgent` at column 15, and the third names `process.versions` at column 15

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: [regression] in a script, a source declaration that binds a value is not the real global
    Given the file is linted as a script, not as a module
    And line 1 of each source is a block comment that declares the global `self` (`global self`)
    And the lines after it in the three sources are:
      """ts
      function read(): string {
        const self = { navigator: { userAgent: '' } };
        return self.navigator.userAgent;
      }
      """
      """ts
      declare var self: { navigator: { userAgent: string } };
      const agent = self.navigator.userAgent;
      """
      """ts
      interface self { name: string }
      var self: self;
      const agent = self.navigator.userAgent;
      """
    When the rule runs on each
    Then nothing is reported

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: [regression] deleting the member behind an optional holder link only writes
    Given the source:
      """ts
      delete globalThis?.process.versions;
      delete (globalThis?.process.release);
      """
    Then nothing is reported

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: [regression] reads behind an optional holder link are reported
    Given the source:
      """ts
      const { versions } = globalThis?.process;
      export const grouped = (globalThis?.process).release;
      delete globalThis?.process.versions.node;
      export { versions };
      """
    When the rule runs
    Then it reports `runtimeSniffing` at 1:9 naming `process.versions`, at 2:24 naming `process.release` and at 3:8 naming `process.versions`

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: in a script, a namespace that holds only types leaves the real global
    Given the file is linted as a script, not as a module
    And line 1 of each source is a block comment that declares the global named on line 3 (`global self`, and `global process` for the last source)
    And line 2 of the seven sources is, in turn:
      """ts
      declare namespace self { interface Named {} }
      declare namespace self {}
      namespace self { export type Named = string }
      declare namespace self { namespace inner { interface Named {} } }
      declare namespace self { interface Named {} export type { Named } }
      interface self { name: string } declare namespace self { type Extra = string }
      declare namespace process { interface Named {} }
      """
    And line 3 of the first six is `const agent = self.navigator.userAgent;` and of the last `const found = process.versions;`
    When the rule runs on each
    Then each reports `runtimeSniffing` exactly once, at 3:15
    And the first six name `navigator.userAgent` and the last names `process.versions`

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: in a module, a namespace that holds only types leaves the real global
    Given line 1 of each source is a block comment that declares the global `self` (`global self`)
    And line 2 of the six sources is, in turn:
      """ts
      declare namespace self { interface Named {} }
      declare namespace self {}
      namespace self { export type Named = string }
      declare namespace self { namespace inner { interface Named {} } }
      declare namespace self { interface Named {} export type { Named } }
      interface self { name: string } declare namespace self { type Extra = string }
      """
    And line 3 of each is `export const agent = self.navigator.userAgent;`
    When the rule runs on each
    Then each reports `runtimeSniffing` exactly once, at 3:22, naming `navigator.userAgent`

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: [regression] a namespace that holds a value is not the real global
    Given line 1 of each source is a block comment that declares the global `self` (`global self`)
    And line 2 of the five sources is, in turn:
      """ts
      declare namespace self { const navigator: { userAgent: string } }
      namespace self { export const navigator = { userAgent: "" } }
      declare namespace self { namespace inner { const size: number } }
      declare namespace self { export import navigator = Other.navigator }
      declare namespace self { interface Named {} } declare var self: { navigator: { userAgent: string } };
      """
    And line 3 of each is `const agent = self.navigator.userAgent;` in a script, and `export const agent = self.navigator.userAgent;` in a module
    When the rule runs on each, as a script and as a module
    Then nothing is reported

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: [regression] a type-only namespace inside another namespace is not judged
    Given line 1 of the source is a block comment that declares the global `self` (`global self`)
    And lines 2 to 4, linted as a script and as a module, are:
      """ts
      namespace outer { namespace self { type Named = string }
        const agent = self.navigator.userAgent;
      }
      """
    When the rule runs
    Then nothing is reported and nothing throws

  @rule:no-runtime-sniffing @fix:none @PC-011
  Scenario: [regression] a dotted namespace name is not looked into
    Given line 1 of each source is a block comment that declares the global `self` (`global self`)
    And line 2 of each is `declare namespace self.inner { interface Named {} }`
    And line 3 is `const agent = self.navigator.userAgent;` in a script, and `export const agent = self.navigator.userAgent;` in a module
    When the rule runs on each
    Then each reports `runtimeSniffing` exactly once, naming `navigator.userAgent`: at 3:15 in the script and at 3:22 in the module

Unit tests are generated from this BDD description.
*/

import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { RuleTester as EslintRuleTester } from 'eslint';
import type { Rule } from 'eslint';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import tseslint from 'typescript-eslint';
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

/** The sniffed member that each line of the holder case names, from line 2 on. */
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

/** Declarations of `self` that hold only types, so each is erased and leaves the real global. */
const TYPE_ONLY_NAMESPACES: readonly string[] = [
  'declare namespace self { interface Named {} }',
  'declare namespace self {}',
  'namespace self { export type Named = string }',
  'declare namespace self { namespace inner { interface Named {} } }',
  'declare namespace self { interface Named {} export type { Named } }',
  'interface self { name: string } declare namespace self { type Extra = string }',
];

/** Declarations of `self` as a namespace that holds a value, so the read is not the real global. */
const VALUE_NAMESPACES: readonly string[] = [
  'declare namespace self { const navigator: { userAgent: string } }',
  'namespace self { export const navigator = { userAgent: "" } }',
  'declare namespace self { namespace inner { const size: number } }',
  'declare namespace self { export import navigator = Other.navigator }',
  'declare namespace self { interface Named {} } declare var self: { navigator: { userAgent: string } };',
];

const SCRIPT_READ = 'const agent = self.navigator.userAgent;';
const MODULE_READ = `export ${SCRIPT_READ}`;
const NESTED_NAMESPACE = [
  '/* global self */',
  'namespace outer { namespace self { type Named = string }',
  `  ${SCRIPT_READ}`,
  '}',
].join('\n');

const TYPE_ONLY_IN_SCRIPT = 'in a script, a namespace that holds only types leaves the real global';
const TYPE_ONLY_IN_MODULE = 'in a module, a namespace that holds only types leaves the real global';
const VALUE_NAMESPACE = '[regression] a namespace that holds a value is not the real global';
const NESTED = '[regression] a type-only namespace inside another namespace is not judged';
const DOTTED_TYPE_ONLY =
  '[regression] a dotted namespace that holds only types leaves the real global';
const DOTTED_VALUE = 'a dotted namespace that holds a value binds its first name';
const MERGED_BOUND = 'a dotted namespace name is bound in the blocks of the same namespace';
const MERGED_APART = '[regression] a dotted namespace binds nothing outside its own namespace';

/** A source of `self`: the global comment, the declaration and the read on line 3. */
function selfSource(declaration: string, read: string): string {
  return ['/* global self */', declaration, read].join('\n');
}

/** The cases that must stay silent, for the read as a script or a module writes it. */
function silentNamespaceCases(read: string): readonly ValidCase[] {
  return [
    ...VALUE_NAMESPACES.map((declaration, index) => ({
      name: `[${NAME}] ${VALUE_NAMESPACE} (${String(index + 1)})`,
      filename: FILE,
      code: selfSource(declaration, read),
    })),
    { name: `[${NAME}] ${NESTED}`, filename: FILE, code: NESTED_NAMESPACE },
  ];
}

/** A case that reports the `navigator.userAgent` read of line 3 once. */
function selfReported(
  title: string,
  declaration: string,
  read: string,
  column: number,
): InvalidCase {
  return {
    name: `[${NAME}] ${title}`,
    filename: FILE,
    code: selfSource(declaration, read),
    errors: [reportAt('runtimeSniffing', 3, column, { name: 'navigator.userAgent' })],
    output: null,
  };
}

type SourceForm = 'module' | 'script';

interface ReportedSource {
  readonly lines: readonly string[];
  readonly line: number;
  readonly column: number;
}

const DOTTED_VALUE_NAMESPACES: readonly string[] = [
  'declare namespace self.navigator { const userAgent: string }',
  'namespace self.navigator { export const userAgent = "" }',
  'declare namespace self.navigator.extra { const size: number }',
  'declare namespace self.inner { namespace deeper { const size: number } }',
  'declare namespace self { interface Named {} } declare namespace self.navigator { const userAgent: string }',
];
const MODULE_DOTTED_VALUE: readonly string[] = [
  'export namespace self.navigator { export const userAgent = "" }',
  'declare global { namespace self.navigator { const userAgent: string } }',
];
const SCRIPT_DOTTED_VALUE =
  'declare module "host" { global { namespace self.navigator { const userAgent: string } } }';

const DOTTED_TYPE_NAMESPACES: readonly string[] = [
  'declare namespace self.inner { interface Named {} }',
  'declare namespace self.navigator {}',
];
const MODULE_DOTTED_TYPE = 'declare global { namespace self.navigator { interface Named {} } }';

const DOTTED_ELSEWHERE: readonly string[] = [
  'declare namespace App.self { const size: number }',
  'namespace outer { export namespace self.navigator { export const userAgent = "" } }',
];

const EXPORTED_SELF = 'export namespace self.navigator { export const userAgent = "" }';
const LOCAL_SELF = 'namespace self.navigator { export const userAgent = "" }';
const EXPORTED_IN_OUTER = `namespace outer { ${EXPORTED_SELF} }`;
const EXPORTED_IN_DOTTED = `namespace outer.inner { ${EXPORTED_SELF} }`;
const EXPORTED_IN_LOCAL_INNER = `namespace outer { namespace inner { ${EXPORTED_SELF} } }`;
const READ_IN_OUTER = `namespace outer { ${MODULE_READ} }`;
const READ_IN_DOTTED = `namespace outer.inner { ${MODULE_READ} }`;
const READ_IN_LOCAL_INNER = `namespace outer { namespace inner { ${MODULE_READ} } }`;

function twoLocalInner(declaration: string): readonly string[] {
  return [
    'namespace outer {',
    `  namespace inner { ${declaration} }`,
    `  namespace inner { ${MODULE_READ} }`,
    '}',
  ];
}

function hostGlobalOuter(...members: readonly string[]): readonly string[] {
  return [
    'declare module "host" {',
    '  global {',
    '    namespace outer {',
    ...members.map((member) => `      ${member}`),
    '    }',
    '  }',
    '}',
    READ_IN_OUTER,
  ];
}

const BOUND_BLOCKS: readonly (readonly string[])[] = [
  ['namespace outer {', `  ${EXPORTED_SELF}`, `  ${MODULE_READ}`, '}'],
  [EXPORTED_IN_OUTER, READ_IN_OUTER],
  [EXPORTED_IN_OUTER, READ_IN_LOCAL_INNER],
  [EXPORTED_IN_OUTER, READ_IN_DOTTED],
  [EXPORTED_IN_DOTTED, `namespace outer { export namespace inner { ${MODULE_READ} } }`],
  [
    'declare namespace outer { namespace self.navigator { const userAgent: string } }',
    READ_IN_OUTER,
  ],
  twoLocalInner(EXPORTED_SELF),
  [
    'declare namespace outer { namespace self.navigator { const userAgent: string } export { self } }',
    READ_IN_OUTER,
  ],
];

const SCRIPT_BOUND_BLOCKS: readonly (readonly string[])[] = [
  [
    'declare module "host" { global { namespace outer { namespace self.navigator { const userAgent: string; } } } }',
    READ_IN_OUTER,
  ],
  [
    'declare module "host" { global { namespace outer { export namespace self.navigator { const userAgent: string; } } } }',
    READ_IN_DOTTED,
  ],
];

const APART_BLOCKS: readonly ReportedSource[] = [
  { lines: [`namespace outer { ${LOCAL_SELF} }`, READ_IN_OUTER], line: 3, column: 40 },
  { lines: [`namespace other { ${EXPORTED_SELF} }`, READ_IN_OUTER], line: 3, column: 40 },
  {
    lines: [`namespace outer { export namespace inner { ${EXPORTED_SELF} } }`, READ_IN_OUTER],
    line: 3,
    column: 40,
  },
  { lines: [EXPORTED_IN_LOCAL_INNER, READ_IN_DOTTED], line: 3, column: 46 },
  { lines: [EXPORTED_IN_DOTTED, READ_IN_LOCAL_INNER], line: 3, column: 58 },
  {
    lines: [
      `namespace outer { namespace a.b { ${EXPORTED_SELF} } }`,
      `namespace outer.a.b { ${MODULE_READ} }`,
    ],
    line: 3,
    column: 44,
  },
  { lines: twoLocalInner(LOCAL_SELF), line: 4, column: 42 },
  { lines: [EXPORTED_IN_LOCAL_INNER, READ_IN_LOCAL_INNER], line: 3, column: 58 },
  {
    lines: [
      'declare namespace outer { namespace self.navigator { const userAgent: string } export { Other }; interface Other {} }',
      READ_IN_OUTER,
    ],
    line: 3,
    column: 40,
  },
];

const MODULE_APART_BLOCKS: readonly ReportedSource[] = [
  {
    lines: [
      'declare global { namespace outer { namespace self.navigator { const userAgent: string } } }',
      READ_IN_OUTER,
    ],
    line: 3,
    column: 40,
  },
];

const SCRIPT_APART_BLOCKS: readonly ReportedSource[] = [
  {
    lines: [
      'declare module "host" { global { namespace other { namespace self.navigator { const userAgent: string; } } } }',
      READ_IN_OUTER,
    ],
    line: 3,
    column: 40,
  },
  {
    lines: hostGlobalOuter(
      'namespace self.navigator { const userAgent: string }',
      'export { Other }',
      'interface Other {}',
    ),
    line: 11,
    column: 40,
  },
];

function mergedSource(lines: readonly string[], form: SourceForm): string {
  const header = form === 'module' ? ['/* global self */', 'export {};'] : ['/* global self */'];
  return [...header, ...lines].join('\n');
}

function dottedSilentCases(form: SourceForm): readonly ValidCase[] {
  const read = form === 'module' ? MODULE_READ : SCRIPT_READ;
  const declarations =
    form === 'module'
      ? [...DOTTED_VALUE_NAMESPACES, ...MODULE_DOTTED_VALUE]
      : [...DOTTED_VALUE_NAMESPACES, SCRIPT_DOTTED_VALUE];
  const merged = form === 'module' ? BOUND_BLOCKS : [...BOUND_BLOCKS, ...SCRIPT_BOUND_BLOCKS];
  return [
    ...declarations.map((declaration, index) => ({
      name: `[${NAME}] ${DOTTED_VALUE} (${String(index + 1)})`,
      filename: FILE,
      code: selfSource(declaration, read),
    })),
    ...merged.map((lines, index) => ({
      name: `[${NAME}] ${MERGED_BOUND} (${String(index + 1)})`,
      filename: FILE,
      code: mergedSource(lines, form),
    })),
  ];
}

function dottedReportedCases(form: SourceForm): readonly InvalidCase[] {
  const read = form === 'module' ? MODULE_READ : SCRIPT_READ;
  const column = form === 'module' ? 22 : 15;
  const shift = form === 'module' ? 1 : 0;
  const types =
    form === 'module' ? [...DOTTED_TYPE_NAMESPACES, MODULE_DOTTED_TYPE] : DOTTED_TYPE_NAMESPACES;
  const apart = [
    ...APART_BLOCKS,
    ...(form === 'module' ? MODULE_APART_BLOCKS : SCRIPT_APART_BLOCKS),
  ];
  return [
    ...types.map((declaration, index) =>
      selfReported(`${DOTTED_TYPE_ONLY} (${String(index + 1)})`, declaration, read, column),
    ),
    ...DOTTED_ELSEWHERE.map((declaration, index) =>
      selfReported(`${MERGED_APART} (${String(index + 1)})`, declaration, read, column),
    ),
    ...apart.map((source, index) => ({
      name: `[${NAME}] ${MERGED_APART} (${String(DOTTED_ELSEWHERE.length + index + 1)})`,
      filename: FILE,
      code: mergedSource(source.lines, form),
      errors: [
        reportAt('runtimeSniffing', source.line + shift, source.column, {
          name: 'navigator.userAgent',
        }),
      ],
      output: null,
    })),
  ];
}

const moduleNamespaceInvalid: readonly InvalidCase[] = [
  ...TYPE_ONLY_NAMESPACES.map((declaration, index) =>
    selfReported(`${TYPE_ONLY_IN_MODULE} (${String(index + 1)})`, declaration, MODULE_READ, 22),
  ),
  ...dottedReportedCases('module'),
];

const scriptNamespaceInvalid: readonly InvalidCase[] = [
  ...TYPE_ONLY_NAMESPACES.map((declaration, index) =>
    selfReported(`${TYPE_ONLY_IN_SCRIPT} (${String(index + 1)})`, declaration, SCRIPT_READ, 15),
  ),
  {
    name: `[${NAME}] ${TYPE_ONLY_IN_SCRIPT} (${String(TYPE_ONLY_NAMESPACES.length + 1)})`,
    filename: FILE,
    code: [
      '/* global process */',
      'declare namespace process { interface Named {} }',
      'const found = process.versions;',
    ].join('\n'),
    errors: [reportAt('runtimeSniffing', 3, 15, { name: 'process.versions' })],
    output: null,
  },
  ...dottedReportedCases('script'),
];

runRuleCases(
  NAME,
  noRuntimeSniffingRule,
  {
    valid: [...valid, ...silentNamespaceCases(MODULE_READ), ...dottedSilentCases('module')],
    invalid: [...invalid, ...moduleNamespaceInvalid],
  },
  { hosts: ['eslint', 'oxlint'] },
);

const TYPE_ONLY =
  'in a script, a source declaration that only declares a type leaves the real global';
const VALUE =
  '[regression] in a script, a source declaration that binds a value is not the real global';

/** One script source per declaration that only declares a type, with the member its line 3 reads. */
const TYPE_DECLARED: readonly (readonly [string, string, string, string])[] = [
  [
    'self',
    'interface self { name: string }',
    'const agent = self.navigator.userAgent;',
    'navigator.userAgent',
  ],
  ['self', 'type self = string;', 'const agent = self.navigator.userAgent;', 'navigator.userAgent'],
  [
    'process',
    'interface process { name: string }',
    'const found = process.versions;',
    'process.versions',
  ],
];

/** Script sources in which a declaration of the source binds the name as a value. */
const VALUE_DECLARED: readonly (readonly string[])[] = [
  [
    'function read(): string {',
    "  const self = { navigator: { userAgent: '' } };",
    '  return self.navigator.userAgent;',
    '}',
  ],
  [
    'declare var self: { navigator: { userAgent: string } };',
    'const agent = self.navigator.userAgent;',
  ],
  ['interface self { name: string }', 'var self: self;', 'const agent = self.navigator.userAgent;'],
];

const scriptValid: readonly ValidCase[] = [
  ...VALUE_DECLARED.map((lines, index) => ({
    name: `[${NAME}] ${VALUE} (${String(index + 1)})`,
    filename: FILE,
    code: ['/* global self */', ...lines].join('\n'),
  })),
  ...silentNamespaceCases(SCRIPT_READ),
  ...dottedSilentCases('script'),
];

const typeDeclaredInvalid: readonly InvalidCase[] = TYPE_DECLARED.map(
  ([global, declaration, read, name], index) => ({
    name: `[${NAME}] ${TYPE_ONLY} (${String(index + 1)})`,
    filename: FILE,
    code: [`/* global ${global} */`, declaration, read].join('\n'),
    errors: [reportAt('runtimeSniffing', 3, 15, { name })],
    output: null,
  }),
);

const scriptInvalid: readonly InvalidCase[] = [...typeDeclaredInvalid, ...scriptNamespaceInvalid];

/** The shared harness lints every case as a module, so the script cases have testers of their own. */
function runScriptCases(): void {
  EslintRuleTester.describe = describe;
  EslintRuleTester.it = it;
  EslintRuleTester.itOnly = it;
  OxlintRuleTester.describe = describe;
  OxlintRuleTester.it = it;
  OxlintRuleTester.itOnly = it;
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-script' },
    rules: { [NAME]: noRuntimeSniffingRule },
  });
  const eslint = new EslintRuleTester({
    languageOptions: { parser: tseslint.parser, sourceType: 'script' },
  });
  eslint.run(
    `${NAME} script (eslint)`,
    plugin.rules[NAME] as unknown as Rule.RuleModule,
    {
      valid: [...scriptValid],
      invalid: [...scriptInvalid],
    } as Parameters<EslintRuleTester['run']>[2],
  );
  const oxlint = new OxlintRuleTester({
    eslintCompat: true,
    languageOptions: { sourceType: 'script', parserOptions: { lang: 'ts' } },
  });
  oxlint.run(`${NAME} script (oxlint)`, noRuntimeSniffingRule, {
    valid: [...scriptValid],
    invalid: [...scriptInvalid],
  } as Parameters<OxlintRuleTester['run']>[2]);
}

runScriptCases();

describe('no-runtime-sniffing options', () => {
  it(`[${NAME}] the rule takes no options`, () => {
    expect(acceptsOptions(NAME, noRuntimeSniffingRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noRuntimeSniffingRule, [{ allow: [] }])).toBe(false);
  });
});
