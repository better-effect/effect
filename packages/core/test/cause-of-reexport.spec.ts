import { describe, expect, it } from '@rstest/core';
import { causeOf } from '../src/index.ts';

describe('core/cause-of-reexport', () => {
  it('[ACL-06] the core entry exports causeOf as the very function of the kernel', async () => {
    const kernel = await import('@better-effect/kernel');
    expect(causeOf).toBe(kernel.causeOf);
  });

  it('[ACL-06] through the core entry a failure, a defect and an aborted result give their value', () => {
    const error = new Error('e');
    expect(causeOf({ kind: 'failure', error })).toBe(error);
    expect(causeOf({ kind: 'defect', defect: 'd' })).toBe('d');
    expect(causeOf({ kind: 'aborted', reason: 5 })).toBe(5);
  });
});
