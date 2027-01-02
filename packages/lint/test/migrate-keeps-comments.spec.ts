import { describe, expect, it } from '@rstest/core';
import { defineRule, eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { ESLint, Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rulesOf } from './harness.ts';

interface Fixture {
  readonly rule: string;
  readonly code: string;
  readonly options?: readonly unknown[];
  readonly filename?: string;
}

interface Failure {
  readonly rule: string;
  readonly kind: 'not rewritten' | 'dropped' | 'unparsable';
  readonly comment: string;
  readonly gap: number;
  readonly around: string;
}

type Marked = (marker: string) => string;

type Rules = NonNullable<ESLint.Plugin['rules']>;

interface Parsed {
  readonly comments: readonly { readonly value: string }[];
  readonly tokenStarts: readonly number[];
}

const MIGRATE = 'migrate-';
const FILENAME = 'src/sample.ts';
const AROUND = 25;

const blockComment: Marked = (marker) => `/* ${marker} */`;
const lineComment: Marked = (marker) => `// ${marker}\n`;

const FIXTURES: readonly Fixture[] = [
  {
    rule: 'migrate-cache',
    code: "import { Cache, Duration, Effect, Exit } from 'effect';\nCache.get(cache, 'active');",
  },
  {
    rule: 'migrate-combinators',
    code: "import { Effect } from 'effect';\nrun(Effect.succeed(1));",
  },
  {
    rule: 'migrate-concurrency',
    code: "import { Effect } from 'effect';\nconst any = 1;\nEffect.race(a, b);",
  },
  {
    rule: 'migrate-error-handling',
    code: "import * as Fx from 'effect/Effect';\nFx.mapError(x, f);",
  },
  {
    rule: 'migrate-gen',
    code: "import { op } from '@better-effect/core';\nexport const a = op('a')(async ({ use }) => 1);",
  },
  { rule: 'migrate-imports', code: "import { pipe } from 'effect';\nexport const n = 1;" },
  {
    rule: 'migrate-logging',
    code: "import { Effect, Logger } from 'effect';\nconst note = Effect.log('hello');",
  },
  {
    rule: 'migrate-option',
    code: "import { Option } from 'effect';\ndeclare const a: Option.Option<string>;",
  },
  {
    rule: 'migrate-pipe',
    code: "import * as Effect from 'effect/Effect';\nx.pipe(Effect.map(f));",
  },
  {
    rule: 'migrate-promise-interop',
    code: "import { Effect } from 'effect';\nEffect.promise(() => send(r));",
  },
  {
    rule: 'migrate-resources',
    code: "import { Effect, Exit } from 'effect';\nEffect.ensuring(x, cleanup);",
  },
  {
    rule: 'migrate-run',
    code: 'export const r = provide(p, secrets);',
    options: [{ factoryMapImports: ['secrets'] }],
  },
  {
    rule: 'migrate-schedule',
    code: "import { Effect, Schedule } from 'effect';\nEffect.retry(x, { times });",
  },
  { rule: 'migrate-schema', code: "import * as S from 'effect/Schema';\nconst Name = S.String;" },
  {
    rule: 'migrate-services',
    code: "import { Layer } from 'effect';\nexport const start = <E>(layer: Layer.Layer<Services, E>) => build(layer);",
  },
  { rule: 'migrate-tagged-error', code: 'class Plain extends Data.Error {}' },
  {
    rule: 'migrate-time',
    code: "import { TestClock } from 'effect/testing';\nconst clock = TestClock.layer();",
  },
];

const RUN_BESIDE_REGEX: Fixture = {
  rule: 'migrate-run',
  code: "import { Effect } from 'effect';\nit('refuses', () => {\n  expect(() => Effect.runSync(requireKey(k))).toThrow(/test-mode key/);\n});",
  options: [{ opImports: ['requireKey'] }],
  filename: 'src/sample.test.ts',
};

const SCHEMA_BESIDE_DIVISION: Fixture = {
  rule: 'migrate-schema',
  code: "import { Schema } from 'effect';\nconst check = Schema.makeFilter<string>((value) => 1n / 0n === 1n || 'invalid');",
};

const RANDOM_DRAW: Fixture = {
  rule: 'migrate-time',
  code: "import { Random } from 'effect';\nconst draw = Random.nextIntBetween(1, 6);",
};

const RANDOM_SEED: Fixture = {
  rule: 'migrate-time',
  code: "import { Random } from 'effect';\nrun(Random.withSeed(program, 42), {});",
  filename: 'src/sample.test.ts',
};

const LATCH: Fixture = {
  rule: 'migrate-concurrency',
  code: "import { op } from '@better-effect/core';\nimport { Latch } from 'effect';\nconst g = Latch.makeUnsafe(true);\nconst work = op()(async ({ use }) => {\n  await use(g.release);\n  await use(g.await);\n  if (Latch.isOpen(g)) g.openUnsafe();\n});",
};

const SEMAPHORE: Fixture = {
  rule: 'migrate-concurrency',
  code: "import { op } from '@better-effect/core';\nimport { Semaphore } from 'effect';\nconst sem = Semaphore.makeUnsafe(2);\nconst work = op()(async ({ use }) => {\n  await use(sem.withPermits(2)(job));\n  return await use(Semaphore.withPermits(sem, 2, job));\n});",
};

function linted(
  plugins: Record<string, ESLint.Plugin>,
  rules: Linter.RulesRecord,
): Linter.Config[] {
  return [{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser }, plugins, rules }];
}

function parsed(code: string): Parsed | undefined {
  const seen: Parsed[] = [];
  const reader: Rule.RuleModule = {
    create: ({ sourceCode }) => ({
      Program: () => {
        seen.push({
          comments: sourceCode.getAllComments(),
          tokenStarts: sourceCode.ast.tokens.map((token) => token.range[0]),
        });
      },
    }),
  };
  const plugins = { probe: { rules: { reader } } };
  new Linter().verify(code, linted(plugins, { 'probe/reader': 'error' }), FILENAME);
  return seen[0];
}

