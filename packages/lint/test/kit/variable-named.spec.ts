import { describe, expect, it } from '@rstest/core';
import type { Scope, Variable } from '@oxlint/plugins';

type VariableNamed = (scope: Scope | null, name: string) => Variable | undefined;

const isVariableNamed = (value: unknown): value is VariableNamed => typeof value === 'function';

async function loadVariableNamed(): Promise<VariableNamed> {
  const specifier = new URL('../../src/kit/imports.ts', import.meta.url).pathname;
  const loaded = (await import(specifier)) as Readonly<Record<string, unknown>>;
  const found: unknown = Reflect.get(loaded, 'variableNamed');
  if (!isVariableNamed(found)) throw new Error('src/kit/imports.ts exports no variableNamed');
  return found;
}

function scopeWith(names: readonly string[], upper: Scope | null = null): Scope {
  const set = new Map(names.map((name) => [name, { name } as unknown as Variable]));
  return { set, upper } as unknown as Scope;
}

const outer = scopeWith(['a', 'b']);
const inner = scopeWith(['a'], outer);

describe('variableNamed', () => {
  it('[VN-01] the nearest scope that holds the name wins', async () => {
    const variableNamed = await loadVariableNamed();
    expect(variableNamed(inner, 'a')).toBe(inner.set.get('a'));
    expect(variableNamed(inner, 'b')).toBe(outer.set.get('b'));
  });

  it('[VN-02] a name no scope holds gives nothing', async () => {
    const variableNamed = await loadVariableNamed();
    expect(variableNamed(inner, 'c')).toBeUndefined();
  });

  it('[VN-03] no scope gives nothing, and an error of a lookup reaches the caller', async () => {
    const variableNamed = await loadVariableNamed();
    expect(variableNamed(null, 'a')).toBeUndefined();
    const failure = new Error('lookup failed');
    const broken = {
      set: {
        get: (): never => {
          throw failure;
        },
      },
      upper: null,
    } as unknown as Scope;
    expect(() => variableNamed(broken, 'a')).toThrow(failure);
  });
});
