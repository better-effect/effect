import { describe, expect, it } from '@rstest/core';
import { baseOf, splitByTouched } from '../src/touched-gate.ts';

const finding = (file: string): { readonly file: string } => ({ file });

describe('touched gate', () => {
  it('[TG-01] a finding in a touched file fails and a finding in any other file warns (valid and invalid)', () => {
    const found = [finding('a.ts'), finding('b.ts'), finding('c.ts')];

    expect(splitByTouched(found, new Set(['b.ts']))).toEqual({
      warnings: [finding('a.ts'), finding('c.ts')],
      failures: [finding('b.ts')],
    });
    expect(splitByTouched(found, new Set())).toEqual({ warnings: found, failures: [] });
    expect(splitByTouched([], new Set(['b.ts']))).toEqual({ warnings: [], failures: [] });
  });

  it('[TG-02] the base is the value of --base, or origin/main (valid)', () => {
    expect(baseOf([])).toBe('origin/main');
    expect(baseOf(['--base', 'HEAD'])).toBe('HEAD');
    expect(baseOf(['--base'])).toBe('origin/main');
    expect(baseOf(['root', '--base', 'abc123'])).toBe('abc123');
  });
});
