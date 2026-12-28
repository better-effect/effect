import { EventEmitter } from 'node:events';
import { describe, expect, it } from '@rstest/core';
import { listenCrashes } from '../src/airlocks/crash-guard.ts';

type Logged = readonly [string, Readonly<Record<string, string>>];

function rig(): {
  readonly target: EventEmitter;
  readonly logged: Logged[];
  readonly stop: () => void;
} {
  const target = new EventEmitter();
  const logged: Logged[] = [];
  const stop = listenCrashes(target, (event, detail) => {
    logged.push([event, detail]);
  });
  return { target, logged, stop };
}

describe('crash guard: unit tests generated from this BDD description: Given the guard on a process emitter, When a promise is rejected with no handler or an exception ends the process, Then one crash-guard event is logged with a bounded message, the process goes on after a rejection, and nothing is logged for other events', () => {
  it('[ADCR-01] an unhandled rejection with an Error logs one crash-guard event with its message (valid)', () => {
    const { target, logged } = rig();
    target.emit('unhandledRejection', new Error('boom'));
    expect(logged).toStrictEqual([['crash-guard', { kind: 'rejection', message: 'boom' }]]);
  });

  it('[ADCR-02] no event and no log when nothing crashed, and a released guard logs nothing (invalid)', () => {
    const { target, logged, stop } = rig();
    target.emit('SIGTERM');
    target.emit('warning', new Error('x'));
    expect(logged).toStrictEqual([]);
    stop();
    target.emit('unhandledRejection', new Error('late'));
    expect(logged).toStrictEqual([]);
    expect(target.listenerCount('unhandledRejection')).toBe(0);
    expect(target.listenerCount('uncaughtExceptionMonitor')).toBe(0);
  });

  it('[ADCR-03] a rejection with a value that is no Error, an object with no string form, and a long text are logged bounded (exceptional)', () => {
    const { target, logged } = rig();
    target.emit('unhandledRejection', 'plain text');
    target.emit('unhandledRejection', Object.create(null));
    target.emit('unhandledRejection', new Error('x'.repeat(1000)));
    expect(logged[0]?.[1]).toStrictEqual({ kind: 'rejection', message: 'plain text' });
    expect(logged[1]?.[1]).toStrictEqual({
      kind: 'rejection',
      message: 'a value that cannot be printed',
    });
    expect(logged[2]?.[1]['message']).toHaveLength(300);
  });

  it('[ADCR-04] an exception that ends the process is logged as an exception, and a token in the message is cut out (valid, exceptional)', () => {
    const { target, logged } = rig();
    target.emit('uncaughtExceptionMonitor', new Error(`fail ghp_${'a'.repeat(30)} end`));
    expect(logged).toStrictEqual([
      ['crash-guard', { kind: 'exception', message: 'fail [token] end' }],
    ]);
  });
});
