import { afterAll, describe, expect, it } from '@rstest/core';
import { MEMO, PROCESS_TIMEOUT_MS } from './support/changed-lint.ts';
import {
  TRAILER,
  cleanFixtures,
  commitSweep,
  linesOf,
  repository,
  run,
  skipLine,
  textOf,
} from './support/oxlint-sweep-fixture.ts';

const NO_COMMENTS = '@better-effect/no-comments';
const COMMENTED =
  '// explains the record\nconst record = { key: 1 };\nexport const value = record.key; // trailing\n';
const SWEPT = 'const record = { key: 1 };\nexport const value = record.key;\n';

afterAll(cleanFixtures);

describe('[changed-lint] the sweep of no-comments', () => {
  it(
    '[MS-26] --sweep deletes an own-line and a trailing comment, names the trailer, and the commit passes',
    () => {
      const fixture = repository({ [MEMO]: COMMENTED });
      const swept = run(fixture, ['--sweep', NO_COMMENTS, MEMO]);
      expect(linesOf(swept.stdout), swept.stderr).toContain(
        `changed-lint: ${TRAILER} ${NO_COMMENTS}: rewrote 1 of 1 files; commit them with the trailer "${TRAILER}: ${NO_COMMENTS}"`,
      );
      expect(swept.status, swept.stderr).toBe(0);
      expect(textOf(fixture, MEMO)).toBe(SWEPT);
      commitSweep(fixture, {}, [NO_COMMENTS]);
      const checked = run(fixture);
      expect(linesOf(checked.stdout), checked.stderr).toContain(skipLine([NO_COMMENTS], MEMO));
      expect(checked.status, checked.stderr).toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );
});
