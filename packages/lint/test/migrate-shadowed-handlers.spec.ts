import { describe, expect, it } from '@rstest/core';

import { fileOf, lines, migrated } from './support/shadowed-name-migration.ts';

const LONGER_NAMES: readonly string[] = ['restart', '$start', 'éstart'];

const ESCAPED_NAMES: readonly (readonly [string, string])[] = [
  ['start', '\\u{61}start'],
  ['\\u0073tart', 're\\u0073tart'],
];

const RETURN_TYPES: readonly string[] = ['typeof start', 'Names.start'];

const COMMENT_ENDS: readonly string[] = ['The row is gone.', 'See typeof'];

const TYPEOF_OPERANDS: readonly string[] = [
  'function (start) { report(Cause.squash(cause)); }',
  'async function (start) { report(Cause.squash(cause)); }',
  'class start { value = report(Cause.squash(cause)); }',
];

const handlersBody = (first: string, second: string): string =>
  lines(
    'export const sample = Effect.catchTags(program, {',
    `  ['Missing']: ${first} => Effect.fail(new Gone()),`,
    `  ['Other']: ${second} => Effect.succeed(Effect.fail(new Gone())),`,
    '});',
  );

const commented = (comment: string, param: string): string => `\n    // ${comment}\n    ${param}`;

const methodBody = (param: string): string =>
  `export const sample = Effect.catchCause(program, (cause) => { watch({ read(${param}) { report(Cause.squash(cause)); } }); return Effect.succeed(1); });`;

const typeofBody = (operand: string): string =>
  `export const sample = Effect.catchCause(program, (cause) => { watch(typeof ${operand}); return Effect.succeed(1); });`;

const INNER_ENDS: readonly string[] = ['start', 's'];

const overlapBody = (param: string, end: string): string =>
  lines(
    'export const sample = Effect.catchCause(program, (cause) => {',
    `  watch(restart => ready ? report(Cause.squash(cause)) : ${param} => ready ? report(Cause.squash(cause)) : ${end});`,
    '  return Effect.succeed(1);',
    '});',
  );

describe('migrate rules and shadowed names', () => {
  for (const name of LONGER_NAMES) {
    it(`[SHN-21] a handler with the parameter ${name} is no copy of a handler with the shadowed name`, () => {
      const code = fileOf('op', handlersBody('start', name));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });
  }

  it('[SHN-22] [regression] a rewritten handler with another parameter keeps the fix beside a longer name', () => {
    const code = fileOf('op', handlersBody('other', 'restart'));

    expect(migrated('migrate-error-handling', code).output).toContain('other => start<');
  });

  it('[SHN-23] [regression] two identical callbacks without parentheses that are both copied keep the fix', () => {
    const code = fileOf(
      'map',
      'export const sample = Effect.asVoid(build(start => start, start => start));',
    );

    expect(migrated('migrate-combinators', code).output).toContain(
      'start(build(start => start, start => start)',
    );
  });

  it('[SHN-24] [regression] a copied method whose parameter shadows the name keeps the fix', () => {
    const code = fileOf(
      'map',
      'export const sample = Effect.asVoid(build({ read(start) { return start; } }));',
    );

    expect(migrated('migrate-combinators', code).output).toContain(
      'start(build({ read(start) { return start; } })',
    );
  });

  it('[SHN-25] [regression] a rewritten method whose parameter shadows the name withholds the fix', () => {
    const code = fileOf('causeOf', methodBody('start'));

    expect(migrated('migrate-error-handling', code)).toStrictEqual({
      output: code,
      reported: true,
    });
  });

  it('[SHN-26] [regression] a rewritten method with another parameter keeps the fix', () => {
    const code = fileOf('causeOf', methodBody('other'));

    expect(migrated('migrate-error-handling', code).output).toContain(
      'read(other) { report(start(',
    );
  });

  for (const end of INNER_ENDS) {
    it(`[SHN-27] [regression] a longer name whose end overlaps a shadowing function that ends in ${end} withholds the fix`, () => {
      const code = fileOf('causeOf', overlapBody('start', end));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });
  }

  it('[SHN-28] [regression] a rewritten function with another parameter keeps the fix after a longer name', () => {
    const code = fileOf('causeOf', overlapBody('other', 's'));

    expect(migrated('migrate-error-handling', code).output).toContain(
      'other => ready ? report(start(',
    );
  });

  for (const [first, second] of ESCAPED_NAMES) {
    it(`[SHN-29] a handler with the escaped parameter ${second} is no copy of a handler with ${first}`, () => {
      const code = fileOf('op', handlersBody(first, second));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });

    it(`[SHN-30] [regression] a rewritten handler with another parameter keeps the fix beside ${second}`, () => {
      const code = fileOf('op', handlersBody('other', second));

      expect(migrated('migrate-error-handling', code).output).toContain('other => start<');
    });
  }

  for (const returned of RETURN_TYPES) {
    it(`[SHN-31] a handler with the return type ${returned} is no copy of a handler with the shadowed name`, () => {
      const code = fileOf('op', handlersBody('start', `(other): ${returned}`));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });

    it(`[SHN-32] [regression] a rewritten handler with another parameter keeps the fix beside the return type ${returned}`, () => {
      const code = fileOf('op', handlersBody('other', `(other): ${returned}`));

      expect(migrated('migrate-error-handling', code).output).toContain('other => start<');
    });
  }
});

describe('migrate rules and shadowed names after a comment or typeof', () => {
  for (const comment of COMMENT_ENDS) {
    it(`[SHN-33] [regression] a shadowing handler below the line comment "${comment}" withholds the fix`, () => {
      const code = fileOf('op', handlersBody(commented(comment, 'start'), 'other'));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });
  }

  it('[SHN-34] [regression] a handler with another parameter below a line comment keeps the fix', () => {
    const code = fileOf('op', handlersBody(commented('The row is gone.', 'other'), 'restart'));

    expect(migrated('migrate-error-handling', code).output).toContain('other => start<');
  });

  for (const operand of TYPEOF_OPERANDS) {
    it(`[SHN-35] [regression] a rewritten operand of typeof withholds the fix: ${operand}`, () => {
      const code = fileOf('causeOf', typeofBody(operand));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });
  }

  it('[SHN-36] [regression] a rewritten operand of typeof with another parameter keeps the fix', () => {
    const code = fileOf('causeOf', typeofBody('function (other) { report(Cause.squash(cause)); }'));

    expect(migrated('migrate-error-handling', code).output).toContain('(other) { report(start(');
  });
});
