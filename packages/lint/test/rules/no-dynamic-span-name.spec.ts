import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { hiddenSpanCases } from '../support/hidden-span.ts';
import { noDynamicSpanNameRule } from '../../src/rules/no-dynamic-span-name.ts';

const NAME = 'no-dynamic-span-name';
const lines = (...rows: string[]): string => rows.join('\n');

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
      panic(
        new Error(`bad position ${String(line)}:${String(column)} "${hit.covering}" in ${title}`),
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
    name: '[no-dynamic-span-name] [regression] valid, a literal name',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      "export const load3 = () => withSpan('load', work);",
    ),
  },
  {
    name: '[no-dynamic-span-name] [regression] valid, a constant identifier or a member access is not judged',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'declare const NAMES: { readonly load: string };',
      "const NAME = 'load';",
      'export const a2 = () => withSpan(NAME, work);',
      'export const b2 = () => withSpan(NAMES.load, work);',
    ),
  },
  {
    name: '[no-dynamic-span-name] [regression] valid, a template literal without substitution and a concatenation of literals are constants',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'export const a3 = () => withSpan(`load`, work);',
      "export const b3 = () => withSpan('load' + '-all', work);",
    ),
  },
  {
    name: '[no-dynamic-span-name] [regression] valid, a `withSpan` of another library is not judged',
    code: lines(
      "import { withSpan } from 'some-tracing-lib';",
      'export const load4 = (id: string) => withSpan(`load-${id}`, () => id);',
    ),
  },
  {
    name: '[no-dynamic-span-name] valid, an `op` call that is not curried or has no name is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function buildBody(): () => Promise<number>;',
      'export const a4 = op(buildBody());',
      'export const b4 = op()(async () => 1);',
      "export const c4 = op<{ errors: never }>('load')(async () => 1);",
    ),
  },
  {
    name: '[no-dynamic-span-name] [regression] exceptional, a conditional or a spread name is not reported',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'declare const flag: boolean;',
      'declare const args: [string, Op<string>];',
      "export const a5 = () => withSpan(flag ? 'fast' : 'slow', work);",
      'export const b5 = () => withSpan(...args);',
    ),
  },
  {
    name: '[SPW-01] valid, a dynamic name in `traced` from @better-effect/otel is not reported',
    code: lines(
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'export const load = (id: string) => traced(`load-${id}`, work);',
    ),
  },
  {
    name: '[SPW-02] [regression] valid, a dynamic name in `withSpan` from @better-effect/otel is not reported',
    code: lines(
      "import { withSpan } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'export const load = (id: string) => withSpan(`load-${id}`, work);',
    ),
  },
  {
    name: '[SPW-03] [regression] valid, a dynamic name in `withSpan` from @better-effect/core is not reported',
    code: lines(
      "import { withSpan } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'export const load = (id: string) => withSpan(`load-${id}`, work);',
    ),
  },
  ...hiddenSpanCases(
    { parameter: 'SPW-11', constant: 'SPW-12', namespace: 'SPW-13', nestedVar: 'SPW-14' },
    ['declare const base: unknown;', 'declare const key: string;'],
    (span) => [`return ${span}('load-' + key, base);`],
  ),
  {
    name: '[SPW-15] valid, a parameter named `op` hides the import',
    code: lines(
      "import { op } from '@better-effect/core';",
      'type Local = (name: string) => (body: () => number) => number;',
      "export const make = (op: Local, key: string) => op('load-' + key)(() => 1);",
    ),
  },
  {
    name: '[SPW-42] valid, an enum hides the import',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      'declare const work: unknown;',
      'export function load(id: string) {',
      '  enum withSpan { First }',
      "  return withSpan('load-' + id, work);",
      '}',
    ),
  },
  {
    name: '[SPW-43] valid, a local namespace hides the import',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      'declare const work: unknown;',
      'export namespace Outer {',
      '  namespace withSpan { export const first = 1; }',
      "  export const load = (id: string) => withSpan('load-' + id, work);",
      '}',
    ),
  },
  {
    name: '[SPW-46] valid, an earlier parameter hides the import in a later default',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      'declare const id: string, work: never;',
      "export function go(withSpan: Function, x = withSpan('load-' + id, work)) { return x; }",
    ),
  },
  {
    name: '[SPW-47] valid, a local alias hides the import',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      'declare const id: string, work: never;',
      'namespace N { export function fn(a: string, b: unknown) {} }',
      "export namespace Other { import withSpan = N.fn; export const x = withSpan('load-' + id, work); }",
    ),
  },
  {
    name: '[SPW-62] valid, the name of a function expression hides the import',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      'declare const id: string, work: never;',
      "export const go = function withSpan(x = withSpan('load-' + id, work)) { return x; };",
    ),
  },
  {
    name: '[SPW-63] valid, a local alias hides the kit namespace',
    code: lines(
      "import * as otel from '@better-effect/kit/opentelemetry';",
      'declare const id: string, work: never;',
      'namespace N { export function withSpan(a: string, b: unknown) {} }',
      "export namespace Other { import otel = N; export const x = otel.withSpan('load-' + id, work); }",
    ),
  },
];

