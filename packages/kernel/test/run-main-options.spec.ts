import { describe, expect, it } from '@rstest/core';
import { eventsNamed, runScenario } from './support/run-main-run.ts';

const READ_ONCE = Object.freeze({
  deps: 1,
  exitCode: 1,
  exitTimeout: 1,
  onShutdown: 1,
  report: 1,
  signals: 1,
});

describe('runMain reads its options once at the call', () => {
  it('[RMN-25] fields changed while main runs do not change disposal, hooks or the exit code', () => {
    const run = runScenario('options-changed');
    expect(eventsNamed(run, 'shutdown')).toStrictEqual([{ event: 'shutdown', which: 'original' }]);
    expect(eventsNamed(run, 'dispose')).toStrictEqual([{ event: 'dispose', which: 'original' }]);
    expect(eventsNamed(run, 'exit-code-called')).toStrictEqual([
      { event: 'exit-code-called', which: 'original' },
    ]);
    expect(eventsNamed(run, 'report')).toStrictEqual([
      { event: 'report', which: 'original', kind: 'failure', name: 'Boom' },
    ]);
    expect(run.status).toBe(7);
  });

  it('[RMN-26] [regression] a signals list changed while main waits keeps the original listener', () => {
    const run = runScenario('signals-changed');
    const hooked = { SIGINT: 0, SIGTERM: 1, SIGHUP: 0 };
    expect(eventsNamed(run, 'op-started')[0]?.['listeners']).toStrictEqual(hooked);
    expect(eventsNamed(run, 'signals-changed')[0]?.['listeners']).toStrictEqual(hooked);
    expect(eventsNamed(run, 'exit')[0]?.['listeners']).toStrictEqual({
      SIGINT: 0,
      SIGTERM: 0,
      SIGHUP: 0,
    });
    expect(run.status).toBe(143);
  });

  it('[RMN-27] each of the six option fields is read exactly once before the first op starts', () => {
    const run = runScenario('options-counted');
    expect(eventsNamed(run, 'op-started')[0]?.['reads']).toStrictEqual(READ_ONCE);
    expect(eventsNamed(run, 'reads-at-exit')[0]?.['reads']).toStrictEqual(READ_ONCE);
    expect(run.status).toBe(3);
  });

  it('[RMN-28] an onShutdown getter that throws prints once, starts no op and exits with 1', () => {
    const run = runScenario('options-getter-throws');
    expect(run.names).not.toContain('op-started');
    expect(run.names).not.toContain('op-end');
    expect(run.names).not.toContain('unhandled');
    expect(run.printed).toHaveLength(1);
    expect(run.printed[0]).toContain('getter-marker');
    expect(run.status).toBe(1);
  });
});
