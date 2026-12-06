import { describe, expect, it } from '@rstest/core';
import { unreachable } from '../src/index.ts';

const errorWith = (name: string, message: string): unknown =>
  expect.objectContaining({ name, message });

describe('kernel/not-implemented', () => {
  it('[NI-01] notImplemented throws a NotImplemented error with the placeholder message', async () => {
    const entry = await import('../src/index.ts');
    const placeholder: unknown = Reflect.get(entry, 'notImplemented');
    expect(placeholder).toBeInstanceOf(Function);
    expect(placeholder).toThrow(Error);
    expect(placeholder).toThrow(errorWith('NotImplemented', 'not implemented (RED placeholder)'));
  });

  it('[NI-04] [regression] unreachable keeps its error and messages', () => {
    expect(() => unreachable()).toThrow(errorWith('Error', 'unreachable'));
    expect(() => unreachable('gone')).toThrow(errorWith('Error', 'unreachable: gone'));
  });
});
