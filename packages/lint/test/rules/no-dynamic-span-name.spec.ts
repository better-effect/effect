import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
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
];

runRuleCases(NAME, noDynamicSpanNameRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-dynamic-span-name options', () => {
  it('[no-dynamic-span-name] the rule has no options: none is accepted, any object is rejected', () => {
    expect(acceptsOptions(NAME, noDynamicSpanNameRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noDynamicSpanNameRule, [{ unknown: true }])).toBe(false);
  });
});
