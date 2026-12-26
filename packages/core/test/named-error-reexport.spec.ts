import { describe, expect, it } from '@rstest/core';

import { NamedError, TimeoutLimitError } from '../../kernel/src/named-error.ts';

describe('core/named-error', () => {
  it('[DL-123] the factory is exported as NamedError and the old name is gone', async () => {
    const exported = Object.keys(await import('../src/index.ts'));
    expect(exported).toContain('NamedError');
    expect(typeof NamedError).toBe('function');
    expect(exported).not.toContain('Tagged');
    expect(exported).not.toContain('TaggedError');
    expect(exported).not.toContain('TaggedConstructor');
  });

  it('[DL-123] the duration failure keeps its current name in this change', async () => {
    const exported = Object.keys(await import('../src/index.ts'));
    expect(exported).toContain('TimeoutLimitError');
    expect(exported).not.toContain('TimeoutError');
    expect(new TimeoutLimitError({ ms: 1 }).name).toBe('TimeoutLimitError');
  });
});
