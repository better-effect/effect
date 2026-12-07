import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noDynamicSpanNameRule } from '../../src/rules/no-dynamic-span-name.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-dynamic-span-name';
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
    name: '[no-dynamic-span-name] valid, a literal name',
    code: lines(
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      "export const load3 = () => traced('load', work);",
    ),
  },
  {
    name: '[no-dynamic-span-name] valid, a constant identifier or a member access is not judged',
    code: lines(
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'declare const NAMES: { readonly load: string };',
      "const NAME = 'load';",
      'export const a2 = () => traced(NAME, work);',
      'export const b2 = () => traced(NAMES.load, work);',
    ),
  },
  {
    name: '[no-dynamic-span-name] valid, a template literal without substitution and a concatenation of literals are constants',
    code: lines(
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'export const a3 = () => traced(`load`, work);',
      "export const b3 = () => traced('load' + '-all', work);",
    ),
  },
  {
    name: '[no-dynamic-span-name] valid, a `traced` of another library is not judged',
    code: lines(
      "import { traced } from 'some-tracing-lib';",
      'export const load4 = (id: string) => traced(`load-${id}`, () => id);',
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
    name: '[no-dynamic-span-name] exceptional, a conditional or a spread name is not reported',
    code: lines(
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'declare const flag: boolean;',
      'declare const args: [string, Op<string>];',
      "export const a5 = () => traced(flag ? 'fast' : 'slow', work);",
      'export const b5 = () => traced(...args);',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'a template literal with a substitution in `traced` is reported',
    lines(
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'export const load = (id: string) => traced(`load-${id}`, work);',
    ),
    [at('dynamicSpanName', 4, 44, '`load-${id}`', undefined)],
    null,
    {},
  ),
  invalid1(
    'a string concatenation with a run-time operand is reported',
    lines(
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      "export const load2 = (id: string) => traced('load-' + id, work);",
    ),
    [at('dynamicSpanName', 4, 45, "'load-' + id", undefined)],
    null,
    {},
  ),
  invalid1(
    'a call that builds the name is reported',
    lines(
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'declare function nameOf(x: number): string;',
      'export const a = (x: number) => traced(nameOf(x), work);',
      'export const b = (x: number) => traced(String(x), work);',
    ),
    [
      at('dynamicSpanName', 5, 40, 'nameOf(x)', undefined),
      at('dynamicSpanName', 6, 40, 'String(x)', undefined),
    ],
    null,
    {},
  ),
  invalid1(
    'a renamed import of `traced` is recognised',
    lines(
      "import { traced as span } from '@better-effect/otel';",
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
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const work: Op<string>;',
      'export const profile = (user: { id: string }) => traced(`user-${user.id}`, work);',
    ),
    [at('dynamicSpanName', 4, 57, '`user-${user.id}`', undefined)],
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
