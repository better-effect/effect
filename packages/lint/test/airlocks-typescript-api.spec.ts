import { describe, expect, it } from '@rstest/core';
import { unreachable, unwrap } from '@better-effect/kernel';
import { readTypeScript } from '../src/airlocks/typescript-api.ts';

describe('TypeScript API airlock', () => {
  it('[TA-01] readTypeScript gives the value of a read that succeeds (valid)', () => {
    expect(readTypeScript(() => 'text')).toBe('text');
  });

  it('[TA-02] readTypeScript gives undefined when the read throws an Error (invalid)', () => {
    const read = (): string => unreachable('x');
    expect(readTypeScript(read)).toBeUndefined();
  });

  it('[TA-03] readTypeScript gives undefined when the read throws a value that is no Error (exceptional)', () => {
    const read = (): string => unwrap({ kind: 'defect', defect: 'x' });
    expect(readTypeScript(read)).toBeUndefined();
  });

  it('[TA-04] readTypeScript gives undefined when the read returns undefined (valid)', () => {
    const read = (): string | undefined => undefined;
    expect(readTypeScript(read)).toBeUndefined();
  });

  it('[TA-05] readTypeScript keeps a falsy value (exceptional)', () => {
    expect(readTypeScript(() => 0)).toBe(0);
    expect(readTypeScript(() => '')).toBe('');
    expect(readTypeScript(() => false)).toBe(false);
  });
});
