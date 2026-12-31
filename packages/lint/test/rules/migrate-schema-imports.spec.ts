import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-imports] a file that already binds z gets no second import',
    code: lines(
      "import * as z from 'zod/mini';",
      'export const Req = z.object({ id: z.string() });',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-imports] z from zod/mini is imported once for an unbound z',
    code: lines(
      'export const Req = z.object({ id: z.string() });',
      'export type Req = z.infer<typeof Req>;',
    ),
    errors: [report('autoAddImport', { name: 'z', source: 'zod/mini' })],
    output: lines(
      "import { z } from 'zod/mini';",
      'export const Req = z.object({ id: z.string() });',
      'export type Req = z.infer<typeof Req>;',
    ),
  },
  {
    name: '[migrate-imports] z used only as a type is imported by name from zod/mini',
    code: lines('declare const Req: unknown;', 'export type Shape = z.infer<typeof Req>;'),
    errors: [report('autoAddImport', { name: 'z', source: 'zod/mini' })],
    output: lines(
      "import { z } from 'zod/mini';",
      'declare const Req: unknown;',
      'export type Shape = z.infer<typeof Req>;',
    ),
  },
  {
    name: '[migrate-imports] decode is imported from the schema package and the dead effect declaration is dropped',
    code: lines("import { Schema } from 'effect';", 'export const decodeReq = decode(Req);'),
    errors: [
      report('autoRemoveSpecifier', { name: 'Schema' }),
      report('autoAddImport', { name: 'decode', source: '@better-effect/kit/schema' }),
    ],
    output: lines(
      "import { decode } from '@better-effect/kit/schema';",
      'export const decodeReq = decode(Req);',
    ),
  },
  {
    name: '[migrate-imports] ParseError used only as a type is a type import, next to the value import of formatIssues',
    code: lines(
      "import * as Schema from 'effect/Schema';",
      "import * as SchemaIssue from 'effect/SchemaIssue';",
      'export const show = (error: ParseError) => formatIssues(error.issues, { includeInput: true });',
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Schema' }),
      report('autoRemoveSpecifier', { name: 'SchemaIssue' }),
      report('autoAddImport', { name: 'ParseError', source: '@better-effect/kit/schema' }),
      report('autoAddImport', { name: 'formatIssues', source: '@better-effect/kit/schema' }),
    ],
    output: lines(
      "import type { ParseError } from '@better-effect/kit/schema';",
      "import { formatIssues } from '@better-effect/kit/schema';",
      'export const show = (error: ParseError) => formatIssues(error.issues, { includeInput: true });',
    ),
  },
  {
    name: '[migrate-imports] package declarations come first, the zod import last',
    code: lines(
      "import { Effect } from 'effect';",
      "export const load = op<{ errors: ParseError }>('load')(async ({ use }) => await use(decode(z.string())(input)));",
    ),
    errors: [
      report('autoRemoveSpecifier', { name: 'Effect' }),
      report('autoAddImport', { name: 'op', source: '@better-effect/kit/core' }),
      report('autoAddImport', { name: 'ParseError', source: '@better-effect/kit/schema' }),
      report('autoAddImport', { name: 'decode', source: '@better-effect/kit/schema' }),
      report('autoAddImport', { name: 'z', source: 'zod/mini' }),
    ],
    output: lines(
      "import { op } from '@better-effect/kit/core';",
      "import type { ParseError } from '@better-effect/kit/schema';",
      "import { decode } from '@better-effect/kit/schema';",
      "import { z } from 'zod/mini';",
      "export const load = op<{ errors: ParseError }>('load')(async ({ use }) => await use(decode(z.string())(input)));",
    ),
  },
];

runRuleCases(
  'migrate-imports-schema',
  migrateImportsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
