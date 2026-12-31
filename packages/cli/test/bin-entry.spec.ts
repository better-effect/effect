import { panic } from '@better-effect/core';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { attempt } from '../src/airlocks/attempt.ts';
import { scanBuiltText } from '../src/dist-scan.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { exitCodeOf } from '../src/main.ts';
import { PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const MAIN_PATH = resolve(import.meta.dirname, '../src/main.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const unshowable = (): Error => {
  const bare = new Error();
  Object.setPrototypeOf(bare, null);
  return bare;
};

describe('the cli bin entry', () => {
  it('[BE-01] the bin source has no module-level await', () => {
    expect(scanBuiltText('src/main.ts', readFileSync(MAIN_PATH, 'utf8'))).toStrictEqual([]);
  });

  it('[BE-02] exitCodeOf passes the code on and turns a rejection into the internal-error code', async () => {
    const reports: string[] = [];
    const report = (text: string): void => {
      reports.push(text);
    };
    expect(await valueOfOp(exitCodeOf(Promise.resolve(3), report))).toBe(3);
    expect(reports).toStrictEqual([]);

    expect(await valueOfOp(exitCodeOf(Promise.reject(new Error('boom')), report))).toBe(
      ExitCode.INTERNAL,
    );
    expect(reports).toStrictEqual([
      expect.stringMatching(/^better-effect: internal error:[\s\S]*boom/u),
    ]);
  });

  it(
    '[BE-03] [regression] the bin keeps exit codes 0 for --help and 2 for an unknown flag',
    () => {
      const help = spawnSync(process.execPath, [SOURCE_CONDITION, MAIN_PATH, '--help'], {
        encoding: 'utf8',
      });
      expect(help.status).toBe(ExitCode.OK);
      const unknown = spawnSync(
        process.execPath,
        [SOURCE_CONDITION, MAIN_PATH, 'check', '--frobnicate'],
        { encoding: 'utf8' },
      );
      expect(unknown.status).toBe(ExitCode.USAGE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[BE-04] [regression] a rejection value that cannot be turned into text still gets one report line', async () => {
    const reports: string[] = [];
    const pending = Promise.reject(unshowable());
    expect((await attempt(async () => pending)).kind).toBe('failure');
    const code = await valueOfOp(
      exitCodeOf(pending, (text) => {
        reports.push(text);
      }),
    );
    expect(code).toBe(ExitCode.INTERNAL);
    expect(reports).toStrictEqual([
      expect.stringMatching(/^better-effect: internal error: [^\n]+\n$/u),
    ]);
  });

  it('[BE-05] [regression] a report that throws changes nothing', async () => {
    let calls = 0;
    const report = (): void => {
      calls += 1;
      panic(new Error('sink'));
    };
    expect(await valueOfOp(exitCodeOf(Promise.reject(new Error('boom')), report))).toBe(
      ExitCode.INTERNAL,
    );
    expect(calls).toBe(1);
    expect(await valueOfOp(exitCodeOf(Promise.reject(unshowable()), report))).toBe(
      ExitCode.INTERNAL,
    );
    expect(calls).toBe(2);
  });
});
