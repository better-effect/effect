/*
# Feature: yagni-effect/migrate-imports (packages/eslint-plugin-yagni-effect, src/rules/migrate-imports.ts)

Task T-304. Rule kind: migration. Mode: syntax. Fix: auto (import declarations) plus manual reports. Guide: `docs/migration/effect-to-better-effect.md`.

This rule is the only owner of import declarations (D-YE-06). Every other migrate rule rewrites expressions and leaves imports alone; this rule then
1. adds an import for every better-effect name that a rewrite introduced and that has no binding in the file (names and packages come from `KNOWN_NAMES` in `mapping.ts`),
2. removes `effect` / `effect/<Module>` specifiers that have no remaining reference (the whole declaration when it becomes empty),
3. reports the effect members and modules that no rule can migrate.

How to read this file: each scenario is a gherkin block, followed by fenced `ts` blocks in the order named by the steps (`Given the source`, then `Then the output is`). Examples are our own minimal code. Unit tests are generated from this BDD description.

Message ids (final names are fixed by T-300 `mapping.ts`; guide anchors in parentheses):
- `autoAddImport` (fix: auto): a known better-effect name is used without a binding. Data `{ name, source }`.
- `autoRemoveSpecifier` (fix: auto): an `effect` specifier or declaration has no references left. Data `{ name }`.
- `manualMember` (no fix): an effect member that no rule maps. Data `{ api, anchor }`, link `#<anchor>`.
- `manualModule` (no fix): an import of a module without an automatic path. Data `{ module, fate }`, link `#not-yet-covered`.
- `manualImportShape` (no fix): default import or `export ... from 'effect'`. Link `#imports`.
- `manualReExport` (no fix): `export { X } from 'effect'`. Link `#imports`.

Placement of added imports (decided here, see Findings): in place of the first removed `effect` declaration when there is one; otherwise after the last existing import declaration; with no imports at all, before the first statement but after a shebang line and after a file-header comment that is separated from the statement by a blank line.
Ordering: `import type` declaration first, then value declaration, per package; packages in the order core, schedule, cache, wire, test; specifiers sorted alphabetically (case-sensitive, ASCII).

Background:
```gherkin
Background:
  Given the rule `yagni-effect/migrate-imports` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint (syntax-only, no type information is used)
  And "better-effect packages" means `@better-effect/core`, `@better-effect/schedule`, `@better-effect/cache`, `@better-effect/wire`, `@better-effect/test`
```

## Auto: adding imports

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06 @pr55:src/handler.ts:14
Scenario: a core name introduced by another fixer is imported and the dead effect declaration is dropped
  Given the source below, where `op` was already written by an earlier rule and `Effect` has no references
  When the rule runs with --fix
  Then it reports `autoAddImport` at 2:20 with data name `op` and source `@better-effect/core`
  And it reports `autoRemoveSpecifier` at 1:10 with data name `Effect`
  And the output is the second block
  And comments and spacing outside the replaced declaration are unchanged
```
```ts
import { Effect } from 'effect';
export const one = op()(async () => 1);
```
```ts
import { op } from '@better-effect/core';
export const one = op()(async () => 1);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: the name is merged into an existing better-effect import with sorted specifiers
  Given the source below
  When the rule runs with --fix
  Then it reports `autoAddImport` for `op`
  And the output merges `op` into the existing declaration, alphabetically
  And no second declaration from the same package and kind is created
```
```ts
import { run } from '@better-effect/core';
const x = op()(async () => 1);
export const y = run(x);
```
```ts
import { op, run } from '@better-effect/core';
const x = op()(async () => 1);
export const y = run(x);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: type-only names go to a separate top-level import type
  Given the source below where `Op` is used only in a type position and `op` in a value position
  When the rule runs with --fix
  Then the output has one `import type { Op }` declaration followed by one `import { op }` declaration, both from the core package
  And no inline `type` modifier is used inside braces
```
```ts
const f = (): Op<number> => op()(async () => 1);
```
```ts
import type { Op } from '@better-effect/core';
import { op } from '@better-effect/core';
const f = (): Op<number> => op()(async () => 1);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: names are routed to their package by KNOWN_NAMES
  Given the source below uses `retry`, `exponential`, `memo`, `wire`, `lazy` and `fakeClock` with no bindings
  When the rule runs with --fix
  Then one declaration is added per package, in the package order core, schedule, cache, wire, test
  And specifiers inside a declaration are sorted
```
```ts
export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2, jitter: false }) });
export const b = memo(load, { key: (id: string) => id });
export const c = lazy(() => wire(factories));
export const d = fakeClock();
```
```ts
import { exponential, retry } from '@better-effect/schedule';
import { memo } from '@better-effect/cache';
import { lazy, wire } from '@better-effect/wire';
import { fakeClock } from '@better-effect/test';
export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2, jitter: false }) });
export const b = memo(load, { key: (id: string) => id });
export const c = lazy(() => wire(factories));
export const d = fakeClock();
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect/Effect @D-YE-06
Scenario: a namespace import of a subpath module is removed once it is unused
  Given the source below, in which the only former use of the `Effect` namespace has been rewritten to `op`
  When the rule runs with --fix
  Then it reports `autoRemoveSpecifier` for the namespace binding `Effect`
  And the whole declaration is replaced by the `op` import
```
```ts
import * as Effect from 'effect/Effect';
export const z = op()(async () => 0);
```
```ts
import { op } from '@better-effect/core';
export const z = op()(async () => 0);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: only the dead specifiers are removed from a mixed effect import
  Given `Effect` still has a reference (reported separately) and `Duration` has none
  When the rule runs with --fix
  Then `Duration` is dropped from the braces and `Effect` stays
  And the quote style and the trailing semicolon of the declaration are kept
```
```ts
import { Duration, Effect } from 'effect';
export const t = Effect.timeout(job, 1000);
```
```ts
import { Effect } from 'effect';
export const t = Effect.timeout(job, 1000);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: an aliased effect import is tracked by its local name
  Given `Effect` is imported as `E` and has no references
  When the rule runs with --fix
  Then the whole declaration is removed and the added `op` import takes its place
  And a different local name `Effect` declared elsewhere is not confused with the alias
```
```ts
import { Effect as E } from 'effect';
export const q = op()(async () => 2);
```
```ts
import { op } from '@better-effect/core';
export const q = op()(async () => 2);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: both effect and effect/Effect are imported and both die
  Given two effect declarations whose bindings are all unused
  When the rule runs with --fix
  Then both declarations are removed in one pass
  And the new import takes the place of the first removed declaration
```
```ts
import { Duration } from 'effect';
import { Effect } from 'effect/Effect';
export const r = op()(async () => 3);
```
```ts
import { op } from '@better-effect/core';
export const r = op()(async () => 3);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: a type-only effect import is removed when its type references are gone
  Given `import type { Effect } from 'effect'` and the only type reference was already rewritten to `Op`
  When the rule runs with --fix
  Then the declaration is removed and an `import type { Op }` declaration is added
```
```ts
import type { Effect } from 'effect';
export type Job = Op<number>;
```
```ts
import type { Op } from '@better-effect/core';
export type Job = Op<number>;
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: a shebang line and a file-header comment stay first when no import exists
  Given a file with a shebang, a header comment, a blank line and no import declarations
  When the rule runs with --fix
  Then the new import is inserted after the header comment block and before the first statement
  And the shebang stays on line 1
```
```ts
#!/usr/bin/env node
// Operator tool, runs by hand.

export const main = op()(async () => 4);
```
```ts
#!/usr/bin/env node
// Operator tool, runs by hand.

import { op } from '@better-effect/core';
export const main = op()(async () => 4);
```

```gherkin
@rule:migrate-imports @fix:auto @map:effect @D-YE-06
Scenario: CRLF line endings are preserved in added and removed text
  Given a source whose lines end in CRLF
  When the rule runs with --fix
  Then every inserted line ends in CRLF as well and no LF-only line appears in the output
```
```ts
import { Effect } from 'effect';\r\nexport const c = op()(async () => 5);\r\n
```
```ts
import { op } from '@better-effect/core';\r\nexport const c = op()(async () => 5);\r\n
```

## Valid

```gherkin
@rule:migrate-imports @fix:none @map:effect @D-YE-06
Scenario: an effect specifier that still has references is kept
  Given the source below
  When the rule runs with --fix
  Then no import fix is produced and `Effect` stays imported
  And the member call gets its own `manualMember` report (next scenario), which is not an import fix
```
```ts
import { Effect } from 'effect';
Effect.runFork(x);
```

```gherkin
@rule:migrate-imports @fix:none @D-YE-06
Scenario: a locally declared name is never imported (collision guard)
  Given a file that declares its own `recover` function and calls it
  When the rule runs
  Then there is no report and no import is added, because the name already has a binding
```
```ts
const recover = () => 0;
recover();
```

```gherkin
@rule:migrate-imports @fix:none @D-YE-06
Scenario: a name that is shadowed in an inner scope does not count as unbound
  Given a function parameter called `op` and a call to it
  When the rule runs
  Then there is no report, since `op` resolves to the parameter
```
```ts
export function apply(op: (n: number) => number) {
  return op(1);
}
```

```gherkin
@rule:migrate-imports @fix:none @D-YE-06
Scenario: type-only import of a better-effect name that is already present
  Given `Op` is imported as a type and used as a type
  When the rule runs
  Then there is no report
```
```ts
import type { Op } from '@better-effect/core';
export const f = (): Op<number> => g;
```

## Manual and invalid

```gherkin
@rule:migrate-imports @fix:manual @map:Effect.runFork @D-YE-06
Scenario: an effect member that no rule maps is reported with its fate and guide link
  Given the source below
  When the rule runs
  Then it reports `manualMember` at 1:1 with data api `Effect.runFork` and anchor `running`
  And no fix and no suggestion are offered
```
```ts
Effect.runFork(main);
```

```gherkin
@rule:migrate-imports @fix:manual @map:effect @D-YE-06
Scenario: an import of a module without any automatic path is reported
  Given `Stream` is imported from effect
  When the rule runs
  Then it reports `manualModule` at 1:10 with the fate text taken from `MODULE_FATES['Stream']` and link `#not-yet-covered`
  And the import declaration is left in place
```
```ts
import { Stream } from 'effect';
```

```gherkin
@rule:migrate-imports @fix:manual @map:effect @D-YE-06
Scenario: a default import of effect is reported and never fixed
  Given `import effect from 'effect'`
  When the rule runs with --fix
  Then it reports `manualImportShape` at 1:8
  And the output equals the input
```
```ts
import effect from 'effect';
```

```gherkin
@rule:migrate-imports @fix:manual @map:effect @D-YE-06
Scenario: a re-export from effect is reported manual
  Given `export { Effect } from 'effect'`
  When the rule runs with --fix
  Then it reports `manualReExport` at 1:1 and the output equals the input
```
```ts
export { Effect } from 'effect';
```

```gherkin
@rule:migrate-imports @fix:manual @map:effect/Layer @D-YE-06
Scenario: a subpath module without a rule is reported by module name
  Given `import { Layer } from 'effect/Layer'` whose uses are not migrated yet
  When the rule runs
  Then no import fix is produced while `Layer` has references
  And the unmigrated members are reported through `manualMember` with their anchors
```
```ts
import { Layer } from 'effect/Layer';
export const l = Layer.scoped(Svc, build);
```

## Exceptional, idempotency and host parity

```gherkin
@rule:migrate-imports @fix:auto @D-YE-06
Scenario: a leading comment attached to the removed import is kept
  Given a comment line directly above the dead effect import
  When the rule runs with --fix
  Then the comment stays above the replacement import
```
```ts
// load helpers
import { Effect } from 'effect';
export const k = op()(async () => 6);
```
```ts
// load helpers
import { op } from '@better-effect/core';
export const k = op()(async () => 6);
```

```gherkin
@rule:migrate-imports @fix:none @D-YE-05 @D-YE-06
Scenario: Idempotent second pass
  Given the output of every auto scenario above
  When the rule runs with --fix a second time
  Then it reports 0 diagnostics and the text does not change
```

```gherkin
@rule:migrate-imports @fix:auto @D-YE-01
Scenario Outline: Same output in oxlint, ESLint and rslint
  Given the source of the scenario "a core name introduced by another fixer ..."
  When the rule runs with --fix in <host>
  Then the output is byte-identical to the expected output block of that scenario
  Examples:
    | host   |
    | oxlint |
    | eslint |
    | rslint |
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';

const CORE = '@better-effect/core';

const valid: ValidCase[] = [
  {
    name: '[migrate-imports] a locally declared name is never imported (collision guard)',
    code: ['const recover = () => 0;', 'recover();'].join('\n'),
  },
  {
    name: '[migrate-imports] a name that is shadowed in an inner scope does not count as unbound',
    code: ['export function apply(op: (n: number) => number) {', '  return op(1);', '}'].join('\n'),
  },
  {
    name: '[migrate-imports] type-only import of a better-effect name that is already present',
    code: [
      "import type { Op } from '@better-effect/core';",
      'export const f = (): Op<number> => g;',
    ].join('\n'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-imports] a core name introduced by another fixer is imported and the dead effect declaration is dropped',
    code: ["import { Effect } from 'effect';", 'export const one = op()(async () => 1);'].join(
      '\n',
    ),
    errors: [
      reportAt('autoRemoveSpecifier', 1, 10, { name: 'Effect' }),
      reportAt('autoAddImport', 2, 20, { name: 'op', source: CORE }),
    ],
    output: [
      "import { op } from '@better-effect/core';",
      'export const one = op()(async () => 1);',
    ].join('\n'),
  },
  {
    name: '[migrate-imports] the name is merged into an existing better-effect import with sorted specifiers',
    code: [
      "import { run } from '@better-effect/core';",
      'const x = op()(async () => 1);',
      'export const y = run(x);',
    ].join('\n'),
    errors: [report('autoAddImport', { name: 'op', source: CORE })],
    output: [
      "import { op, run } from '@better-effect/core';",
      'const x = op()(async () => 1);',
      'export const y = run(x);',
    ].join('\n'),
  },
  {
    name: '[migrate-imports] type-only names go to a separate top-level import type',
    code: 'const f = (): Op<number> => op()(async () => 1);',
    errors: [
      report('autoAddImport', { name: 'Op', source: CORE }),
      report('autoAddImport', { name: 'op', source: CORE }),
    ],
    output: [
      "import type { Op } from '@better-effect/core';",
      "import { op } from '@better-effect/core';",
      'const f = (): Op<number> => op()(async () => 1);',
    ].join('\n'),
  },
  {
    name: '[migrate-imports] names are routed to their package by KNOWN_NAMES',
    code: [
      'export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2, jitter: false }) });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = lazy(() => wire(factories));',
      'export const d = fakeClock();',
    ].join('\n'),
    errors: [
      report('autoAddImport', { name: 'retry', source: '@better-effect/schedule' }),
      report('autoAddImport', { name: 'exponential', source: '@better-effect/schedule' }),
      report('autoAddImport', { name: 'memo', source: '@better-effect/cache' }),
      report('autoAddImport', { name: 'lazy', source: '@better-effect/wire' }),
      report('autoAddImport', { name: 'wire', source: '@better-effect/wire' }),
      report('autoAddImport', { name: 'fakeClock', source: '@better-effect/test' }),
    ],
    output: [
      "import { exponential, retry } from '@better-effect/schedule';",
      "import { memo } from '@better-effect/cache';",
      "import { lazy, wire } from '@better-effect/wire';",
      "import { fakeClock } from '@better-effect/test';",
      'export const a = retry(job, { times: 2, policy: exponential({ base: 100, factor: 2, jitter: false }) });',
      'export const b = memo(load, { key: (id: string) => id });',
      'export const c = lazy(() => wire(factories));',
      'export const d = fakeClock();',
    ].join('\n'),
  },
  {
    name: '[migrate-imports] a namespace import of a subpath module is removed once it is unused',
    code: [
      "import * as Effect from 'effect/Effect';",
      'export const z = op()(async () => 0);',
    ].join('\n'),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: CORE }),
    ],
    output: [
      "import { op } from '@better-effect/core';",
      'export const z = op()(async () => 0);',
    ].join('\n'),
  },
  {
    name: '[migrate-imports] only the dead specifiers are removed from a mixed effect import',
    code: [
      "import { Duration, Effect } from 'effect';",
      'export const t = Effect.timeout(job, 1000);',
    ].join('\n'),
    errors: [report('autoRemoveSpecifier', { name: 'Duration' })],
    output: [
      "import { Effect } from 'effect';",
      'export const t = Effect.timeout(job, 1000);',
    ].join('\n'),
  },
  {
    name: '[migrate-imports] an aliased effect import is tracked by its local name',
    code: ["import { Effect as E } from 'effect';", 'export const q = op()(async () => 2);'].join(
      '\n',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'E' }),
      report('autoAddImport', { name: 'op', source: CORE }),
    ],
    output: [
      "import { op } from '@better-effect/core';",
      'export const q = op()(async () => 2);',
    ].join('\n'),
  },
  {
    name: '[migrate-imports] both effect and effect/Effect are imported and both die',
    code: [
      "import { Duration } from 'effect';",
      "import { Effect } from 'effect/Effect';",
      'export const r = op()(async () => 3);',
    ].join('\n'),
    errors: [
      report('autoRemoveSpecifier', { name: 'Duration' }),
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: CORE }),
    ],
    output: [
      "import { op } from '@better-effect/core';",
      'export const r = op()(async () => 3);',
    ].join('\n'),
  },
  {
    name: '[migrate-imports] a type-only effect import is removed when its type references are gone',
    code: ["import type { Effect } from 'effect';", 'export type Job = Op<number>;'].join('\n'),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'Op', source: CORE }),
    ],
    output: [
      "import type { Op } from '@better-effect/core';",
      'export type Job = Op<number>;',
    ].join('\n'),
  },
  {
    name: '[migrate-imports] a shebang line and a file-header comment stay first when no import exists',
    code: [
      '#!/usr/bin/env node',
      '// Operator tool, runs by hand.',
      '',
      'export const main = op()(async () => 4);',
    ].join('\n'),
    errors: [report('autoAddImport', { name: 'op', source: CORE })],
    output: [
      '#!/usr/bin/env node',
      '// Operator tool, runs by hand.',
      '',
      "import { op } from '@better-effect/core';",
      'export const main = op()(async () => 4);',
    ].join('\n'),
  },
  {
    name: '[migrate-imports] CRLF line endings are preserved in added and removed text',
    code: "import { Effect } from 'effect';\r\nexport const c = op()(async () => 5);\r\n",
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: CORE }),
    ],
    output:
      "import { op } from '@better-effect/core';\r\nexport const c = op()(async () => 5);\r\n",
  },
  {
    name: '[migrate-imports] an effect specifier that still has references is kept (member reported as manual)',
    code: ["import { Effect } from 'effect';", 'Effect.runFork(x);'].join('\n'),
    errors: [report('manualMember', { api: 'Effect.runFork', anchor: 'running' })],
    output: null,
  },
  {
    name: '[migrate-imports] an effect member that no rule maps is reported with its fate and guide link',
    code: 'Effect.runFork(main);',
    errors: [reportAt('manualMember', 1, 1, { api: 'Effect.runFork', anchor: 'running' })],
    output: null,
  },
  {
    name: '[migrate-imports] an import of a module without any automatic path is reported',
    code: "import { Stream } from 'effect';",
    errors: [reportAt('manualModule', 1, 10)],
    output: null,
  },
  {
    name: '[migrate-imports] a default import of effect is reported and never fixed',
    code: "import effect from 'effect';",
    errors: [reportAt('manualImportShape', 1, 8)],
    output: null,
  },
  {
    name: '[migrate-imports] a re-export from effect is reported manual',
    code: "export { Effect } from 'effect';",
    errors: [reportAt('manualReExport', 1, 1)],
    output: null,
  },
  {
    name: '[migrate-imports] a subpath module without a rule is reported by member while it has references',
    code: [
      "import { Layer } from 'effect/Layer';",
      'export const l = Layer.scoped(Svc, build);',
    ].join('\n'),
    errors: [report('manualMember')],
    output: null,
  },
  {
    name: '[migrate-imports] a leading comment attached to the removed import is kept',
    code: [
      '// load helpers',
      "import { Effect } from 'effect';",
      'export const k = op()(async () => 6);',
    ].join('\n'),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: CORE }),
    ],
    output: [
      '// load helpers',
      "import { op } from '@better-effect/core';",
      'export const k = op()(async () => 6);',
    ].join('\n'),
  },
];

runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
