import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { planReviewIn } from '../src/cli-config-plan-review.ts';

function reviewOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.planReview : found.error.message;
}

describe('config key planReview: unit tests generated from this BDD description: Given the text of a config file with or without the key planReview, When the start decodes the config, Then a missing key gives no field and an empty section leaves a moved plan base to a session (CFPV-01), a known value is kept (CFPV-02), a wrong section or value is refused by its name (CFPV-03), and the file of the repository gives a moved plan base to the runner (CFPV-04)', () => {
  it('[CFPV-01] no key gives no field, and an empty section is session (valid)', () => {
    expect(reviewOf({})).toBeUndefined();
    expect(reviewOf({ planReview: {} })).toStrictEqual({ movedBase: 'session' });
  });

  it('[CFPV-02] a known value is kept as written (valid)', () => {
    for (const movedBase of ['runner', 'session']) {
      expect(reviewOf({ planReview: { movedBase } })).toStrictEqual({ movedBase });
    }
  });

  it('[CFPV-03] a section that is no object and an unknown value are refused by name (invalid)', () => {
    expect(reviewOf({ planReview: 3 })).toBe('the config file has no valid planReview');
    for (const movedBase of ['model', true, null]) {
      expect(reviewOf({ planReview: { movedBase } })).toBe(
        'the config file has no valid planReview.movedBase',
      );
    }
  });

  it('[CFPV-04] the config file of the repository gives a moved plan base to the runner (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    expect(planReviewIn(JSON.parse(readFileSync(file, 'utf8')), [])).toStrictEqual({
      planReview: { movedBase: 'runner' },
    });
  });
});
