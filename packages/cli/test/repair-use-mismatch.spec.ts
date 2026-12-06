import { describe, expect, it } from '@rstest/core';
import { fixSpecs } from '../src/repair-fixes.ts';
import type { FixContext } from '../src/repair-fixes.ts';
import {
  ARGUMENT_MISMATCH_CODE,
  diagnosticAt,
  opType,
  plainUseMismatch,
} from './support/use-diagnostics.ts';

const CONTEXT: FixContext = { file: 'src/a.ts', importStyle: 'packages', extension: '.ts' };
const OTHER_CODE = 2322;

const ERROR_SOURCE = [
  "import { op } from '@better-effect/core';",
  "class NotFound { readonly name = 'NotFound'; }",
  'export const load = (id: string) =>',
  '  op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound()));',
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  "  return await use(load('x'));",
  '});',
  '',
].join('\n');

const DEPS_SOURCE = [
  "import { op } from '@better-effect/core';",
  'export const query = (sql: string) =>',
  '  op<{ deps: { db: { run(sql: string): string } } }>()(async ({ deps }) => deps.db.run(sql));',
  'export const main = op<{ deps: { log: { info(m: string): void } } }>()(async ({ use }) => {',
  "  return await use(query('select 1'));",
  '});',
  '',
].join('\n');

const BOTH_SOURCE = [
  "import { op } from '@better-effect/core';",
  "class NotFound { readonly name = 'NotFound'; }",
  'export const load = (id: string) =>',
  '  op<{ errors: NotFound; deps: { db: { run(sql: string): string } } }>()(async ({ fail }) =>',
  '    fail(new NotFound()),',
  '  );',
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  "  return await use(load('x'));",
  '});',
  '',
].join('\n');

const MIXED_SOURCE = [
  "import { op, airlock } from '@better-effect/core';",
  "class NotFound { readonly name = 'NotFound'; }",
  "class DbError { readonly name = 'DbError'; }",
  'declare function read(signal: AbortSignal): Promise<string>;',
  'declare function write(signal: AbortSignal): Promise<string>;',
  'export const load = (id: string) =>',
  '  op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound()));',
  'export const count = (id: string) => op()(async () => 1);',
  'export const inline = op<{ errors: NotFound }>()(async ({ use }) => {',
  '  await use(airlock({ classify: () => new DbError() })((signal) => read(signal)));',
  '  return await use(airlock({ classify: () => new DbError() })((signal) => write(signal)));',
  '});',
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  "  await use(load('x'));",
  "  return await use(count('y'));",
  '});',
  '',
].join('\n');

const mismatch = (argumentType: string, parameterType: string, code = ARGUMENT_MISMATCH_CODE) => {
  const text = [
    `Argument of type '${argumentType}' is not assignable to parameter of type '${parameterType}'.`,
    "Type 'X' is not assignable to type 'Y'.",
  ].join('\n');
  return { text, code };
};

const errorMismatch = (needle: string, source: string) =>
  diagnosticAt(
    source,
    needle,
    plainUseMismatch({
      argument: opType('string', 'NotFound', '{}'),
      parameter: opType('string', 'never', '{}'),
      argumentErrors: 'NotFound',
      parameterErrors: 'never',
    }),
  );

const NO_CHANGE = '(no change)';

const fix = (source: string, ...found: ReturnType<typeof diagnosticAt>[]): string =>
  fixSpecs(source, found, CONTEXT) ?? NO_CHANGE;

const inlineAt = (needle: string, argumentType: string, parameterType: string) => {
  const { text, code } = mismatch(argumentType, parameterType);
  return diagnosticAt(MIXED_SOURCE, needle, text, code);
};

