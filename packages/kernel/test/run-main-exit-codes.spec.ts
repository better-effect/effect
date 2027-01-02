import { describe, expect, it } from '@rstest/core';
import { eventsNamed, runScenario } from './support/run-main-run.ts';

describe('runMain exit codes and report', () => {
  it('[RMN-01] a program that ends ok returns before the op ends and exits with 0', () => {
    const run = runScenario('ok');
    expect(run.names).toStrictEqual(['returned', 'op-end', 'exit']);
    expect(run.status).toBe(0);
  });

  it('[RMN-02] a failure with no exitCode prints once and exits with 1', () => {
    const run = runScenario('fail-default');
    expect(run.status).toBe(1);
    expect(run.printed).toHaveLength(1);
    expect(run.printed[0]).toContain('boom-marker');
  });

  it('[RMN-03] exitCode gets the failure and its result is the exit code', () => {
    const run = runScenario('fail-mapped');
    expect(eventsNamed(run, 'exit-code-called')).toStrictEqual([
      { event: 'exit-code-called', name: 'ConfigInvalid' },
    ]);
    expect(run.status).toBe(78);
  });

  it('[RMN-04] a defect exits with 1, prints once and never calls exitCode', () => {
    const run = runScenario('defect');
    expect(run.status).toBe(1);
    expect(eventsNamed(run, 'exit-code-called')).toStrictEqual([]);
    expect(run.printed).toHaveLength(1);
    expect(run.printed[0]).toContain('defect-marker');
  });

  it('[RMN-05] an exitCode result outside 0 to 255 prints one RangeError and exits with 1', () => {
    for (const bad of ['256', '1.5', '-1']) {
      const run = runScenario('bad-code', bad);
      expect(run.status, bad).toBe(1);
      expect(run.printed, bad).toHaveLength(1);
      expect(run.printed[0], bad).toContain('RangeError');
      expect(run.printed[0], bad).toMatch(/0\D+255/);
      expect(eventsNamed(run, 'report'), bad).toStrictEqual([
        { event: 'report', kind: 'failure', name: 'Boom' },
      ]);
    }
  });

  it('[RMN-06] an exitCode that throws prints the thrown value once and exits with 1', () => {
    const run = runScenario('code-throws');
    expect(run.status).toBe(1);
    expect(run.printed).toHaveLength(1);
    expect(run.printed[0]).toContain('exitcode-marker');
    expect(eventsNamed(run, 'report')).toHaveLength(1);
  });

  it('[RMN-07] report false prints nothing, and a report function gets the result once', () => {
    const silent = runScenario('report-false');
    expect(silent.status).toBe(1);
    expect(silent.printed).toStrictEqual([]);
    const custom = runScenario('report-fn');
    expect(custom.status).toBe(1);
    expect(custom.printed).toStrictEqual([]);
    expect(eventsNamed(custom, 'report')).toStrictEqual([
      { event: 'report', kind: 'failure', name: 'Boom' },
    ]);
  });

  it('[RMN-08] a report that throws prints the thrown value once and exits with 1', () => {
    const run = runScenario('report-throws');
    expect(run.status).toBe(1);
    expect(run.printed).toHaveLength(1);
    expect(run.printed[0]).toContain('report-marker');
  });

  it('[RMN-15] an infinite or very long exitTimeout does not delay exit or warn', () => {
    for (const value of ['Infinity', '3000000000']) {
      const run = runScenario('timeout-ok', value);
      expect(run.status, value).toBe(0);
      expect(eventsNamed(run, 'warning'), value).toStrictEqual([]);
    }
  });

  it('[RMN-16] a negative or NaN exitTimeout throws a RangeError at the call and starts nothing', () => {
    for (const value of ['-1', 'NaN']) {
      const run = runScenario('timeout-invalid', value);
      expect(eventsNamed(run, 'threw'), value).toStrictEqual([
        { event: 'threw', name: 'RangeError', listeners: { SIGINT: 0, SIGTERM: 0, SIGHUP: 0 } },
      ]);
      expect(run.names, value).not.toContain('op-end');
      expect(run.status, value).toBe(0);
    }
  });

  it('[RMN-17] a runtime with no process object throws a TypeError at the call', () => {
    const run = runScenario('no-process');
    expect(run.names).toStrictEqual(['threw', 'exit']);
    expect(eventsNamed(run, 'threw')).toStrictEqual([{ event: 'threw', name: 'TypeError' }]);
  });

  it('[RMN-18] options from untyped code that break the start print once and exit with 1', () => {
    const run = runScenario('bad-options');
    expect(run.status).toBe(1);
    expect(run.printed).toHaveLength(1);
    expect(eventsNamed(run, 'unhandled')).toStrictEqual([]);
  });
});
