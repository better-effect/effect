import { describe, expect, it } from '@rstest/core';
import * as core from '../src/index.ts';
import { thrownBy } from '../../kernel/test/support/thrown-by.ts';

type Maybe = Readonly<Record<string, unknown>>;

function exported(): ((message?: string) => never) | undefined {
  const candidate = (core as Maybe)['unreachable'];
  return typeof candidate === 'function' ? (candidate as (message?: string) => never) : undefined;
}

describe('core/unreachable', () => {
  it('[DL-122] the entry exports unreachable', () => {
    expect(typeof (core as Maybe)['unreachable']).toBe('function');
  });

  it('[DL-122] calling it throws a plain Error with the fixed message', async () => {
    const { unreachable } = core;
    const caught = await thrownBy(() => unreachable());
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe('unreachable');
    expect((caught as Error).name).toBe('Error');
    expect(Object.keys(caught as Error)).toStrictEqual([]);
  });

  it('[DL-122] the message argument is appended', () => {
    const { unreachable } = core;
    expect(() => unreachable('state 7')).toThrow(new Error('unreachable: state 7'));
  });

  it('[DL-122] [DV-03] inside an op the throw is a defect and run does not reject', async () => {
    const { unreachable } = core;
    const broken = core.op('broken')(async () => unreachable('x'));
    const outcome = await core.run(broken);
    expect(outcome.kind).toBe('defect');
    if (outcome.kind !== 'defect') return;
    expect(outcome.defect).toBeInstanceOf(Error);
    expect((outcome.defect as Error).message).toBe('unreachable: x');
  });

  it('[DL-122] the return type is never', () => {
    const typed = (): never => core.unreachable();
    const arm = (x: 'a' | 'b'): number => {
      switch (x) {
        case 'a':
          return 1;
        case 'b':
          return 2;
        default:
          return core.unreachable(String(x satisfies never));
      }
    };
    expect(exported()).toBeDefined();
    expect(typeof typed).toBe('function');
    expect(arm('a')).toBe(1);
  });
});
