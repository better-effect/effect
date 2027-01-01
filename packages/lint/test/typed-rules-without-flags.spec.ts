import { ok } from 'node:assert';
import { join } from 'node:path';
import { isRecordOrArray } from '@better-effect/kernel/guards';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../src/kit/create-rule.ts';
import { noFloatingOpRule } from '../src/rules/no-floating-op.ts';
import { noLeakyFailureBodyRule } from '../src/rules/no-leaky-failure-body.ts';
import { noRetryIfRule } from '../src/rules/no-retry-if.ts';
import { noUnmappedFailureRule } from '../src/rules/no-unmapped-failure.ts';
import { TYPED_FIXTURE_DIR } from './harness.ts';

type RuleName = 'no-floating-op' | 'no-leaky-failure-body' | 'no-retry-if' | 'no-unmapped-failure';

const lines = (...rows: readonly string[]): string => rows.join('\n');

const RETRY_DECLARATIONS: readonly string[] = [
  "import { retry } from '@better-effect/schedule';",
  "import type { Op } from '@better-effect/core';",
  'interface Page { readonly title: string }',
  "class HttpError extends Error { readonly name = 'HttpError' as const; readonly status: number = 500 }",
  "class RateLimitError extends Error { readonly name = 'RateLimitError' as const }",
  'declare const load: Op<Page, HttpError | RateLimitError>;',
];

const retried = (predicate: string): string =>
  lines(
    ...RETRY_DECLARATIONS,
    `export const safe = retry(load, { times: 3, retryIf: ${predicate} });`,
  );

const ROUTE =
  'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;';

interface Reported {
  readonly rule: YagniRule;
  readonly code: string;
}

const REPORTED: Readonly<Record<RuleName, Reported>> = {
  'no-floating-op': {
    rule: noFloatingOpRule,
    code: lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare function verify(id: string): Op<void, never, {}>;',
      'export const main = op()(async ({ use }) => {',
      "  verify('a');",
      '});',
    ),
  },
  'no-leaky-failure-body': {
    rule: noLeakyFailureBodyRule,
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string; readonly id: string }",
      "interface NotFound { readonly _tag: 'NotFound'; readonly id: string }",
      'declare const getUser: Op<string, DbError | NotFound>;',
      ROUTE,
      'opRoute(getUser, { failures: { DbError: 500, NotFound: 404 } });',
    ),
  },
  'no-retry-if': {
    rule: noRetryIfRule,
    code: retried('(outcome: HttpError | RateLimitError) => true'),
  },
  'no-unmapped-failure': {
    rule: noUnmappedFailureRule,
    code: lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      'declare const getUser: Op<string, NotFound>;',
      ROUTE,
      'opRoute(getUser, { failures: {} as any });',
    ),
  },
};

const UNKNOWN_PREDICATE: Reported = {
  rule: noRetryIfRule,
  code: retried('(value: unknown) => true'),
};

const UNKNOWN_ERROR: Reported = {
  rule: noLeakyFailureBodyRule,
  code: lines(
    "import type { Op } from '@better-effect/core';",
    'declare const loose: Op<string, unknown>;',
    ROUTE,
    'opRoute(loose, { failures: { DbError: 500 } });',
  ),
};

interface TypedProgram {
  getTypeChecker: () => object;
}

type Parsed = Pick<Linter.ESLintParseResult, 'ast'> & {
  readonly services: { readonly program: TypedProgram };
};

interface TypedParser {
  parseForESLint: (code: string, options: unknown) => Parsed;
}

function isTypedParser(value: unknown): value is TypedParser {
  return typeof value === 'object' && value !== null && 'parseForESLint' in value;
}

function typedParser(): TypedParser {
  const parser: unknown = tseslint.parser;
  ok(isTypedParser(parser));
  return parser;
}

const TYPED_PARSER = typedParser();

function parserHiding(hidden: string | undefined): Linter.Parser {
  const parseForESLint = (code: string, options: unknown) => {
    const parsed = TYPED_PARSER.parseForESLint(code, options);
    const { program } = parsed.services;
    const checker = {
      ...program.getTypeChecker(),
      ...(hidden === undefined ? {} : { [hidden]: undefined }),
    };
    return {
      ...parsed,
      services: { ...parsed.services, program: { ...program, getTypeChecker: () => checker } },
    };
  };
  return { parseForESLint };
}

function isPlugin(value: unknown): value is ESLint.Plugin {
  return isRecordOrArray(value);
}

function reportsOf({ rule, code }: Reported, hidden?: string): readonly string[] {
  const plugin = eslintCompatPlugin({ meta: { name: 'hidden' }, rules: { probe: rule } });
  ok(isPlugin(plugin));
  const messages = new Linter({ cwd: TYPED_FIXTURE_DIR }).verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: parserHiding(hidden),
          parserOptions: { projectService: true, tsconfigRootDir: TYPED_FIXTURE_DIR },
        },
        plugins: { hidden: plugin },
        rules: { 'hidden/probe': 'error' },
      },
    ],
    { filename: join(TYPED_FIXTURE_DIR, 'file.ts') },
  );
  return messages.map((message) => message.ruleId ?? message.message);
}

const ONE_REPORT: readonly string[] = ['hidden/probe'];

const RULES: readonly RuleName[] = [
  'no-floating-op',
  'no-leaky-failure-body',
  'no-retry-if',
  'no-unmapped-failure',
];

describe('typed rules with every known type available', () => {
  for (const name of RULES) {
    it(`[TW-01] [regression] ${name} reports its case once`, () => {
      expect(reportsOf(REPORTED[name])).toStrictEqual(ONE_REPORT);
    });
  }
});

describe('typed rules on a checker without getAnyType', () => {
  for (const name of ['no-leaky-failure-body', 'no-retry-if', 'no-unmapped-failure'] as const) {
    it(`[TW-02] ${name} reports nothing and does not throw`, () => {
      expect(reportsOf(REPORTED[name], 'getAnyType')).toStrictEqual([]);
    });
  }

  it('[TW-03] [regression] no-floating-op reports as before', () => {
    expect(reportsOf(REPORTED['no-floating-op'], 'getAnyType')).toStrictEqual(ONE_REPORT);
  });
});

describe('typed rules on a checker without getNeverType or getNumberType', () => {
  for (const getter of ['getNeverType', 'getNumberType']) {
    it(`[TW-04] without ${getter} no-leaky-failure-body reports nothing and does not throw`, () => {
      expect(reportsOf(REPORTED['no-leaky-failure-body'], getter)).toStrictEqual([]);
    });

    for (const name of ['no-retry-if', 'no-unmapped-failure'] as const) {
      it(`[TW-05] [regression] without ${getter} ${name} reports as before`, () => {
        expect(reportsOf(REPORTED[name], getter)).toStrictEqual(ONE_REPORT);
      });
    }
  }
});

describe('typed rules on a checker without getUnknownType', () => {
  for (const name of RULES) {
    it(`[TW-06] [regression] ${name} reports as before`, () => {
      expect(reportsOf(REPORTED[name], 'getUnknownType')).toStrictEqual(ONE_REPORT);
    });
  }

  it('[TW-07] [regression] an unknown predicate parameter stays unreported', () => {
    expect(reportsOf(UNKNOWN_PREDICATE, 'getUnknownType')).toStrictEqual([]);
  });

  it('[TW-08] [regression] an unknown error type stays unreported', () => {
    expect(reportsOf(UNKNOWN_ERROR, 'getUnknownType')).toStrictEqual([]);
  });
});
