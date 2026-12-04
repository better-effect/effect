/*
@cli @DL-37
Feature: the cli bin entry runs without top-level await (packages/cli)
  As a maintainer who publishes the command
  I want the bin entry to run without module-level await and to keep its exit codes
  So that the published build has no top-level await anywhere and a caller of the command sees no difference

  The bin block runs only when main.ts is the started script. It does not await at module level: it hands the promise
  of main(...) to exitCodeOf together with a writer to standard error, and sets process.exitCode from the result.

  exitCodeOf(pending, report) resolves to the exit code of pending. When pending rejects, it gives report one text,
  "better-effect: internal error: " followed by the stack or the message, and resolves to the internal-error code 7.
  It never rejects. A report that throws changes nothing: the promise still resolves to 7.

  The [BE-03] case already passes before the change. It guards the exit codes that the rewrite of the bin block could
  break, so its name carries [regression] (owner decision Q86).

  Scenario: [BE-01] the bin source has no module-level await
    Given the source text of packages/cli/src/main.ts
    When scanBuiltText runs on it
    Then there are no findings

  Scenario: [BE-02] exitCodeOf passes the code on and turns a rejection into the internal-error code
    Given a promise that resolves to 3
    When exitCodeOf runs
    Then it resolves to 3 and report is not called
    Given a promise that rejects with the error "boom"
    When exitCodeOf runs
    Then it resolves to 7
    And report gets one text that starts with "better-effect: internal error:" and contains "boom"

  Scenario: [BE-03] [regression] the bin keeps exit codes 0 for --help and 2 for an unknown flag
    Given the bin started as a Node process
    When it runs with --help, and with check --frobnicate
    Then the exit codes are 0 and 2

  Scenario: [BE-04] [regression] a rejection value that cannot be turned into text still gets one report line
    Given a promise that rejects with an object that has no prototype, so it cannot be turned into text
    When exitCodeOf runs
    Then it resolves to 7
    And report gets exactly one text, one line that starts with "better-effect: internal error: "

  Scenario: [BE-05] [regression] a report that throws changes nothing
    Given a report that throws
    When exitCodeOf gets a promise that rejects with an error
    Then it resolves to 7 and report was called once
    When exitCodeOf gets a promise that rejects with the object that cannot be turned into text
    Then it resolves to 7 and report was called once more

Unit tests are generated from this BDD description.
*/
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { scanBuiltText } from '../src/dist-scan.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { exitCodeOf } from '../src/main.ts';

const MAIN_PATH = resolve(import.meta.dirname, '../src/main.ts');
// Deliberately no Error: the rejection lint rule reads the type, and the value must not turn into text.
const unshowable = (): Error => Object.create(null) as Error;

describe('the cli bin entry', () => {
  it('[BE-01] the bin source has no module-level await', () => {
    expect(scanBuiltText('src/main.ts', readFileSync(MAIN_PATH, 'utf8'))).toEqual([]);
  });

  it('[BE-02] exitCodeOf passes the code on and turns a rejection into the internal-error code', async () => {
    const reports: string[] = [];
    const report = (text: string): void => {
      reports.push(text);
    };
    expect(await exitCodeOf(Promise.resolve(3), report)).toBe(3);
    expect(reports).toEqual([]);

    expect(await exitCodeOf(Promise.reject(new Error('boom')), report)).toBe(ExitCode.INTERNAL);
    expect(reports).toEqual([expect.stringMatching(/^better-effect: internal error:[\s\S]*boom/u)]);
  });

  it('[BE-03] [regression] the bin keeps exit codes 0 for --help and 2 for an unknown flag', () => {
    const help = spawnSync(process.execPath, [MAIN_PATH, '--help'], { encoding: 'utf8' });
    expect(help.status).toBe(ExitCode.OK);
    const unknown = spawnSync(process.execPath, [MAIN_PATH, 'check', '--frobnicate'], {
      encoding: 'utf8',
    });
    expect(unknown.status).toBe(ExitCode.USAGE);
  });

  it('[BE-04] [regression] a rejection value that cannot be turned into text still gets one report line', async () => {
    const reports: string[] = [];
    const code = await exitCodeOf(Promise.reject(unshowable()), (text) => {
      reports.push(text);
    });
    expect(code).toBe(ExitCode.INTERNAL);
    expect(reports).toEqual([expect.stringMatching(/^better-effect: internal error: [^\n]+\n$/u)]);
  });

  it('[BE-05] [regression] a report that throws changes nothing', async () => {
    let calls = 0;
    const report = (): void => {
      calls += 1;
      throw new Error('sink');
    };
    expect(await exitCodeOf(Promise.reject(new Error('boom')), report)).toBe(ExitCode.INTERNAL);
    expect(calls).toBe(1);
    expect(await exitCodeOf(Promise.reject(unshowable()), report)).toBe(ExitCode.INTERNAL);
    expect(calls).toBe(2);
  });
});
