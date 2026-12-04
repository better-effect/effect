import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noEffectImportRule } from '../../src/rules/no-effect-import.ts';

// The rule is check-only: no fix and no suggestion, so every invalid case has `output: null` and no
// `suggestions` key. It is syntax-only, so there is no typed table. Each report carries the specifier as written.
const lines = (...rows: string[]): string => rows.join('\n');
const src = (source: string, line: number, column: number): ExpectedReport =>
  reportAt('effectImport', line, column, { source });

const valid: ValidCase[] = [
  {
    name: '[no-effect-import] valid, a dynamic import or require with a non-literal argument cannot be known',
    code: lines(
      'declare const require: (id: string) => unknown;',
      "const name = 'effect';",
      'export const a = await import(name);',
      'export const b = await import(`effect/${name}`);',
      'export const c = require(name);',
    ),
  },
  {
    name: '[no-effect-import] valid, look-alike packages and relative paths are not Effect',
    code: lines(
      "import { a } from 'effect-ts-utils';",
      "import { b } from '@effects/x';",
      "import { c } from 'side-effect';",
      "import { d } from 'better-effect';",
      "import { op } from '@better-effect/core';",
      "import { e } from './effect';",
      'export const keep = [a, b, c, d, op, e];',
    ),
  },
  {
    name: '[no-effect-import] valid, a file without any import produces no report',
    code: 'export const one = 1;',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-effect-import] static import of `effect` and of a submodule, one report each',
    code: lines(
      "import { Effect } from 'effect';",
      "import { Schedule } from 'effect/Schedule';",
      'export const keep = [Effect, Schedule];',
    ),
    errors: [src('effect', 1, 24), src('effect/Schedule', 2, 26)],
    output: null,
  },
  {
    name: '[no-effect-import] a side-effect import of effect is reported',
    code: "import 'effect';",
    errors: [src('effect', 1, 8)],
    output: null,
  },
  {
    name: '[no-effect-import] a type-only import is still an import of Effect',
    code: lines("import type { Effect } from 'effect';", 'export type Job = Effect<string>;'),
    errors: [src('effect', 1, 29)],
    output: null,
  },
  {
    name: '[no-effect-import] an `@effect/*` package import is reported',
    code: lines("import { HttpClient } from '@effect/platform';", 'export const c = HttpClient;'),
    errors: [src('@effect/platform', 1, 28)],
    output: null,
  },
  {
    name: '[no-effect-import] re-exports from Effect packages are reported',
    code: lines(
      "export { x } from '@effect/platform';",
      "export * from 'effect';",
      "export * as E from 'effect';",
      "export type { T } from 'effect';",
    ),
    errors: [
      src('@effect/platform', 1, 19),
      src('effect', 2, 15),
      src('effect', 3, 20),
      src('effect', 4, 24),
    ],
    output: null,
  },
  {
    name: '[no-effect-import] dynamic `import()` and `require()` with literal arguments are reported',
    code: lines(
      'declare const require: (id: string) => unknown;',
      "export const m = await import('effect');",
      "const sql = require('@effect/sql');",
      'export const t = await import(`effect`);',
      'export const keep = [sql];',
    ),
    errors: [src('effect', 2, 31), src('@effect/sql', 3, 21), src('effect', 4, 31)],
    output: null,
  },
  {
    name: '[no-effect-import] a type-position `import()` is reported',
    code: lines("type E = typeof import('effect');", 'export type { E };'),
    errors: [src('effect', 1, 24)],
    output: null,
  },
  {
    name: '[no-effect-import] registry specifiers `npm:` and `jsr:` are reported',
    code: lines(
      "import { Effect } from 'npm:effect@4';",
      "import { x } from 'jsr:@effect/x';",
      "import { y } from 'npm:@effect/platform@4/foo';",
      'export const keep = [Effect, x, y];',
    ),
    errors: [
      src('npm:effect@4', 1, 24),
      src('jsr:@effect/x', 2, 19),
      src('npm:@effect/platform@4/foo', 3, 19),
    ],
    output: null,
  },
  {
    name: '[no-effect-import] an alias from the option `aliases` is reported, with and without a subpath',
    code: lines(
      "import { Effect } from '@/vendor/effect';",
      "import { Schedule } from '@/vendor/effect/Schedule';",
      "import { other } from '@/vendor/effects';",
      'export const keep = [Effect, Schedule, other];',
    ),
    options: [{ aliases: ['@/vendor/effect'] }],
    errors: [src('@/vendor/effect', 1, 24), src('@/vendor/effect/Schedule', 2, 26)],
    output: null,
  },
  {
    name: '[no-effect-import] several Effect specifiers in one file give one report each, in source order',
    code: lines(
      "import { pipe } from 'effect';",
      "import { Option } from 'effect/Option';",
      "import { Stream } from '@effect/stream';",
      'export const keep = [pipe, Option, Stream];',
    ),
    errors: [src('effect', 1, 22), src('effect/Option', 2, 24), src('@effect/stream', 3, 24)],
    output: null,
  },
];

runRuleCases(
  'no-effect-import',
  noEffectImportRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
