import { describe, expect, it } from '@rstest/core';
import { WIRE_OPTIONS, wireCall } from '../../src/kit/wire-options.ts';

describe('wire-options', () => {
  it('the option text is onBuildFailure keep', () => {
    expect(WIRE_OPTIONS).toBe("{ onBuildFailure: 'keep' }");
  });

  it('wireCall wraps a map identifier', () => {
    expect(wireCall('flaky')).toBe("wire(flaky, { onBuildFailure: 'keep' })");
  });

  it('wireCall keeps an inline map unchanged', () => {
    expect(wireCall('{ store: () => impl }')).toBe(
      "wire({ store: () => impl }, { onBuildFailure: 'keep' })",
    );
  });

  it('wireCall never throws on an empty map text', () => {
    expect(() => wireCall('')).not.toThrow();
  });
});
