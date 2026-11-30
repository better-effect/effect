import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { RuleTester as EslintRuleTester } from 'eslint';
import type { Rule } from 'eslint';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import tseslint from 'typescript-eslint';
import type { YagniRule } from '../src/kit/create-rule.ts';

/** Directory of the typed-fixture project (strict tsconfig plus module shims). */
export const TYPED_FIXTURE_DIR: string = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'typed',
);

/** A source text a rule must accept. */
export interface ValidCase {
  readonly name?: string;
  readonly code: string;
  readonly options?: unknown[];
  readonly filename?: string;
}

/** A source text a rule must report, optionally with the fixed output. */
export interface InvalidCase extends ValidCase {
  /** Expected diagnostics by message id (count is `errors.length`). */
  readonly errors: ReadonlyArray<{
    readonly messageId: string;
    readonly data?: Record<string, unknown>;
  }>;
  /** Expected output after one fix pass; omit when the rule only reports or suggests. */
  readonly output?: string | null;
  /** True when the output legitimately still contains a diagnostic of this rule (needs more passes). */
  readonly followUp?: boolean;
}

/** One case table shared by every host. */
export interface RuleCases {
  readonly valid: readonly ValidCase[];
  readonly invalid: readonly InvalidCase[];
}

/** Harness options. */
export interface RunOptions {
  /** Hosts to run; `oxlint` is skipped for typed tables (oxlint has no type information). */
  readonly hosts: ReadonlyArray<'eslint' | 'oxlint'>;
  /** Typed table: ESLint runs with `projectService` against the typed fixture project. */
  readonly typed?: boolean;
}

function withIdempotency(cases: RuleCases): { valid: ValidCase[]; invalid: InvalidCase[] } {
  const valid: ValidCase[] = [];
  const seen = new Set<string>();
  const add = (candidate: ValidCase): void => {
    const key = JSON.stringify([candidate.code, candidate.options, candidate.filename]);
    if (seen.has(key)) return;
    seen.add(key);
    valid.push(candidate);
  };
  for (const entry of cases.valid) add(entry);
  for (const entry of cases.invalid) {
    if (typeof entry.output !== 'string' || entry.followUp === true || entry.output === entry.code)
      continue;
    add({
      name: `idempotent: output of ${entry.name ?? entry.code}`,
      code: entry.output,
      ...(entry.options === undefined ? {} : { options: entry.options }),
      ...(entry.filename === undefined ? {} : { filename: entry.filename }),
    });
  }
  return { valid, invalid: [...cases.invalid] };
}

function typedFilename(candidate: { readonly filename?: string }): string {
  return candidate.filename ?? join(TYPED_FIXTURE_DIR, 'file.ts');
}

/** Host-facing copy of an invalid case: `followUp` is harness-only metadata and ESLint rejects unknown keys. */
function forHost(entry: InvalidCase): Omit<InvalidCase, 'followUp' | 'errors'> & {
  errors: InvalidCase['errors'][number][];
} {
  return {
    code: entry.code,
    errors: [...entry.errors],
    ...(entry.name === undefined ? {} : { name: entry.name }),
    ...(entry.options === undefined ? {} : { options: entry.options }),
    ...(entry.filename === undefined ? {} : { filename: entry.filename }),
    ...(entry.output === undefined ? {} : { output: entry.output }),
  };
}

/**
 * Runs one case table under the ESLint RuleTester and the oxlint RuleTester, both bound to rstest, and adds
 * an idempotency valid case for every invalid case that has a string output (D-YE-05).
 */
export function runRuleCases(
  name: string,
  rule: YagniRule,
  cases: RuleCases,
  options: RunOptions,
): void {
  const { valid, invalid } = withIdempotency(cases);
  const typed = options.typed === true;

  if (options.hosts.includes('eslint')) {
    EslintRuleTester.describe = describe;
    EslintRuleTester.it = it;
    EslintRuleTester.itOnly = it;
    const plugin = eslintCompatPlugin({
      meta: { name: 'better-effect-lint-harness' },
      rules: { [name]: rule },
    });
    const eslintRule = plugin.rules[name] as unknown as Rule.RuleModule;
    const tester = new EslintRuleTester({
      languageOptions: {
        parser: tseslint.parser,
        ...(typed
          ? {
              parserOptions: {
                projectService: true,
                tsconfigRootDir: TYPED_FIXTURE_DIR,
              },
            }
          : {}),
      },
    });
    tester.run(`${name} (eslint)`, eslintRule, {
      valid: valid.map((entry) => (typed ? { ...entry, filename: typedFilename(entry) } : entry)),
      invalid: invalid.map((entry) => ({
        ...forHost(entry),
        ...(typed ? { filename: typedFilename(entry) } : {}),
      })),
    } as Parameters<EslintRuleTester['run']>[2]);
  }

  if (options.hosts.includes('oxlint') && !typed) {
    OxlintRuleTester.describe = describe;
    OxlintRuleTester.it = it;
    OxlintRuleTester.itOnly = it;
    const tester = new OxlintRuleTester({
      eslintCompat: true,
      languageOptions: { parserOptions: { lang: 'ts' } },
    });
    tester.run(`${name} (oxlint)`, rule, {
      valid,
      invalid: invalid.map(forHost),
    } as Parameters<OxlintRuleTester['run']>[2]);
  }
}
