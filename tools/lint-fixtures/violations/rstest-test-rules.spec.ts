import { describe, expect, it } from '@rstest/core';

describe('rule violations', () => {
  it.only('is focused', () => {
    expect(1).toBe(1);
  });

  it.skip('is disabled', () => {
    expect(1).toBe(1);
  });

  it('asserts nothing', () => {
    const value = 1;
    String(value);
  });

  it('asserts only on a branch', () => {
    if (Math.random() > 1) {
      expect(1).toBe(1);
    }
  });

  it('same title', () => {
    expect(1).toBe(1);
  });

  it('same title', () => {
    expect(2).toBe(2);
  });

  it('throws without a message', () => {
    expect(() => {
      throw new Error('boom');
    }).toThrow();
  });

  it('does not await a resolves assertion', () => {
    expect(Promise.resolve(1)).resolves.toBe(1);
  });

  it('does not await a poll', () => {
    expect.poll(() => 1).toBe(1);
  });

  it('leaves an assertion in a floating chain', () => {
    Promise.resolve(1).then((value) => {
      expect(value).toBe(1);
    });
  });

  // it('is commented out', () => {});
});

expect(1).toBe(1);
