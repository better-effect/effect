import { describe, expect, it } from '@rstest/core';
import { TimeoutLimitError } from '../src/named-error.ts';
import { unreachable } from '../src/unreachable.ts';

class SlowTimeout extends TimeoutLimitError {}

const ProxyTimeout = new Proxy(TimeoutLimitError, {});
const TrappedTimeout = new Proxy(TimeoutLimitError, {
  getOwnPropertyDescriptor: () => unreachable(),
});

describe('kernel/timeout-message', () => {
  it('[MW-03] [regression] TimeoutLimitError uses the timeout message', () => {
    const timeout = new TimeoutLimitError({ ms: 5 });
    expect(timeout.message).toBe('timed out after 5 ms');
  });

  it('[MW-03] [regression] a message in the fields overrides the timeout message', () => {
    const fields: { readonly ms: number; readonly message: string } = {
      ms: 5,
      message: 'custom timeout',
    };
    expect(new TimeoutLimitError(fields).message).toBe('custom timeout');
  });

  it('[MW-03] [regression] a subclass uses the plain timeout tag as its message', () => {
    expect(new SlowTimeout({ ms: 5 }).message).toBe('TimeoutLimitError');
  });

  it('[MW-03] [regression] a proxy of TimeoutLimitError uses the plain timeout tag as its message', () => {
    expect(new ProxyTimeout({ ms: 5 }).message).toBe('TimeoutLimitError');
  });

  it('[MW-03] [regression] a proxy with a throwing descriptor trap uses the plain timeout tag as its message', () => {
    expect(new TrappedTimeout({ ms: 5 }).message).toBe('TimeoutLimitError');
  });
});
