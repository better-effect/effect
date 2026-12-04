import { describe, expect, it } from '@rstest/core';
import { defineRule, eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { plugin } from '../src/index.ts';

interface Fixture {
  readonly rule: string;
  readonly code: string;
  readonly options?: readonly unknown[];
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
  readonly ast: {
    readonly comments: ReadonlyArray<{ readonly value: string }>;
    readonly tokens: ReadonlyArray<{ readonly range: readonly [number, number] }>;
  };
}

interface CommentParser {
  parseForESLint(code: string, options: Readonly<Record<string, unknown>>): Parsed;
}

const commentParser = tseslint.parser as unknown as CommentParser;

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

function parsed(code: string): Parsed | undefined {
  try {
    return commentParser.parseForESLint(code, { comment: true, tokens: true, range: true });
  } catch {
    return undefined;
  }
}

function gapsOf(code: string): number[] {
  const tokens = parsed(code)?.ast.tokens ?? [];
  return [0, ...tokens.slice(1).map((token) => token.range[0]), code.length];
}

function rewrite(rules: Rules, fixture: Fixture, code: string): string {
  const id = `be/${fixture.rule}`;
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules } },
      rules: { [id]: ['error', ...(fixture.options ?? [])] },
    },
  ];
  return new Linter().verifyAndFix(code, config, FILENAME).output;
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
    const comments = parsed(rewrite(rules, fixture, marked))?.ast.comments;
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

const sweptRules = plugin.rules as unknown as Rules;

describe('migrate rules keep comments', () => {
  it('[MK-01] [regression] has a fixture for every migrate rule of the plugin', () => {
    const migrating = Object.keys(plugin.rules).filter((name) => name.startsWith(MIGRATE));
    expect(FIXTURES.map((fixture) => fixture.rule).toSorted()).toEqual(migrating.toSorted());
  });

  it.each(FIXTURES)('[MK-02] $rule keeps a block comment from every position', (fixture) => {
    expect(sweep(sweptRules, fixture, blockComment)).toEqual([]);
  });

  it.each(FIXTURES)('[MK-03] $rule keeps a line comment from every position', (fixture) => {
    expect(sweep(sweptRules, fixture, lineComment)).toEqual([]);
  });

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
    const failures = sweep(
      compat.rules as unknown as Rules,
      { rule, code: 'old(a);' },
      blockComment,
    );
    expect(failures.map((failure) => `${failure.rule} ${failure.kind} ${failure.comment}`)).toEqual(
      ['migrate-probe dropped kept1', 'migrate-probe dropped kept2', 'migrate-probe dropped kept3'],
    );
  });
});
