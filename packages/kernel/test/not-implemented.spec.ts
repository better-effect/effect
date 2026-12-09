import { describe, expect, it } from '@rstest/core';
import { unreachable } from '../src/index.ts';
import { thrownBy } from './support/thrown-by.ts';

const shapeOf = (value: unknown): unknown =>
  value instanceof Error ? { name: value.name, message: value.message } : value;

describe('kernel/not-implemented', () => {
  it('[NI-01] notImplemented throws a NotImplemented error with the placeholder message', async () => {
    const entry = await import('../src/index.ts');
    const placeholder: unknown = Reflect.get(entry, 'notImplemented');
    expect(placeholder).toBeInstanceOf(Function);
    expect(placeholder).toThrow(Error);
    const thrown = await thrownBy(() =>
      typeof placeholder === 'function' ? Reflect.apply(placeholder, undefined, []) : undefined,
    );
    expect(shapeOf(thrown)).toStrictEqual({
      name: 'NotImplemented',
      message: 'not implemented (RED placeholder)',
    });
  });

  it('[NI-04] [regression] unreachable keeps its messages and throws an UnreachableError', async () => {
    expect(shapeOf(await thrownBy(() => unreachable()))).toStrictEqual({
      name: 'UnreachableError',
      message: 'unreachable',
    });
    expect(shapeOf(await thrownBy(() => unreachable('gone')))).toStrictEqual({
      name: 'UnreachableError',
      message: 'unreachable: gone',
    });
  });
});
