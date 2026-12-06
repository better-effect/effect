import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { collectEffectBindings } from '../../src/kit/effect-bindings.ts';
import { durationToMs } from '../../src/kit/duration.ts';
import { parse } from '../support/parse.ts';

function convert(expression: string): string | undefined {
  const parsed = parse(`import { Duration } from 'effect';\nconst d = ${expression};`);
  const bindings = collectEffectBindings(parsed.program);
  const declaration = parsed.program.body[1];
  assert(declaration?.type === 'VariableDeclaration', 'the second statement is no declaration');
  const init = declaration.declarations[0]?.init;
  if (init === undefined || init === null) throw new Error('no initializer');
  return durationToMs(init, bindings, parsed.sourceCode);
}

describe('durationToMs', () => {
  const accepted: ReadonlyArray<readonly [string, string]> = [
    ['Duration.millis(250)', '250'],
    ['Duration.seconds(5)', '5_000'],
    ['Duration.minutes(2)', '120_000'],
    ['Duration.hours(1)', '3_600_000'],
    ['Duration.zero', '0'],
    ['Duration.seconds(n)', 'n * 1_000'],
    ['Duration.seconds(a + b)', '(a + b) * 1_000'],
    ['Duration.millis(a + b)', 'a + b'],
    ['500', '500'],
    ["'100 millis'", '100'],
    ["'1 second'", '1_000'],
    ["'30 seconds'", '30_000'],
    ["'1 minute'", '60_000'],
    ["'5 minutes'", '300_000'],
  ];
  for (const [input, expected] of accepted) {
    it(`converts ${input} to ${expected}`, () => {
      expect(convert(input)).toBe(expected);
    });
  }

  const rejected: readonly string[] = [
    "'1.5 seconds'",
    "'2 hours'",
    "'soon'",
    '`${n} seconds`',
    'compute()',
    'Duration.weeks(1)',
  ];
  for (const input of rejected) {
    it(`rejects ${input}`, () => {
      expect(convert(input)).toBeUndefined();
    });
  }
});
