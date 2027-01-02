import { panic, unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { compileRegExp, checkVocabulary } from '../airlocks/vocabulary-io.ts';
import { parseVocabulary, VocabularyError } from '../vocabulary-check.ts';

const NOT_JSON = '{ not json';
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

  it('[V-28] compileRegExp gives a failure holding the SyntaxError for an invalid source (invalid)', () => {
    const result = compileRegExp(NOT_PATTERN);
    const error = failureOf(result);
    expect(result.kind).toBe('failure');
    expect(error).toBeInstanceOf(SyntaxError);
    expect(error?.message).toMatch(/regular expression/iu);
  });

  it('[V-29] checkVocabulary gives ok with the exit code the run returns (valid)', () => {
    expect(checkVocabulary(() => 0)).toStrictEqual({ kind: 'ok', value: 0 });
    expect(checkVocabulary(() => 1)).toStrictEqual({ kind: 'ok', value: 1 });
  });

  it('[V-30] checkVocabulary gives a failure holding a VocabularyError the run throws (invalid)', () => {
    const result = checkVocabulary(() => parseVocabulary(NOT_JSON).entries.length);
    const error = failureOf(result);
    expect(result.kind).toBe('failure');
    expect(error).toBeInstanceOf(VocabularyError);
    expect(error?.name).toBe('VocabularyError');
    expect(error?.message).toMatch(/is not valid JSON/u);
  });

  it('[V-31] checkVocabulary gives a defect holding any other error the run throws, and never a failure (exceptional)', () => {
    const result = checkVocabulary(() => unreachable('boom'));
    expect(result.kind).toBe('defect');
    const defect = result.kind === 'defect' ? result.defect : undefined;
    expect(defect).toBeInstanceOf(Error);
    expect(defect instanceof Error ? defect.message : '').toBe('unreachable: boom');
    expect(defect).not.toBeInstanceOf(VocabularyError);
  });

  it('[ACL-51] checkVocabulary rethrows nothing: a defect is the same object the run threw (exceptional)', () => {
    const thrown = new RangeError('same object');
    const result = checkVocabulary(() => panic(thrown));
    expect(result.kind).toBe('defect');
    expect(result.kind === 'defect' ? result.defect : undefined).toBe(thrown);
  });
});
