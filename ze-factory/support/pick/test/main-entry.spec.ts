import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { NOTHING, USAGE } from '../src/pick.ts';
import { ISSUE_FIELDS, PAGE } from '../src/tracker-rows.ts';

const MAIN = path.join(import.meta.dirname, '../src/main.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const CHILD_LIMIT_MS = 30_000;
const CASE_MS = 60_000;
const REPOSITORY = 'octo/none';
const WORDS = [
  '--worker',
  'octo/mbp/mbp-worker-1',
  '--model',
  'claude-opus-5-6',
  '--repo',
  REPOSITORY,
];
const ISSUES_CALL = `gh api --paginate repos/${REPOSITORY}/issues?state=open&${PAGE} --jq ${ISSUE_FIELDS}`;
const EMPTY_BOARD = '#!/bin/sh\nexit 0\n';
const NO_ISSUES = `#!/bin/sh
case "$*" in
  *issues?state=open*) echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;;
esac
exit 0
`;

let work = '';

beforeEach(() => {
  work = mkdtempSync(path.join(tmpdir(), 'pick-entry-'));
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

function started(gh: string, words: readonly string[]) {
  const bin = path.join(work, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'gh'), gh);
  chmodSync(path.join(bin, 'gh'), 0o755);
  const ended = spawnSync(execPath, [SOURCE_CONDITION, MAIN, ...words], {
    cwd: work,
    encoding: 'utf8',
    env: { PATH: bin, HOME: work, TMPDIR: work, GH_TOKEN: 'none' },
    timeout: CHILD_LIMIT_MS,
  });
  return { status: ended.status, stdout: ended.stdout, stderr: ended.stderr };
}

describe('pick entry', () => {
  it(
    '[PKE-01] [regression] an empty board ends with 0, the text on stdout and the cache note on stderr',
    () => {
      expect(started(EMPTY_BOARD, WORDS)).toStrictEqual({
        status: 0,
        stdout: `${NOTHING}\n`,
        stderr: 'cache: 0/4\n',
      });
    },
    CASE_MS,
  );

  it(
    '[PKE-02] [regression] wrong words end with 2 and the usage on stderr',
    () => {
      expect(started(EMPTY_BOARD, ['--worker'])).toStrictEqual({
        status: 2,
        stdout: '',
        stderr: `${USAGE}\n`,
      });
    },
    CASE_MS,
  );

  it(
    '[PKE-03] [regression] a tracker that fails ends with 1, its reason and the cache note on stderr, and no error name',
    () => {
      const ended = started(NO_ISSUES, WORDS);
      expect(ended).toStrictEqual({
        status: 1,
        stdout: '',
        stderr: `pick: ${ISSUES_CALL}: Command failed: ${ISSUES_CALL}\ngh: Not Found (HTTP 404)\n\ncache: 0/3\n`,
      });
      expect(ended.stderr).not.toContain('PickFailedError');
    },
    CASE_MS,
  );
});
