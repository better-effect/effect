import { describe, expect, it } from '@rstest/core';
import { eventsNamed, runScenario } from './support/run-main-run.ts';

const NONE = { SIGINT: 0, SIGTERM: 0, SIGHUP: 0 };

describe('runMain signals and shutdown', () => {
  it('[RMN-09] by default SIGINT and SIGTERM are handled and released after the end', () => {
    const term = runScenario('signal-default', 'SIGTERM');
    expect(eventsNamed(term, 'op-started')[0]?.['listeners']).toEqual({
      SIGINT: 1,
      SIGTERM: 1,
      SIGHUP: 0,
    });
    expect(eventsNamed(term, 'exit')[0]?.['listeners']).toEqual(NONE);
    expect(term.status).toBe(143);
    expect(runScenario('signal-default', 'SIGINT').status).toBe(130);
  });

  it('[RMN-10] the signals option replaces the defaults, and an empty list adds no listener', () => {
    const hangup = runScenario('signal-hup');
    expect(eventsNamed(hangup, 'op-started')[0]?.['listeners']).toEqual({
      SIGINT: 0,
      SIGTERM: 0,
      SIGHUP: 1,
    });
    expect(hangup.status).toBe(129);
    const none = runScenario('signal-none');
    expect(eventsNamed(none, 'op-started')[0]?.['listeners']).toEqual(NONE);
    expect(none.status).toBeNull();
  });

  it('[RMN-11] shutdown runs in order: abort, end of run, onShutdown, disposal, report, exit', () => {
    const run = runScenario('shutdown-order');
    expect(run.names).toEqual([
      'op-started',
      'abort',
      'run-end',
      'shutdown',
      'dispose',
      'report',
      'exit',
    ]);
    expect(eventsNamed(run, 'report')).toEqual([{ event: 'report', kind: 'aborted' }]);
    expect(run.status).toBe(143);
  });

  it('[RMN-12] an onShutdown that throws still disposes the deps and ends as a defect', () => {
    const run = runScenario('shutdown-throws');
    expect(run.names).toContain('dispose');
    expect(eventsNamed(run, 'report')[0]).toMatchObject({ kind: 'defect' });
    expect(run.status).toBe(1);
  });

  it('[RMN-13] a disposal that throws ends as a defect and exits with 1', () => {
    const run = runScenario('dispose-throws');
    expect(eventsNamed(run, 'report')[0]).toMatchObject({ kind: 'defect', name: 'Boom' });
    expect(run.status).toBe(1);
  });

  it('[RMN-14] a disposal that never settles is cut at exitTimeout with a TimeoutLimitError', () => {
    for (const argument of ['', 'report-throws']) {
      const run = runScenario('hung', argument, 15000);
      expect(run.status, argument).toBe(1);
      expect(eventsNamed(run, 'report'), argument).toEqual([
        { event: 'report', kind: 'defect', name: 'TimeoutLimitError', ms: 100 },
      ]);
    }
  });
});
