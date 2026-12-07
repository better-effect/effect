import { describe, expect, it } from '@rstest/core';

describe('core/airlock-sync-reexport', () => {
  it('[new] the core entry exports airlockSync as the very function of the kernel', async () => {
    const fromKernel: unknown = Reflect.get(await import('@better-effect/kernel'), 'airlockSync');
    const fromCore: unknown = Reflect.get(await import('../src/index.ts'), 'airlockSync');
    expect(fromCore).toBeTypeOf('function');
    expect(fromCore).toBe(fromKernel);
  });
});
