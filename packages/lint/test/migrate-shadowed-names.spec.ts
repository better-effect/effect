import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rulesOf } from './harness.ts';

interface Site {
  readonly rule: string;
  readonly name: string;
  readonly call: string;
}

interface Callback {
  readonly rule: string;
  readonly name: string;
  readonly body: (param: string) => string;
}

interface Migrated {
  readonly output: string;
  readonly reported: boolean;
}

const FILENAME = 'src/sample.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const SITES: readonly Site[] = [
  { rule: 'migrate-run', name: 'run', call: 'Effect.runPromiseExit(program)' },
  { rule: 'migrate-combinators', name: 'map', call: 'Effect.asVoid(program)' },
  { rule: 'migrate-concurrency', name: 'any', call: 'Effect.race(first, second)' },
  { rule: 'migrate-concurrency', name: 'timeout', call: 'Effect.timeout(program, 100)' },
  {
    rule: 'migrate-error-handling',
    name: 'recover',
    call: "Effect.catchTag(program, 'Missing', () => Effect.succeed(1))",
  },
  { rule: 'migrate-schedule', name: 'retry', call: 'Effect.retry(program, { times: 3 })' },
  { rule: 'migrate-time', name: 'op', call: 'Effect.sleep(100)' },
  {
    rule: 'migrate-gen',
    name: 'op',
    call: 'Effect.gen(function* () { return yield* program; })',
  },
  { rule: 'migrate-promise-interop', name: 'airlock', call: 'Effect.promise(() => send())' },
  { rule: 'migrate-logging', name: 'op', call: "Effect.log('hello')" },
];

const CALLBACKS: readonly Callback[] = [
  {
    rule: 'migrate-error-handling',
    name: 'op',
    body: (param) =>
      `export const sample = Effect.catchTags(program, { ['Missing']: (${param}) => Effect.fail(new Gone(${param})) });`,
  },
  {
    rule: 'migrate-run',
    name: 'causeOf',
    body: (param) =>
      lines(
        'export async function sample() {',
        '  const exit = await Effect.runPromiseExit(program);',
        `  return items.map((${param}) => Cause.squash(exit.cause));`,
        '}',
      ),
  },
  {
    rule: 'migrate-resources',
    name: 'resource',
    body: (param) =>
      `export const sample = Effect.acquireUseRelease(open(), (${param}) => read(${param}), () => Effect.sync(() => close()));`,
  },
  {
    rule: 'migrate-error-handling',
    name: 'causeOf',
    body: (param) =>
      `export const sample = Effect.catchCause(program, (cause) => { items.forEach((${param}) => report(Cause.squash(cause))); return Effect.succeed(1); });`,
  },
];

const fileOf = (name: string, body: string): string =>
  lines(
    "import { Cause, Effect } from 'effect';",
    `import { ${name} as start } from '@better-effect/core';`,
    body,
    '',
  );

const runtimeFileOf = (param: string): string =>
  lines(
    "import { ManagedRuntime } from 'effect';",
    "import { run as start } from '@better-effect/core';",
    'const runtime = ManagedRuntime.make(layer);',
    `export function sample(${param}: number) {`,
    '  return runtime.runPromise(program);',
    '}',
    '',
  );

function migrated(rule: string, code: string): Migrated {
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules: rulesOf(plugin) } },
      rules: { [`be/${rule}`]: 'error' },
    },
  ];
  const { output, messages } = new Linter().verifyAndFix(code, config, FILENAME);
  return { output, reported: messages.length > 0 };
}

describe('migrate rules and shadowed names', () => {
  for (const { rule, name, call } of SITES) {
    it(`[SHN-01] ${rule} reports without a fix when ${name} is shadowed`, () => {
      const code = fileOf(name, `export const sample = (start: number) => ${call};`);

      expect(migrated(rule, code)).toEqual({ output: code, reported: true });
    });

    it(`[SHN-02] [regression] ${rule} writes the imported ${name} when it is visible`, () => {
      const code = fileOf(name, `export const sample = (other: number) => ${call};`);

      expect(migrated(rule, code).output).toMatch(/=> .*\bstart\b/);
    });
  }

  for (const { rule, name, body } of CALLBACKS) {
    it(`[SHN-03] ${rule} reports without a fix when a callback parameter shadows ${name}`, () => {
      const code = fileOf(name, body('start'));

      expect(migrated(rule, code)).toEqual({ output: code, reported: true });
    });

    it(`[SHN-04] [regression] ${rule} writes the imported ${name} next to another parameter`, () => {
      const code = fileOf(name, body('other'));

      expect(migrated(rule, code).output).toMatch(/\bstart[(<]/);
    });
  }

  it('[SHN-05] [regression] a shadow in an operand that is copied unchanged keeps the fix', () => {
    const code = fileOf('map', 'export const sample = Effect.asVoid(build((start) => start));');
    const { output } = migrated('migrate-combinators', code);

    expect(output).toContain('start(build((start) => start)');
  });

  it('[SHN-06] a rewritten body that declares the name withholds the fix', () => {
    const code = fileOf(
      'op',
      'export const sample = Effect.gen(function* () { const start = yield* program; return start; });',
    );

    expect(migrated('migrate-gen', code)).toEqual({ output: code, reported: true });
  });

  it('[SHN-07] a fix that ends inside a function whose parameter shadows the name is withheld', () => {
    const code = runtimeFileOf('start');

    expect(migrated('migrate-services', code)).toEqual({ output: code, reported: true });
  });

  it('[SHN-08] [regression] a fix that ends inside a function with another parameter is written', () => {
    const { output } = migrated('migrate-services', runtimeFileOf('other'));

    expect(output).toContain('return start(');
  });
});
