import { describe, expect, it } from '@rstest/core';
import { renderOxlintPreset } from '../src/presets.ts';

describe('print the generator output', () => {
  it('prints the oxlint preset recommended', () => {
    const fresh = renderOxlintPreset('recommended');
    expect(fresh).toContain('rules');
    throw new Error(fresh);
  });

  it('prints the oxlint preset migrate-from-effect', () => {
    const fresh = renderOxlintPreset('migrate-from-effect');
    expect(fresh).toContain('rules');
    throw new Error(fresh);
  });
});
