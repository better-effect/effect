import { expect, it } from '@rstest/core';
import { renderOxlintPreset } from '../../src/presets.ts';

it('prints the oxlint migration preset', () => {
  expect(renderOxlintPreset('migrate-from-effect')).toBe('');
});
