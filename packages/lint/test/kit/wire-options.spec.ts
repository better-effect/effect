import { describe, expect, it } from '@rstest/core';
import { WIRE_OPTIONS, wireCall } from '../../src/kit/wire-options.ts';

describe('wire-options', () => {
  it('the option text is retryFailedBuild false', () => {
    expect(WIRE_OPTIONS).toBe('{ retryFailedBuild: false }');
  });

  it('wireCall wraps a map identifier', () => {
    expect(wireCall('flaky')).toBe('wire(flaky, { retryFailedBuild: false })');
  });

  it('wireCall keeps an inline map unchanged', () => {
    expect(wireCall('{ store: () => impl }')).toBe(
      'wire({ store: () => impl }, { retryFailedBuild: false })',
    );
  });

  it('wireCall never throws on an empty map text', () => {
    expect(() => wireCall('')).not.toThrow();
  });
});
