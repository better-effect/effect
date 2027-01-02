import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { USAGE } from '@better-effect/tools-otel-report';
import { sampleOrder, sampleResult } from '@better-effect/zf-testkit';
import { CHECK_RESULT_USAGE } from '../src/check-result.ts';

const SOURCE = path.join(import.meta.dirname, '../src');
const CHECK_RESULT = path.join(SOURCE, 'check-result-main.ts');
const OTEL_REPORT = path.join(SOURCE, 'otel-report-main.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const CHILD_LIMIT_MS = 30_000;
const CASE_MS = 90_000;
const LAYOUT = ['--process-folder', 'process', '--process-entry', 'start.md'];
const CHECKED_TEXT = [
  'check-result: ok',
  'not checked here: the fields of marker lines, the targets of effects, the push and the gates. The runner checks them with the facts of the tracker and of the worktree.',
  '',
].join('\n');
const EMPTY_REPORT = [
  'slot  harness  session  last  state  verdict  model  tools  errors  tokens in/cached/out  cost',
  'sources: session-server no-data',
  '',
].join('\n');

let work = '';

beforeEach(() => {
  work = realpathSync(mkdtempSync(path.join(tmpdir(), 'main-entries-')));
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

function started(entry: string, words: readonly string[]) {
  const ended = spawnSync(execPath, [SOURCE_CONDITION, entry, ...words], {
    cwd: work,
    encoding: 'utf8',
    env: { PATH: path.dirname(execPath), HOME: work },
    timeout: CHILD_LIMIT_MS,
  });
  return { status: ended.status, stdout: ended.stdout, stderr: ended.stderr };
}

function written(name: string, text: string): string {
  const file = path.join(work, name);
  writeFileSync(file, text);
  return file;
}

function logFolder(name: string): string {
  const folder = path.join(work, name);
  mkdirSync(folder);
  return folder;
}

describe('check-result entry', () => {
  it(
    '[CRE-01] [regression] a good file ends with 0 and broken JSON with 1, each with its report on stdout',
    () => {
      written('work-order.json', JSON.stringify(sampleOrder({ state: 'green' })));
      const good = written('good.json', JSON.stringify(sampleResult()));
      const broken = written('broken.json', '{not json');
      expect(started(CHECK_RESULT, [good])).toStrictEqual({
        status: 0,
        stdout: CHECKED_TEXT,
        stderr: '',
      });
      expect(started(CHECK_RESULT, [broken])).toStrictEqual({
        status: 1,
        stdout: 'check-result: 1 problem\n- file: the file is not valid JSON\n',
        stderr: '',
      });
    },
    CASE_MS,
  );

  it(
    '[CRE-02] [regression] no file and a relative path end with 2 and the reason on stdout',
    () => {
      expect(started(CHECK_RESULT, [])).toStrictEqual({
        status: 2,
        stdout: `${CHECK_RESULT_USAGE}\n`,
        stderr: '',
      });
      expect(started(CHECK_RESULT, ['result.json'])).toStrictEqual({
        status: 2,
        stdout: 'check-result: give an absolute path of the result file\n',
        stderr: '',
      });
    },
    CASE_MS,
  );
});

describe('otel-report entry', () => {
  it(
    '[ORE-01] [regression] a folder with an empty log ends with 0, the empty table and the server row on stdout',
    () => {
      const folder = logFolder('logs');
      written('logs/logs.jsonl', '');
      expect(started(OTEL_REPORT, [...LAYOUT, '--dir', folder])).toStrictEqual({
        status: 0,
        stdout: EMPTY_REPORT,
        stderr: '',
      });
    },
    CASE_MS,
  );

  it(
    '[ORE-02] [regression] wrong words end with 2 and no log file with 1, each with its reason on stderr',
    () => {
      const folder = logFolder('none');
      expect(started(OTEL_REPORT, ['--unknown'])).toStrictEqual({
        status: 2,
        stdout: '',
        stderr: `${USAGE}\n`,
      });
      expect(started(OTEL_REPORT, [...LAYOUT, '--dir', folder])).toStrictEqual({
        status: 1,
        stdout: '',
        stderr: `otel-report: no log file changed in the window under ${folder}\n`,
      });
    },
    CASE_MS,
  );
});
