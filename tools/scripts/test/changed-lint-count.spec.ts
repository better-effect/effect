import { afterAll, describe, expect, it } from '@rstest/core';
import {
  CLEAN,
  FINDING,
  MEMO,
  PROCESS_TIMEOUT_MS,
  createFixtures,
  expectPass,
  expectRefusal,
  linesOf,
} from './support/changed-lint.ts';

const OTHER = 'packages/cache/src/other.ts';
const OLD = 'packages/cache/src/old.ts';
const MISSING = 'packages/cache/src/missing.ts';
const OUTSIDE = '../outside.ts';
const DOCS = 'docs/x.ts';
const FILES_FLAG = '--files';
const MEMO_TEXT = `${FINDING}debugger;\n`;

const { changed, cleanup, repository, run } = createFixtures();

afterAll(cleanup);

describe('[changed-lint] the --files mode counts the findings of the named files', () => {
  it(
    '[CLC-01] two named files print one count line each, in the order of the arguments, and exit 0',
    () => {
      const fixture = repository({ [MEMO]: MEMO_TEXT });
      const result = run(fixture, FILES_FLAG, MEMO, OTHER);
      expect(linesOf(result.stdout), result.stderr).toStrictEqual([
        'changed-lint: packages/cache/src/memo.ts 2 findings',
        'changed-lint: packages/cache/src/other.ts 0 findings',
      ]);
      expect(result.status, result.stderr).toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CLC-02] the same files named in the other order print in that order, and a path named twice prints one line',
    () => {
      const fixture = repository({ [MEMO]: MEMO_TEXT });
      const result = run(fixture, FILES_FLAG, OTHER, MEMO, MEMO);
      expect(linesOf(result.stdout), result.stderr).toStrictEqual([
        'changed-lint: packages/cache/src/other.ts 0 findings',
        'changed-lint: packages/cache/src/memo.ts 2 findings',
      ]);
      expect(result.status, result.stderr).toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CLC-03] a file with a finding committed on the base and not changed since is counted',
    () => {
      const fixture = repository({ [OLD]: FINDING });
      expectPass(
        run(fixture, FILES_FLAG, OLD),
        'changed-lint: packages/cache/src/old.ts 1 findings',
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CLC-04] --files with no path prints the usage line on stderr, exits 2 and prints nothing on stdout',
    () => {
      const fixture = repository({ [MEMO]: CLEAN });
      const result = run(fixture, FILES_FLAG);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(/--files <file>/);
      expect(result.status, result.stderr).toBe(2);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CLC-05] a missing path, a path outside the repository and a path outside the changed-lint scope are each refused with its reason and no count line',
    () => {
      const fixture = repository({ [MEMO]: CLEAN, [DOCS]: CLEAN });
      const refusals = [
        [MISSING, /does not exist/],
        [OUTSIDE, /outside the repository/],
        [DOCS, /outside the changed-lint scope/],
      ] as const;
      for (const [file, reason] of refusals) {
        const result = run(fixture, FILES_FLAG, file);
        expectRefusal(result, reason);
        expect(`${result.stdout}${result.stderr}`).toContain('nothing was linted');
        expect(result.stdout).not.toMatch(/^changed-lint: /m);
      }
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CLC-06] [regression] --base origin/main on a fixture with one changed clean file still prints the summary line',
    () => {
      const fixture = changed({ [MEMO]: CLEAN });
      expectPass(run(fixture, '--base', 'origin/main'), 'changed-lint: 1 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );
});
