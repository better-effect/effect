import { describe, expect, it } from '@rstest/core';
import { unreachable } from '../src/index.ts';

async function coreSettleSync(): Promise<unknown> {
  const entry = await import('../src/index.ts');
  return Reflect.get(entry, 'settleSync');
}

describe('core/settle-sync-reexport', () => {
  it('[new] the core entry exports settleSync as the very function of the kernel', async () => {
    const kernel = await import('@better-effect/kernel');
    expect(await coreSettleSync()).toBe(kernel.settleSync);
  });

  it('[new] through the core entry a returning call is ok and a throwing call is a defect with the thrown error', async () => {
    const settleSync = await coreSettleSync();
    expect(typeof settleSync).toBe('function');
    if (typeof settleSync !== 'function') return;
    const fine: unknown = Reflect.apply(settleSync, undefined, [() => 'fine']);
    expect(fine).toStrictEqual({ kind: 'ok', value: 'fine' });
    const broken: unknown = Reflect.apply(settleSync, undefined, [() => unreachable('boom')]);
    expect(Reflect.get(Object(broken), 'kind')).toBe('defect');
    const defect: unknown = Reflect.get(Object(broken), 'defect');
    expect(defect instanceof Error ? [defect.name, defect.message] : defect).toStrictEqual([
      'UnreachableError',
      'unreachable: boom',
    ]);
  });
});