interface DefaultCase {
  readonly title: string;
  readonly importLine: string;
  readonly source: string;
  readonly column: number;
}

const SPAN_IMPORT = "import { withSpan } from '@better-effect/opentelemetry';";

const DEFAULT_CASES: readonly DefaultCase[] = [
  {
    title: '[SPW-48] [regression] a default uses the import before a const of the body',
    importLine: SPAN_IMPORT,
    source: "function go(x = withSpan('load-' + id, work)) { const withSpan = 0; }",
    column: 26,
  },
  {
    title: '[SPW-49] [regression] a default uses the import before a nested var of the body',
    importLine: SPAN_IMPORT,
    source: "function go(x = withSpan('load-' + id, work)) { if (id) { var withSpan = 0; } }",
    column: 26,
  },
  {
    title: '[SPW-50] [regression] a default uses the import before a function of the body',
    importLine: SPAN_IMPORT,
    source: "function go(x = withSpan('load-' + id, work)) { function withSpan() {} }",
    column: 26,
  },
  {
    title: '[SPW-51] [regression] a default uses the renamed import before a const of the body',
    importLine: "import { withSpan as span } from '@better-effect/opentelemetry';",
    source: "function go(x = span('load-' + id, work)) { const span = 0; }",
    column: 22,
  },
  {
    title: '[SPW-52] [regression] a default uses the kit namespace before a const of the body',
    importLine: "import * as otel from '@better-effect/kit/opentelemetry';",
    source: "function go(x = otel.withSpan('load-' + id, work)) { const otel = {}; }",
    column: 31,
  },
  {
    title: '[SPW-53] [regression] a default uses the imported `op` before a const of the body',
    importLine: "import { op } from '@better-effect/core';",
    source: "function go(x = op('load-' + id)(() => 1)) { const op = 0; }",
    column: 20,
  },
  {
    title: '[SPW-54] [regression] a default of an arrow function uses the import',
    importLine: SPAN_IMPORT,
    source: "const go = (x = withSpan('load-' + id, work)) => { const withSpan = 0; };",
    column: 26,
  },
  {
    title: '[SPW-55] [regression] a default uses the import before a const of another name',
    importLine: SPAN_IMPORT,
    source: "function go(x = withSpan('load-' + id, work)) { const other = 0; }",
    column: 26,
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'a template literal with a substitution in `withSpan` is reported',
    lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'export const load = (id: string) => withSpan(`load-${id}`, work);',
    ),
    [at('dynamicSpanName', 4, 46, '`load-${id}`', undefined)],
    null,
    {},
  ),
  invalid1(
    'a string concatenation with a run-time operand is reported',
    lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      "export const load2 = (id: string) => withSpan('load-' + id, work);",
    ),
    [at('dynamicSpanName', 4, 47, "'load-' + id", undefined)],
    null,
    {},
  ),
  invalid1(
    'a call that builds the name is reported',
    lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'declare function nameOf(x: number): string;',
      'export const a = (x: number) => withSpan(nameOf(x), work);',
      'export const b = (x: number) => withSpan(String(x), work);',
    ),
    [
      at('dynamicSpanName', 5, 42, 'nameOf(x)', undefined),
      at('dynamicSpanName', 6, 42, 'String(x)', undefined),
    ],
    null,
    {},
  ),
  invalid1(
    'a renamed import of `withSpan` is recognised',
    lines(
      "import { withSpan as span } from '@better-effect/opentelemetry';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'export const step = (n: number) => span(`step-${n}`, work);',
    ),
    [at('dynamicSpanName', 4, 41, '`step-${n}`', undefined)],
    null,
    {},
  ),
  invalid1(
    'a dynamic op name in the curried definition form is reported',
    lines(
      "import { op } from '@better-effect/core';",
      'export const make = (n: number) => op<{ errors: never }>(`run-${n}`)(async () => n);',
    ),
    [at('dynamicSpanName', 2, 58, '`run-${n}`', undefined)],
    null,
    {},
  ),
  invalid1(
    'a concatenation in the curried definition form is reported',
    lines(
      "import { op } from '@better-effect/core';",
      'declare const prefix: string;',
      'export const make2 = (n: string) => op(prefix + n)(async () => 1);',
    ),
    [at('dynamicSpanName', 3, 40, 'prefix + n', undefined)],
    null,
    {},
  ),
  invalid1(
    'same diagnostics in every host',
    lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'export const profile = (user: { id: string }) => withSpan(`user-${user.id}`, work);',
    ),
    [at('dynamicSpanName', 4, 59, '`user-${user.id}`', undefined)],
    null,
    {},
  ),
  invalid1(
    '[SPW-16] the imported call is reported and the call of a parameter in the same file is not',
    lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      'declare const work: unknown;',
      "export const load = (id: string) => withSpan('load-' + id, work);",
      "export const hidden = (withSpan: (name: string) => string, id: string) => withSpan('load-' + id);",
    ),
    [at('dynamicSpanName', 3, 46, "'load-' + id", undefined)],
    null,
    {},
  ),
  invalid1(
    '[SPW-17] [regression] a member of the kit namespace is recognised',
    lines(
      "import * as otel from '@better-effect/kit/opentelemetry';",
      'declare const work: unknown;',
      "export const load = (id: string) => otel.withSpan('load-' + id, work);",
    ),
    [at('dynamicSpanName', 3, 51, "'load-' + id", undefined)],
    null,
    {},
  ),
  invalid1(
    '[SPW-18] [regression] a local type of the same name does not hide the import',
    lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      'declare const work: unknown;',
      'export function load(id: string) {',
      '  type withSpan = string;',
      "  return withSpan('load-' + id, work);",
      '}',
    ),
    [at('dynamicSpanName', 5, 19, "'load-' + id", undefined)],
    null,
    {},
  ),
  invalid1(
    '[SPW-44] [regression] an optional call of the import is recognised',
    lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      'declare const work: unknown;',
      "export const load = (id: string) => withSpan?.('load-' + id, work);",
    ),
    [at('dynamicSpanName', 3, 48, "'load-' + id", undefined)],
    null,
    {},
  ),
  ...DEFAULT_CASES.map(({ title, importLine, source, column }) =>
    invalid1(
      title,
      lines(importLine, 'declare const id: string, work: never;', source),
      [at('dynamicSpanName', 3, column, "'load-' + id", undefined)],
      null,
      {},
    ),
  ),
];

runRuleCases(NAME, noDynamicSpanNameRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-dynamic-span-name options', () => {
  it('[no-dynamic-span-name] the rule has no options: none is accepted, any object is rejected', () => {
    expect(acceptsOptions(NAME, noDynamicSpanNameRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noDynamicSpanNameRule, [{ unknown: true }])).toBe(false);
  });
});
