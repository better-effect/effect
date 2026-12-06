import { beforeEach, describe, expect, it, test } from '@rstest/core';

describe('one-way violations', () => {
  beforeEach(() => {
    String(1);
  });

  beforeEach(() => {
    String(2);
  });

  it('compares an object loosely', () => {
    expect({ a: 1 }).toEqual({ a: 1 });
  });

  it('compares a primitive loosely', () => {
    expect(undefined).toEqual(undefined);
  });

  it('reads a length', () => {
    expect([1].length).toBe(1);
  });

  it('uses an alias', () => {
    const spy = (): void => undefined;
    expect(spy).toBeCalled();
  });

  test('uses test inside describe', () => {
    expect(1).toBe(1);
  });

  it('', () => {
    expect(1).toBe(1);
  });
});
