import { describe, expect, it } from '@rstest/core';
import { messagesOf } from '../src/catalogue.ts';

describe('no-floating-promises fix text', () => {
  it('[RMN-21] the fix names runMain as the way to start a program', () => {
    const texts = Object.values(messagesOf('no-floating-promises'));
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) expect(text).toContain('runMain');
  });
});
