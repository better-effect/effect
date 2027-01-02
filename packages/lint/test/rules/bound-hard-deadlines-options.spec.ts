import { describe, expect, it } from '@rstest/core';
import { acceptsOptions } from '../support/options.ts';
import { RULE_ID, registered } from '../support/bound-hard-deadlines-rule.ts';
import { rules } from '../../src/rules/index.ts';
import { presets } from '../../src/presets.ts';
import { rowOf } from '../../src/catalogue.ts';
import type { PresetName } from '../../src/catalogue/row-types.ts';

describe('bound-hard-deadlines registration', () => {
  it('[Q23] registers bound-hard-deadlines only under its new name, at error in recommended, strict and migrate-from-effect, and no preset is named typed', () => {
    expect(registered).toBeDefined();
    expect(Object.keys(rules)).not.toContain('require-abandon-after');
    const carriers: readonly PresetName[] = ['recommended', 'strict', 'migrate-from-effect'];
    for (const name of carriers) {
      expect(presets[name]['@better-effect/bound-hard-deadlines']).toBe('error');
      expect(presets[name]['@better-effect/require-abandon-after']).toBeUndefined();
    }
    expect(Object.keys(presets)).not.toContain('typed');
    expect(rowOf('bound-hard-deadlines')).toMatchObject({
      status: 'built',
      renamedFrom: 'require-abandon-after',
    });
    expect(rowOf('require-abandon-after')).toBeUndefined();
  });
});

describe('bound-hard-deadlines options', () => {
  const accepts = (...options: unknown[]): boolean => acceptsOptions(RULE_ID, registered, options);
  it('[bound-hard-deadlines] invalid options are rejected by the schema', () => {
    expect(accepts({ edgeFiles: 'airlocks/lambda' })).toBe(false);
    expect(accepts({ edgeFiles: [1] })).toBe(false);
    expect(accepts({ suggestMs: 0 })).toBe(false);
    expect(accepts({ suggestMs: -5 })).toBe(false);
    expect(accepts({ suggestMs: 2.5 })).toBe(false);
    expect(accepts({ suggestMs: '5000' })).toBe(false);
    expect(accepts({ strict: true })).toBe(false);
  });
  it('[bound-hard-deadlines] accepts no option, an empty object, an empty edge list and both options', () => {
    expect(accepts()).toBe(true);
    expect(accepts({})).toBe(true);
    expect(accepts({ edgeFiles: [] })).toBe(true);
    expect(accepts({ edgeFiles: ['src/handler'], suggestMs: 10000 })).toBe(true);
  });
});
