import { describe, expect, it } from '@rstest/core';

import { specOccurrences } from '../vocabulary-check.ts';
import {
  RUN_OPTIONS,
  V,
  checkRoot,
  find,
  places,
  run,
  useVocabularyFixtures,
} from './support/vocabulary-check.ts';
import type { Entry } from './support/vocabulary-check.ts';

const SPECS = 'docs/specs/api-sources';
const CORE_SPEC = `${SPECS}/core.d.ts`;
const OTHER_SPEC = `${SPECS}/schedule.d.ts`;
const DECLARES = 'export interface RunContext {}\n';
const TOLERANCE: Entry = {
  path: CORE_SPEC,
  names: ['RunContext'],
  reason: 'Drive edit',
  expires: '2026-12-31',
};
const WARNING = `warning: vocabulary allow entry 0 (${CORE_SPEC}) tolerates RunContext until 2026-12-31: Drive edit`;
const reported = (file: string): string => `${file}:1: vocabulary RunContext: use RunOptions (Q59)`;

useVocabularyFixtures();

function specRoot(
  allow: readonly Entry[] | string,
  more: Readonly<Record<string, string>> = {},
): string {
  return checkRoot({
    vocabulary: V([RUN_OPTIONS]),
    allow,
    files: { [CORE_SPEC]: DECLARES, ...more },
  });
}

const bad = (change: Entry): string => JSON.stringify([TOLERANCE, { ...TOLERANCE, ...change }]);

const BAD_ALLOW_FILES: readonly (readonly [string, string, RegExp])[] = [
  ['invalid JSON', '[', /json/iu],
  ['an entry without "reason"', bad({ reason: undefined }), /entry 1\b.*reason/su],
  ['a name with "*"', bad({ names: ['Run*'] }), /entry 1\b.*names/su],
  ['the path "docs/*.d.ts"', bad({ path: 'docs/*.d.ts' }), /entry 1\b.*path/su],
  ['the date "31-12-2026"', bad({ expires: '31-12-2026' }), /entry 1\b.*expires/su],
  ['the date "2026-02-30"', bad({ expires: '2026-02-30' }), /entry 1\b.*expires/su],
  ['the date "2026-13-01"', bad({ expires: '2026-13-01' }), /entry 1\b.*expires/su],
];

describe('allow entries', () => {
  it('[V-16] an allow entry tolerates a name in one file until its last day (valid and invalid)', async () => {
    const root = specRoot([TOLERANCE]);
    expect(places(find([RUN_OPTIONS], specOccurrences(root)))).toEqual([
      `${CORE_SPEC}:1 RunContext`,
    ]);
    for (const today of ['2026-12-02', '2026-12-31']) {
      const done = await run(root, today);
      expect(done.code).toBe(0);
      expect(done.err).toContain(WARNING);
    }

    const other = await run(specRoot([{ ...TOLERANCE, names: ['Other'] }]));
    expect(other.code).toBe(1);
    expect(other.err).toContain(reported(CORE_SPEC));

    const second = await run(specRoot([TOLERANCE], { [OTHER_SPEC]: DECLARES }));
    expect(second.code).toBe(1);
    expect(second.err).toContain(reported(OTHER_SPEC));
    expect(second.err).not.toContain(reported(CORE_SPEC));
  });

  it('[V-17] an expired allow entry fails the run (invalid)', async () => {
    const done = await run(specRoot([{ ...TOLERANCE, expires: '2026-12-01' }]));

    expect(done.code).toBe(1);
    expect(done.err).toContain('vocabulary allow entry 0 expired on 2026-12-01');
  });

  it('[V-18] an allowed name without a finding is only a notice (valid)', async () => {
    const done = await run(specRoot([{ ...TOLERANCE, names: ['RunContext', 'Other'] }]));

    expect(done.code).toBe(0);
    expect(done.out).toContain('notice: allow entry 0 name Other matched nothing');
  });

  for (const [defect, allow, message] of BAD_ALLOW_FILES) {
    it(`[V-19] an allow file with ${defect} stops the run (exceptional)`, async () => {
      const done = await run(specRoot(allow));

      expect(done.code).toBe(2);
      expect(done.err).toMatch(message);
    });
  }
});
