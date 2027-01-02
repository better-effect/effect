import { describe, expect, it } from '@rstest/core';
import { eventsNamed, runScenario } from './support/run-main-run.ts';

const NONE = { SIGINT: 0, SIGTERM: 0, SIGHUP: 0 };

describe('runMain signals and shutdown', () => {
  for (const [id, title, mode, status] of [
    ['KUSG-1', 'a once list that gets no signal releases only its own listeners', 'normal', 0],
    ['KUSG-2', 'the first signal of a once list releases only its own listeners', 'abort', 130],
    ['KUSG-3', '[regression] an array keeps its listeners until the end', 'array', 130],
  ] as const) {
    it(`[${id}] ${title}`, () => {
      const run = runScenario('signal-once', mode);
      const during = { ...NONE, SIGINT: 2, SIGTERM: 1 };
      const other = { ...NONE, SIGINT: 1 };
      const afterFirst = { abort: other, array: during };
      expect(run.status).toBe(status);
      expect(eventsNamed(run, 'op-started')).toStrictEqual([
        { event: 'op-started', listeners: during },
      ]);
      expect(eventsNamed(run, 'other')).toStrictEqual(
        mode === 'normal' ? [] : [{ event: 'other' }],
      );
      expect(eventsNamed(run, 'after-first')).toStrictEqual(
        mode === 'normal' ? [] : [{ event: 'after-first', listeners: afterFirst[mode] }],
      );
      expect(eventsNamed(run, 'released')).toStrictEqual([
        { event: 'released', listeners: other, reads: mode === 'array' ? 0 : 1 },
      ]);
      expect(eventsNamed(run, 'exit')[0]?.['listeners']).toStrictEqual(NONE);
    });
  }

  for (const [id, title, argument, firstLine] of [
    [
      'KUSG-4',
      'an error reading the second name releases the first listener',
      'throwing',
      'Error: signals-marker',
    ],
    [
      'KUSG-5',
      'an unusable second name fails startup and releases the first listener',
      'invalid',
      'TypeError: runMain: invalid signal in once',
    ],
    [
      'KUSG-6',
      'a once value that is not an array fails startup with its message',
      'not-array',
      'TypeError: runMain: signals must be an array or an object with a once array',
    ],
  ] as const) {
    it(`[${id}] ${title}`, () => {
      const run = runScenario('signal-partial', argument);
      expect(run.status).toBe(1);
      expect(run.printed.map((text) => text.split('\n')[0])).toStrictEqual([firstLine]);
      expect(run.names).toStrictEqual(['released', 'exit']);
      expect(eventsNamed(run, 'released')).toStrictEqual([
        { event: 'released', listeners: { ...NONE, SIGINT: 1 } },
      ]);
      expect(eventsNamed(run, 'exit')[0]?.['listeners']).toStrictEqual(NONE);
    });
  }

  it('[RMN-09] by default SIGINT and SIGTERM are handled and released after the end', () => {
    const term = runScenario('signal-default', 'SIGTERM');
    expect(eventsNamed(term, 'op-started')[0]?.['listeners']).toStrictEqual({
      SIGINT: 1,
      SIGTERM: 1,
      SIGHUP: 0,
    });
    expect(eventsNamed(term, 'exit')[0]?.['listeners']).toStrictEqual(NONE);
    expect(term.status).toBe(143);
    expect(runScenario('signal-default', 'SIGINT').status).toBe(130);
  });

  it('[RMN-10] the signals option replaces the defaults, and an empty list adds no listener', () => {
    const hangup = runScenario('signal-hup');
    expect(eventsNamed(hangup, 'op-started')[0]?.['listeners']).toStrictEqual({
      SIGINT: 0,
      SIGTERM: 0,
      SIGHUP: 1,
    });
    expect(hangup.status).toBe(129);
    const none = runScenario('signal-none');
    expect(eventsNamed(none, 'op-started')[0]?.['listeners']).toStrictEqual(NONE);
    expect(none.status).toBeNull();
  });

  it('[RMN-11] shutdown runs in order: abort, end of run, onShutdown, disposal, report, exit', () => {
    const run = runScenario('shutdown-order');
    expect(run.names).toStrictEqual([
      'op-started',
      'abort',
      'run-end',
      'shutdown',
      'dispose',
      'report',
      'exit',
    ]);
    expect(eventsNamed(run, 'report')).toStrictEqual([{ event: 'report', kind: 'aborted' }]);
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
      expect(eventsNamed(run, 'report'), argument).toStrictEqual([
        { event: 'report', kind: 'defect', name: 'TimeoutLimitError', ms: 100 },
      ]);
    }
  });
});
