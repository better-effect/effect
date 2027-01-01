import type { Result } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { compileRegExp } from '../airlocks/vocabulary-io.ts';

const NOT_PATTERN = '(';
const UNICODE_PATTERN = '^\\p{L}+$';

function failureOf<A, E>(result: Result<A, E>): E | undefined {
  return result.kind === 'failure' ? result.error : undefined;
}

describe('vocabulary io airlocks', () => {
  it('[V-27] compileRegExp gives ok with a unicode pattern for a valid source (valid)', () => {
    const result = compileRegExp(UNICODE_PATTERN);
    expect(result.kind).toBe('ok');
    const pattern = result.kind === 'ok' ? result.value : undefined;
    expect(pattern?.flags).toBe('u');
    expect(pattern?.source).toBe(UNICODE_PATTERN);
    expect(pattern?.test('ünïcode')).toBe(true);
    expect(pattern?.test('a1')).toBe(false);
  });

  it('[V-28] [regression] compileRegExp gives a failure holding the SyntaxError for an invalid source (invalid)', () => {
    const result = compileRegExp(NOT_PATTERN);
    const error = failureOf(result);
    expect(result.kind).toBe('failure');
    expect(error).toBeInstanceOf(SyntaxError);
    expect(error?.message).toBe('Invalid regular expression: /(/u: Unterminated group');
  });
});
