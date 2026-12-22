import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import {
  TEST_TIMES_VARIABLE,
  testTimes,
  timesOf,
  timesReporter,
  writeTimes,
} from '@better-effect/tools-io/test-times';

const ROOT = '/repo/pkg';

describe('rstest test times: unit tests generated from this BDD description: Given a folder in the variable BE_TEST_TIMES, When a package runs its tests with the shared reporter, Then the run writes the duration of every test file, the slowest first, to one JSON file named after the project; and with no folder in the variable the config has no reporter and the output of the run stays as it was', () => {
  const folders: string[] = [];

  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  const tempFolder = (): string => {
    const folder = mkdtempSync(path.join(tmpdir(), 'test-times-'));
    folders.push(folder);
    return folder;
  };

  it('[BTT-01] the files are listed with a path relative to the package, rounded to milliseconds and sorted by time, the slowest first, and by name when the time is the same (valid)', () => {
    expect(
      timesOf(
        [
          { testPath: `${ROOT}/test/b.spec.ts`, duration: 10.4 },
          { testPath: `${ROOT}/test/a.spec.ts`, duration: 10.4 },
          { testPath: `${ROOT}/test/slow.spec.ts`, duration: 2500.6 },
        ],
        ROOT,
      ),
    ).toEqual([
      { file: 'test/slow.spec.ts', durationMs: 2501 },
      { file: 'test/a.spec.ts', durationMs: 10 },
      { file: 'test/b.spec.ts', durationMs: 10 },
    ]);
  });

  it('[BTT-02] a file with no duration counts as 0 and no file gives an empty list (exceptional)', () => {
    expect(timesOf([{ testPath: `${ROOT}/test/x.spec.ts` }], ROOT)).toEqual([
      { file: 'test/x.spec.ts', durationMs: 0 },
    ]);
    expect(timesOf([], ROOT)).toEqual([]);
  });

  it('[BTT-03] with no folder in the variable, or an empty one, the config holds no reporter (valid, invalid)', () => {
    expect(testTimes('p', ROOT, {})).toEqual({});
    expect(testTimes('p', ROOT, { [TEST_TIMES_VARIABLE]: '  ' })).toEqual({});
  });

  it('[BTT-04] with a folder the config keeps the default reporter and adds the times reporter (valid)', () => {
    const config = testTimes('p', ROOT, { [TEST_TIMES_VARIABLE]: '/x' });
    expect(config.reporters).toHaveLength(2);
    expect(Array.isArray(config.reporters) ? config.reporters[0] : undefined).toBe('default');
  });

  it('[BTT-05] writing the times makes the folder and writes the JSON file of the project (valid)', async () => {
    const folder = path.join(tempFolder(), 'nested', 'times');
    const failed = await run(
      writeTimes(folder, 'zf-cli', ROOT, [{ testPath: `${ROOT}/test/a.spec.ts`, duration: 12 }]),
    );
    expect(failed).toEqual({ kind: 'ok', value: undefined });
    const written: unknown = JSON.parse(readFileSync(path.join(folder, 'zf-cli.json'), 'utf8'));
    expect(written).toEqual({
      project: 'zf-cli',
      files: [{ file: 'test/a.spec.ts', durationMs: 12 }],
    });
  });

  it('[BTT-06] a folder that cannot be made does not throw: the text of the failure is returned for stderr (exceptional)', async () => {
    const blocker = path.join(tempFolder(), 'file');
    writeFileSync(blocker, 'x');
    const failed = await run(writeTimes(path.join(blocker, 'under'), 'p', ROOT, []));
    expect(failed.kind === 'ok' ? failed.value : '').toContain('test-times: cannot write p.json');
  });

  it('[BTT-07] the reporter does not flush the output streams, because it prints nothing itself (valid)', () => {
    expect(timesReporter('/x', 'p', ROOT).flushOutputStreams).toBe(false);
  });
});
