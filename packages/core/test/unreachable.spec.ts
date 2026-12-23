import { describe, expect, it } from '@rstest/core';
import { op, panic, run, unreachable } from '../src/index.ts';
import { panic as kernelPanic } from '@better-effect/kernel';
import { thrownBy } from '../../kernel/test/support/thrown-by.ts';

describe('core/unreachable', () => {
  it('[DL-122] the entry exports unreachable', () => {
    expect(typeof unreachable).toBe('function');
  });

  it('[DL-122] [#2593] calling it throws an UnreachableError with the fixed message', async () => {
    const caught = await thrownBy(() => unreachable());
    expect(caught).toBeInstanceOf(Error);
    expect(caught instanceof Error ? caught.message : undefined).toBe('unreachable');
    expect(caught instanceof Error ? caught.name : undefined).toBe('UnreachableError');
    expect(caught instanceof Error ? Object.keys(caught) : undefined).toStrictEqual(['message']);
  });

  it('[DL-122] the message argument is appended', () => {
    expect(() => unreachable('state 7')).toThrow(
      expect.objectContaining({ name: 'UnreachableError', message: 'unreachable: state 7' }),
    );
  });

  it('[DL-122] [DV-03] inside an op the throw is a defect and run does not reject', async () => {
    const broken = op('broken')(async () => {
      await Promise.resolve();
      return unreachable('x');
    });
    const outcome = await run(broken);
    expect(outcome.kind).toBe('defect');
    const defect = outcome.kind === 'defect' ? outcome.defect : undefined;
    expect(defect).toBeInstanceOf(Error);
    expect(defect instanceof Error ? defect.message : undefined).toBe('unreachable: x');
  });

  it('[DL-122] the return type is never', () => {
    const typed = (): never => unreachable();
    const arm = (x: 'a' | 'b'): number => {
      switch (x) {
        case 'a':
          return 1;
        case 'b':
          return 2;
        default:
          return unreachable(String(x satisfies never));
      }
    };
    expect(unreachable).toBeDefined();
    expect(typeof typed).toBe('function');
    expect(arm('a')).toBe(1);
  });

  it('[#2593] the entry exports the kernel panic', () => {
    expect(panic).toBe(kernelPanic);
  });
});