function gapsOf(code: string): number[] {
  return [0, ...(parsed(code)?.tokenStarts.slice(1) ?? []), code.length];
}

function rewrite(rules: Rules, fixture: Fixture, code: string): string {
  const id = `be/${fixture.rule}`;
  const config = linted({ be: { rules } }, { [id]: ['error', ...(fixture.options ?? [])] });
  return new Linter().verifyAndFix(code, config, fixture.filename ?? FILENAME).output;
}

function unfixed(rules: Rules, fixture: Fixture, comment: Marked): number[] {
  const { code } = fixture;
  return gapsOf(code).filter((gap, index) => {
    const marker = `kept${String(index)}`;
    const marked = `${code.slice(0, gap)}${comment(marker)}${code.slice(gap)}`;
    if (parsed(marked) === undefined) return false;
    const output = rewrite(rules, fixture, marked);
    const kept = parsed(output)?.comments.filter((found) => found.value.trim() === marker);
    return output === marked || kept?.length !== 1;
  });
}

function sweep(rules: Rules, fixture: Fixture, comment: Marked): Failure[] {
  const { rule, code } = fixture;
  const failures: Failure[] = [];
  if (rewrite(rules, fixture, code) === code) {
    failures.push({ rule, kind: 'not rewritten', comment: '', gap: 0, around: code });
  }
  for (const [index, gap] of gapsOf(code).entries()) {
    const marker = `kept${String(index)}`;
    const marked = `${code.slice(0, gap)}${comment(marker)}${code.slice(gap)}`;
    if (parsed(marked) === undefined) continue;
    const comments = parsed(rewrite(rules, fixture, marked))?.comments;
    const failure = {
      rule,
      comment: marker,
      gap,
      around: code.slice(Math.max(0, gap - AROUND), gap + AROUND),
    };
    if (comments === undefined) failures.push({ ...failure, kind: 'unparsable' });
    else if (!comments.some((found) => found.value.trim() === marker)) {
      failures.push({ ...failure, kind: 'dropped' });
    }
  }
  return failures;
}

const sweptRules = rulesOf(plugin);

describe('migrate rules keep comments', () => {
  it('[MK-01] [regression] has a fixture for every migrate rule of the plugin', () => {
    const migrating = Object.keys(plugin.rules).filter((name) => name.startsWith(MIGRATE));
    expect(FIXTURES.map((fixture) => fixture.rule).toSorted()).toStrictEqual(migrating.toSorted());
  });

  for (const fixture of FIXTURES) {
    it(`[MK-02] ${fixture.rule} keeps a block comment from every position`, () => {
      expect(sweep(sweptRules, fixture, blockComment)).toStrictEqual([]);
    });
  }

  for (const fixture of FIXTURES) {
    it(`[MK-03] ${fixture.rule} keeps a line comment from every position`, () => {
      expect(sweep(sweptRules, fixture, lineComment)).toStrictEqual([]);
    });
  }

  it('[MK-04] [regression] names the rule and the comment a rewrite drops', () => {
    const rule = 'migrate-probe';
    const probe = defineRule({
      meta: { type: 'suggestion', fixable: 'code', schema: [], messages: { site: 'site' } },
      createOnce: (context) => ({
        CallExpression(call) {
          if (call.callee.type !== 'Identifier' || call.callee.name !== 'old') return;
          context.report({
            node: call,
            messageId: 'site',
            fix: (fixer) => fixer.replaceText(call, 'next()'),
          });
        },
      }),
    });
    const compat = eslintCompatPlugin({ meta: { name: 'be' }, rules: { [rule]: probe } });
    const failures = sweep(rulesOf(compat), { rule, code: 'old(a);' }, blockComment);
    expect(
      failures.map((failure) => `${failure.rule} ${failure.kind} ${failure.comment}`),
    ).toStrictEqual([
      'migrate-probe dropped kept1',
      'migrate-probe dropped kept2',
      'migrate-probe dropped kept3',
    ]);
  });

  it('[MK-05] migrate-run keeps its fix and the comment beside a regular expression', () => {
    expect([
      unfixed(sweptRules, RUN_BESIDE_REGEX, blockComment),
      unfixed(sweptRules, RUN_BESIDE_REGEX, lineComment),
    ]).toStrictEqual([[], []]);
  });

  it('[MK-06] migrate-schema keeps its fix and the comment beside a division', () => {
    expect([
      unfixed(sweptRules, SCHEMA_BESIDE_DIVISION, blockComment),
      unfixed(sweptRules, SCHEMA_BESIDE_DIVISION, lineComment),
    ]).toStrictEqual([[], []]);
  });

  it('[MK-362-1] migrate-time keeps its fix and the comment in a random draw and a seed', () => {
    const lost = [RANDOM_DRAW, RANDOM_SEED].flatMap((fixture) =>
      [blockComment, lineComment].map((comment) => unfixed(sweptRules, fixture, comment)),
    );
    expect(lost).toStrictEqual([[], [], [], []]);
  });

  it('[MK-354-1] migrate-concurrency keeps a comment from every position of a latch', () => {
    const lost = [blockComment, lineComment].map((comment) => sweep(sweptRules, LATCH, comment));
    expect(lost).toStrictEqual([[], []]);
  });

  it('[MK-5809-1] migrate-concurrency keeps a comment from every position of a semaphore', () => {
    const lost = [blockComment, lineComment].map((comment) =>
      sweep(sweptRules, SEMAPHORE, comment),
    );
    expect(lost).toStrictEqual([[], []]);
  });
});
