import { describe, expect, it } from '@rstest/core';
import { errorCode, errorMessage, outcomeMessage } from '../src/guards.ts';
import { err, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';

describe('errorMessage', () => {
  it('[KG-19] an Error or Error subclass gives its message, also when it is empty', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage(new RangeError('out of range'))).toBe('out of range');
    expect(errorMessage(new Error(''))).toBe('');
  });

  it('[KG-20] any other value gives its string form', () => {
    expect(errorMessage('plain text')).toBe('plain text');
    expect(errorMessage(42)).toBe('42');
    expect(errorMessage(null)).toBe('null');
    expect(errorMessage(undefined)).toBe('undefined');
    expect(errorMessage(Symbol('s'))).toBe('Symbol(s)');
    expect(errorMessage({ message: 'not an error' })).toBe('[object Object]');
  });

  it('[KG-21] a value with no string form makes errorMessage throw a TypeError', () => {
    expect(() => errorMessage(Object.create(null))).toThrow(TypeError);
  });
});

describe('errorCode', () => {
  it('[KG-22] an Error with a string code gives that code', () => {
    expect(errorCode(Object.assign(new Error('missing'), { code: 'ENOENT' }))).toBe('ENOENT');
    expect(errorCode(Object.assign(new TypeError('bad'), { code: 'ERR_X' }))).toBe('ERR_X');
  });

  it('[KG-23] a code that is not a string, an Error with no code, or a non-Error value gives undefined', () => {
    expect(errorCode(Object.assign(new Error('n'), { code: 42 }))).toBeUndefined();
    expect(errorCode(new Error('none'))).toBeUndefined();
    expect(errorCode({ code: 'ENOENT' })).toBeUndefined();
    expect(errorCode('ENOENT')).toBeUndefined();
    expect(errorCode(null)).toBeUndefined();
  });
});

type Outcome = Result<number, { readonly message: string }>;

describe('outcomeMessage', () => {
  it('[KG-27] an ok outcome gives the empty string', () => {
    const outcome: Outcome = ok(1);
    expect(outcomeMessage(outcome)).toBe('');
  });

  it('[KG-28] a failure gives the message of its error', () => {
    const outcome: Outcome = err({ message: 'no such file' });
    expect(outcomeMessage(outcome)).toBe('no such file');
  });

  it('[KG-29] a defect or an abort gives the message of an Error, or the string form of another value', () => {
    const outcomes: readonly Outcome[] = [
      { kind: 'defect', defect: new TypeError('broken') },
      { kind: 'defect', defect: 'plain text' },
      { kind: 'aborted', reason: new Error('stopped') },
      { kind: 'aborted', reason: 42 },
    ];
    expect(outcomes.map(outcomeMessage)).toStrictEqual(['broken', 'plain text', 'stopped', '42']);
  });

  it('[KG-30] a defect with no string form makes outcomeMessage throw a TypeError', () => {
    const outcome: Outcome = { kind: 'defect', defect: Object.create(null) };
    expect(() => outcomeMessage(outcome)).toThrow(TypeError);
  });
});