describe('repair reads the missing errors and deps of use from a plain mismatch message', () => {
  it('[UM-01] a missing error is added from a plain mismatch message', () => {
    const fixed = fix(ERROR_SOURCE, errorMismatch("load('x')", ERROR_SOURCE));
    expect(fixed).toContain('op<{ errors: ErrorOf<ReturnType<typeof load>> }>()');
    expect(fixed).toContain("import type { ErrorOf } from '@better-effect/core';");
  });

  it('[UM-02] a missing dep is added from a plain mismatch message', () => {
    const { text, code } = mismatch(
      opType('string', 'never', '{ db: { run(sql: string): string; }; }'),
      opType('string', 'never', '{ log: { info(m: string): void; }; }'),
    );
    const fixed = fix(DEPS_SOURCE, diagnosticAt(DEPS_SOURCE, "query('select 1')", text, code));
    expect(fixed).toContain(
      'deps: { log: { info(m: string): void } } & Deps<ReturnType<typeof query>>',
    );
    expect(fixed).not.toContain('errors:');
  });

  it('[UM-03] a message that lacks both widens errors and deps in one pass', () => {
    const { text, code } = mismatch(
      opType('string', 'NotFound', '{ db: { run(sql: string): string; }; }'),
      opType('string', 'never', '{}'),
    );
    const fixed = fix(BOTH_SOURCE, diagnosticAt(BOTH_SOURCE, "load('x')", text, code));
    expect(fixed).toContain('errors: ErrorOf<ReturnType<typeof load>>');
    expect(fixed).toContain('deps: Deps<ReturnType<typeof load>>');
  });

  it('[UM-04] an inline call names only the tags the parent lacks', () => {
    const fixed = fix(
      MIXED_SOURCE,
      inlineAt(
        'airlock({ classify: () => new DbError() })((signal) => read',
        opType('string', 'NotFound | DbError', '{}'),
        opType('string', 'NotFound', '{}'),
      ),
    );
    expect(fixed).toContain('export const inline = op<{ errors: NotFound | DbError }>()');
  });

  it('[UM-05] a tag that two uses both lack is added once', () => {
    const parameter = opType('string', 'NotFound', '{}');
    const argument = opType('string', 'NotFound | DbError', '{}');
    const fixed = fix(
      MIXED_SOURCE,
      inlineAt('read(signal)', argument, parameter),
      inlineAt('write(signal)', argument, parameter),
    );
    expect(fixed).toContain('export const inline = op<{ errors: NotFound | DbError }>()');
    expect(fixed).not.toContain('DbError | DbError');
  });

  it('[UM-06] a mismatch that differs only in the value type changes nothing', () => {
    const { text, code } = mismatch(
      opType('number', 'NotFound', '{}'),
      opType('string', 'NotFound', '{}'),
    );
    const fixed = fix(
      MIXED_SOURCE,
      errorMismatch("load('x')", MIXED_SOURCE),
      diagnosticAt(MIXED_SOURCE, "count('y')", text, code),
    );
    expect(fixed).toContain('typeof load');
    expect(fixed).not.toContain('typeof count');
  });

  it('[UM-07] an argument that is not an Op changes nothing', () => {
    const { text, code } = mismatch('Promise<number>', opType('string', 'never', '{}'));
    const fixed = fix(
      MIXED_SOURCE,
      errorMismatch("load('x')", MIXED_SOURCE),
      diagnosticAt(MIXED_SOURCE, "count('y')", text, code),
    );
    expect(fixed).toContain('typeof load');
    expect(fixed).not.toContain('typeof count');
  });

  it('[UM-08] the same text under another error code changes nothing', () => {
    const { text } = mismatch(opType('string', 'NotFound', '{}'), opType('string', 'never', '{}'));
    const fixed = fix(
      MIXED_SOURCE,
      errorMismatch("load('x')", MIXED_SOURCE),
      diagnosticAt(MIXED_SOURCE, "count('y')", text, OTHER_CODE),
    );
    expect(fixed).toContain('typeof load');
    expect(fixed).not.toContain('typeof count');
  });

  it('[UM-09] [regression] the old message literal is still read until the kernel drops it', () => {
    const legacy = diagnosticAt(
      ERROR_SOURCE,
      "load('x')",
      `Argument of type 'Op<string, NotFound, {}>' is not assignable to parameter of type '"use: error not declared: NotFound"'.`,
    );
    const fixed = fix(ERROR_SOURCE, legacy);
    expect(fixed).toContain('op<{ errors: ErrorOf<ReturnType<typeof load>> }>()');
  });

  it('[UM-10] a truncated message tries both kinds from the source and a second pass changes nothing', () => {
    const { text, code } = mismatch(
      opType('string', 'NotFound | ... 3 more ...', '{ db: { run(sql: string): string; }; }'),
      opType('string', 'never', '{}'),
    );
    const found = diagnosticAt(BOTH_SOURCE, "load('x')", text, code);
    const fixed = fix(BOTH_SOURCE, found);
    expect(fixed).toContain('errors: ErrorOf<ReturnType<typeof load>>');
    expect(fixed).toContain('deps: Deps<ReturnType<typeof load>>');
    expect(fix(fixed, found)).toBe(NO_CHANGE);
  });

  it('[UM-11] a default-elided third type argument reads as no deps', () => {
    const { text, code } = mismatch(opType('string', 'NotFound'), opType('string'));
    const fixed = fix(ERROR_SOURCE, diagnosticAt(ERROR_SOURCE, "load('x')", text, code));
    expect(fixed).toContain('op<{ errors: ErrorOf<ReturnType<typeof load>> }>()');
    expect(fixed).not.toContain('deps:');
  });

  it('[UM-12] a tag that is a literal object type is not split at its inner bar and is not written', () => {
    const inline = inlineAt(
      'airlock({ classify: () => new DbError() })((signal) => read',
      opType('string', "{ readonly name: 'A' | 'B'; }", '{}'),
      opType('string', 'NotFound', '{}'),
    );
    const fixed = fix(MIXED_SOURCE, errorMismatch("load('x')", MIXED_SOURCE), inline);
    expect(fixed).toContain('typeof load');
    expect(fixed).not.toContain("'A'");
    expect(fixed).not.toContain('| A');
  });

  it('[UM-13] a dep with a method member is read as one key', () => {
    const { text, code } = mismatch(
      opType('string', 'never', '{ db: { run(sql: string): string; transact(): void; }; }'),
      opType('string', 'never', '{ log: { info(m: string): void; }; }'),
    );
    const fixed = fix(DEPS_SOURCE, diagnosticAt(DEPS_SOURCE, "query('select 1')", text, code));
    expect(fixed).toContain('& Deps<ReturnType<typeof query>>');
    expect(fixed).not.toContain('errors:');
  });
});
