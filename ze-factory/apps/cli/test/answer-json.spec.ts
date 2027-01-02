import { describe, expect, it } from '@rstest/core';
import { decodeAnswer } from '../src/choose.ts';

describe('saved answer diagnostics', () => {
  it('[RJD-01] [regression] malformed JSON and a list have distinct errors (invalid)', () => {
    expect(decodeAnswer('{')).toMatchObject({
      kind: 'failure',
      error: { message: 'answer.json is not JSON' },
    });
    const list = decodeAnswer('[]');
    expect(list.kind).toBe('failure');
    const message = list.kind === 'failure' ? list.error.message : '';
    expect(message.startsWith('answer.json is not valid: ')).toBe(true);
  });
});
