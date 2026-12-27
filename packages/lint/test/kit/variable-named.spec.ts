import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import type { Scope } from '@oxlint/plugins';
import { variableNamed } from '../../src/kit/imports.ts';
import { scopeOf } from '../support/fakes.ts';

function scopeWith(names: readonly string[], upper: Scope | null = null): Scope {
  const set = new Map(names.map((name) => [name, { name }]));
  return scopeOf(set, upper);
}

const outer = scopeWith(['a', 'b']);
const inner = scopeWith(['a'], outer);

describe('variableNamed', () => {
  it('[VN-01] the nearest scope that holds the name wins', () => {
    expect(variableNamed(inner, 'a')).toBe(inner.set.get('a'));
    expect(variableNamed(inner, 'b')).toBe(outer.set.get('b'));
  });

  it('[VN-02] a name no scope holds gives nothing', () => {
    expect(variableNamed(inner, 'c')).toBeUndefined();
  });

  it('[VN-03] no scope gives nothing, and an error of a lookup reaches the caller', () => {
    expect(variableNamed(null, 'a')).toBeUndefined();
    const failure = new Error('lookup failed');
    const broken = scopeOf(
      Object.assign(new Map(), {
        get: (): never => assert.fail(failure),
      }),
      null,
    );
    assert.throws(
      () => variableNamed(broken, 'a'),
      (error) => error === failure,
    );
  });
});
