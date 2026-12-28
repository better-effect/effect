import { describe, expect, it } from '@rstest/core';
import { PERSON_BUILT_LABEL } from '@better-effect/tools-pick';
import { UNSTAGED_EXCLUDED_LABELS } from '../src/index.ts';

describe('the label of an issue that a person builds: an issue with no stage that has it gets no stage', () => {
  it('[PBX-04] the excluded labels of an issue with no stage hold the label of a person (valid)', () => {
    expect(UNSTAGED_EXCLUDED_LABELS).toContain(PERSON_BUILT_LABEL);
  });
});
