import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rulesOf } from './harness.ts';

interface Probe {
  readonly rule: string;
  readonly name: string;
  readonly hidden: string;
  readonly body: string;
  readonly filename?: string;
}

const orDie = (typeArgument: string): Probe => ({
  rule: 'migrate-combinators',
  name: 'op',
  hidden: 'e',
  body: `export const sample = Effect.orDie<${typeArgument}, Error, never>(program);`,
});

const PROBES: readonly Probe[] = [
  ...[
    "'const e'",
    '"using e"',
    "'(e) => 1'",
    "'({ use: e }) => 1'",
    "'const e; const e'",
    "'(e) {'",
    '<const e>(x: e) => e',
  ].map(orDie),
  {
    rule: 'migrate-services',
    name: 'provide',
    hidden: 'use',
    body: [
      'const runtime = ManagedRuntime.make(layer);',
      "export const sample = () => runtime.runPromise<'({ use }) => 1', Error>(program);",
    ].join('\n'),
  },
  {
    rule: 'migrate-run',
    name: 'provide',
    hidden: 'use',
    body: "export const sample = () => run<'const use'>(program, { store: () => impl });",
  },
  {
    rule: 'migrate-error-handling',
    name: 'causeOf',
    hidden: 'use',
    body: "export const sample = Effect.catchCause(program, (cause: Cause.Cause<'using use'>) => { report(Cause.squash(cause)); return Effect.succeed(1); });",
  },
  {
    rule: 'migrate-run',
    name: 'run',
    hidden: 'result',
    body: [
      'export async function sample(id: string) {',
      "  return Effect.runPromise<'const result', never>(Effect.match(load(id), { onSuccess: render, onFailure: renderError }));",
      '}',
    ].join('\n'),
  },
  {
    rule: 'migrate-resources',
    name: 'resource',
    hidden: 'finalizer',
    body: [
      'export const sample = op()(async ({ use }) => {',
      "  await use(Effect.addFinalizer(() => Effect.sync<'using finalizer'>(() => audit())));",
      '  return await use(query());',
      '});',
    ].join('\n'),
  },
  {
    rule: 'migrate-run',
    name: 'unwrap',
    hidden: 'r',
    body: "export const sample = await Effect.runPromise(Effect.flip<'(r) => 1', Error, never>(program));",
    filename: 'src/sample.test.ts',
  },
];

const LABELS: readonly string[] = ['using op for checkout', 'const op', '(op) => 1'];

const fileOf = (imported: string, body: string): string =>
  [
    "import { Cause, Effect, ManagedRuntime } from 'effect';",
    `import { ${imported} } from '@better-effect/core';`,
    body,
    '',
  ].join('\n');

function migrated(rule: string, code: string, filename = 'src/sample.ts') {
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules: rulesOf(plugin) } },
      rules: { [`be/${rule}`]: 'error' },
    },
  ];
  const { output, messages } = new Linter().verifyAndFix(code, config, filename);
  return { output, reported: messages.length > 0 };
}

describe('probe of type syntax and literal text', () => {
  for (const [index, { rule, name, hidden, body, filename }] of PROBES.entries()) {
    it(`withholds the fix of row ${index}`, () => {
      const code = fileOf(`${name} as ${hidden}`, body);

      expect(migrated(rule, code, filename)).toStrictEqual({ output: code, reported: true });
    });

    it(`writes the fix of row ${index} with another alias`, () => {
      const code = fileOf(`${name} as supply`, body);

      expect(migrated(rule, code, filename).output).toContain('supply(');
    });
  }

  for (const label of LABELS) {
    it(`keeps the fix beside the span label ${label}`, () => {
      const code = fileOf(
        'op',
        `export const sample = Effect.withSpan(Effect.succeed(1), '${label}');`,
      );

      expect(migrated('migrate-combinators', code).output).not.toBe(code);
    });
  }
});
