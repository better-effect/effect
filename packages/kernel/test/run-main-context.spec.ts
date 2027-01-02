import { describe, expect, it } from '@rstest/core';
import { eventsNamed, runScenario } from './support/run-main-run.ts';

const NONE = { SIGINT: 0, SIGTERM: 0, SIGHUP: 0 };

describe('runMain context', () => {
  it('[RMN-30] the runHook of context is called for the entry op and the op it uses', () => {
    const run = runScenario('context-hook');
    expect(eventsNamed(run, 'hook').map((event) => event['name'])).toStrictEqual([
      'outer',
      'inner',
    ]);
    expect(eventsNamed(run, 'report')).toStrictEqual([{ event: 'report', kind: 'ok' }]);
    expect(run.status).toBe(0);
  });

  it('[RMN-31] the ops see the clock and random of context', () => {
    const run = runScenario('context-fields');
    expect(eventsNamed(run, 'fields')).toStrictEqual([{ event: 'fields', now: 42, random: 0.25 }]);
    expect(run.status).toBe(0);
  });

  it('[RMN-32] [regression] signal, shutdown, waitUntil and detachGraceMs in context are ignored', () => {
    const run = runScenario('context-caller-keys');
    expect(eventsNamed(run, 'op-started')).toStrictEqual([{ event: 'op-started', aborted: false }]);
    expect(eventsNamed(run, 'detached')).toStrictEqual([{ event: 'detached', aborted: false }]);
    expect(eventsNamed(run, 'report')).toStrictEqual([{ event: 'report', kind: 'aborted' }]);
    expect(run.status).toBe(143);
  });

  it('[RMN-33] a context getter that throws throws at the call and starts nothing', () => {
    const run = runScenario('context-throws');
    expect(eventsNamed(run, 'threw')).toStrictEqual([
      { event: 'threw', name: 'Boom', listeners: NONE },
    ]);
    expect(run.names).not.toContain('started');
  });

  it('[RMN-29] a change to context after the call has no effect', () => {
    const run = runScenario('context-mutated');
    expect(eventsNamed(run, 'hook').map((event) => event['name'])).toStrictEqual([
      'outer',
      'inner',
    ]);
    expect(run.status).toBe(0);
  });
});
