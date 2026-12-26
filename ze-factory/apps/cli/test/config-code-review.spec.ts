import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { codeReviewIn } from '../src/cli-config-code-review.ts';

function reviewOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.codeReview : found.error.message;
}

describe('config key codeReview: unit tests generated from this BDD description: Given the text of a config file with or without the key codeReview, When the start decodes the config, Then a missing key gives no field and an empty section leaves the red checks to a session (CFRV-01), a known value is kept (CFRV-02), a wrong section or value is refused by its name (CFRV-03), and the file of the repository gives the red checks to the runner (CFRV-04)', () => {
  it('[CFRV-01] no key gives no field, and an empty section is session (valid)', () => {
    expect(reviewOf({})).toBeUndefined();
    expect(reviewOf({ codeReview: {} })).toStrictEqual({ redChecks: 'session' });
  });

  it('[CFRV-02] a known value is kept as written (valid)', () => {
    for (const redChecks of ['runner', 'session']) {
      expect(reviewOf({ codeReview: { redChecks } })).toStrictEqual({ redChecks });
    }
  });

  it('[CFRV-03] a section that is no object and an unknown value are refused by name (invalid)', () => {
    expect(reviewOf({ codeReview: 3 })).toBe('the config file has no valid codeReview');
    for (const redChecks of ['model', true, null]) {
      expect(reviewOf({ codeReview: { redChecks } })).toBe(
        'the config file has no valid codeReview.redChecks',
      );
    }
  });

  it('[CFRV-04] the config file of the repository gives the red checks to the runner (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    expect(codeReviewIn(JSON.parse(readFileSync(file, 'utf8')), [])).toStrictEqual({
      codeReview: { redChecks: 'runner' },
    });
  });
});
