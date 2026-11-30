/*
Feature: Duration to milliseconds
  As a migration rule author
  I want durations rewritten as millisecond numbers
  So that timeouts and delays keep their meaning without a duration library

  Scenario: Duration constructors
    Given Duration.millis, seconds, minutes, hours and zero with literal arguments
    Then they become millisecond numbers, with thousands separators from 1_000

  Scenario: non-literal arguments
    Given Duration.seconds with an identifier or an expression
    Then the product is written with the expression parenthesised when it is complex

  Scenario: numeric and string literals
    Given a number, or a string of an integer and millis, seconds or minutes (singular or plural)
    Then the milliseconds are produced

  Scenario: unsupported forms
    Given the string '1.5 seconds', '2 hours', a template literal or an unknown call
    Then undefined is returned and nothing throws

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { collectEffectBindings } from '../../src/kit/effect-bindings.ts';
import { durationToMs } from '../../src/kit/duration.ts';
import { parse } from '../support/parse.ts';
import type { Node } from '@oxlint/plugins';

function convert(expression: string): string | undefined {
  const parsed = parse(`import { Duration } from 'effect';\nconst d = ${expression};`);
  const bindings = collectEffectBindings(parsed.program);
  const declaration = parsed.program.body[1] as unknown as {
    declarations: ReadonlyArray<{ init: Node }>;
  };
  const init = declaration.declarations[0]?.init;
  if (init === undefined) throw new Error('no initializer');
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
