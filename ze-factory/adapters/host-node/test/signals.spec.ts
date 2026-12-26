import { EventEmitter } from 'node:events';
import { describe, expect, it } from '@rstest/core';
import {
  FORCE_AFTER,
  ignoreHangups,
  listenSignals,
  listenSupervisorSignals,
  WAKE_SIGNAL,
} from '../src/airlocks/signals.ts';

describe('signals: unit tests generated from this BDD description: Given the listeners, When signals come, Then they are counted and never acted on', () => {
  it('[ADSG-01] SIGINT and SIGTERM are counted apart', () => {
    const target = new EventEmitter();
    const port = listenSignals(target);
    expect(port.counts()).toStrictEqual({ sigint: 0, sigterm: 0 });
    target.emit('SIGINT');
    target.emit('SIGINT');
    target.emit('SIGTERM');
    expect(port.counts()).toStrictEqual({ sigint: 2, sigterm: 1 });
  });

  it('[ADSG-01b] SIGHUP of a closed terminal is not counted, so the runner goes on and does not drain (valid)', () => {
    const target = new EventEmitter();
    const port = listenSignals(target);
    target.emit('SIGHUP');
    expect(port.counts()).toStrictEqual({ sigint: 0, sigterm: 0 });
    port.close();
    expect(target.listenerCount('SIGHUP')).toBe(0);
  });

  it('[ADSG-02] arrival resolves at the next signal and not before', async () => {
    const target = new EventEmitter();
    const port = listenSignals(target);
    let arrived = false;
    const watchArrival = async (): Promise<void> => {
      await port.arrival();
      arrived = true;
    };
    const waiting = watchArrival();
    await Promise.resolve();
    expect(arrived).toBe(false);
    target.emit('SIGTERM');
    await waiting;
    expect(arrived).toBe(true);
  });

  it('[RSM-24] the wake signal resolves the arrival, is counted as no stop, and its listener goes at close (valid)', async () => {
    const target = new EventEmitter();
    const port = listenSignals(target);
    const waiting = port.arrival();
    target.emit(WAKE_SIGNAL);
    await waiting;
    expect(port.counts()).toStrictEqual({ sigint: 0, sigterm: 0 });
    port.close();
    expect(target.listenerCount(WAKE_SIGNAL)).toBe(0);
  });

  it('[ADSG-03] close removes both listeners', () => {
    const target = new EventEmitter();
    const port = listenSignals(target);
    expect(target.listenerCount('SIGINT')).toBe(1);
    expect(target.listenerCount('SIGTERM')).toBe(1);
    port.close();
    expect(target.listenerCount('SIGINT')).toBe(0);
    expect(target.listenerCount('SIGTERM')).toBe(0);
    target.emit('SIGINT');
    expect(port.counts()).toStrictEqual({ sigint: 0, sigterm: 0 });
  });

  it('[ADSG-19] the fourth signal runs the force hook once, and a fifth signal runs nothing more (exceptional)', () => {
    const target = new EventEmitter();
    let forced = 0;
    const port = listenSignals(target, {
      force: {
        after: FORCE_AFTER,
        run: () => {
          forced += 1;
        },
      },
    });
    target.emit('SIGINT');
    target.emit('SIGTERM');
    target.emit('SIGHUP');
    target.emit('SIGTERM');
    expect(forced).toBe(0);
    target.emit('SIGINT');
    expect(forced).toBe(1);
    target.emit('SIGINT');
    expect(forced).toBe(1);
    expect(port.counts()).toStrictEqual({ sigint: 3, sigterm: 2 });
    expect(FORCE_AFTER).toBe(4);
  });

  it('[ADSG-20] SIGTERM calls the quiet hook and counts as a drain signal, SIGINT does not call it, and SIGHUP calls it but counts nothing (valid)', () => {
    const target = new EventEmitter();
    const quiet: string[] = [];
    const port = listenSignals(target, {
      onQuiet: (name) => {
        quiet.push(name);
      },
    });
    target.emit('SIGINT');
    target.emit('SIGHUP');
    target.emit('SIGTERM');
    expect(quiet).toStrictEqual(['SIGHUP', 'SIGTERM']);
    expect(port.counts()).toStrictEqual({ sigint: 1, sigterm: 1 });
  });

  it('[ADSG-21] the first SIGHUP says it was ignored once, and the next ones do not say it again (valid)', () => {
    const target = new EventEmitter();
    const said: string[] = [];
    listenSignals(target, {
      onIgnored: (name) => {
        said.push(name);
      },
    });
    target.emit('SIGHUP');
    target.emit('SIGHUP');
    target.emit('SIGHUP');
    expect(said).toStrictEqual(['SIGHUP']);
  });

  it('[ADSG-22] SIGHUP never wakes an arrival waiter and never runs the force hook, even after many (invalid)', async () => {
    const target = new EventEmitter();
    let forced = 0;
    const port = listenSignals(target, {
      force: {
        after: 1,
        run: () => {
          forced += 1;
        },
      },
    });
    let arrived = false;
    const watchArrival = async (): Promise<void> => {
      await port.arrival();
      arrived = true;
    };
    const waiting = watchArrival();
    for (let count = 0; count < 5; count += 1) target.emit('SIGHUP');
    await Promise.resolve();
    expect(arrived).toBe(false);
    expect(forced).toBe(0);
    target.emit('SIGINT');
    await waiting;
    expect(forced).toBe(1);
  });

  it('[ADSG-23] ignoreHangups keeps a SIGHUP listener alive before the runner listens, and its release removes it (exceptional)', () => {
    const target = new EventEmitter();
    const release = ignoreHangups(target);
    expect(target.listenerCount('SIGHUP')).toBe(1);
    target.emit('SIGHUP');
    release();
    expect(target.listenerCount('SIGHUP')).toBe(0);
  });

  it('[ADSG-30] the supervisor counts SIGINT and does not forward it, counts SIGTERM and forwards it once, and a person stop is set (valid)', () => {
    const target = new EventEmitter();
    let termed = 0;
    const port = listenSupervisorSignals(target, () => {
      termed += 1;
    });
    expect(port.personStopped()).toBe(false);
    target.emit('SIGINT');
    expect(port.personStopped()).toBe(true);
    expect(termed).toBe(0);
    target.emit('SIGTERM');
    target.emit('SIGTERM');
    expect(termed).toBe(1);
    expect(port.counts()).toStrictEqual({ sigint: 1, sigterm: 2 });
  });

  it('[ADSG-31] the supervisor ignores SIGHUP: nothing is counted and nothing is forwarded (invalid)', () => {
    const target = new EventEmitter();
    let termed = 0;
    const port = listenSupervisorSignals(target, () => {
      termed += 1;
    });
    target.emit('SIGHUP');
    expect(port.personStopped()).toBe(false);
    expect(port.counts()).toStrictEqual({ sigint: 0, sigterm: 0 });
    expect(termed).toBe(0);
    expect(target.listenerCount('SIGHUP')).toBe(1);
  });

  it('[ADSG-32] arrival resolves at the next signal, close wakes a waiter and removes every listener (exceptional)', async () => {
    const target = new EventEmitter();
    const port = listenSupervisorSignals(target, () => undefined);
    let arrived = 0;
    const countArrival = async (): Promise<void> => {
      await port.arrival();
      arrived += 1;
    };
    const first = countArrival();
    await Promise.resolve();
    expect(arrived).toBe(0);
    target.emit('SIGINT');
    await first;
    const second = countArrival();
    port.close();
    await second;
    expect(arrived).toBe(2);
    expect(target.listenerCount('SIGINT')).toBe(0);
    expect(target.listenerCount('SIGTERM')).toBe(0);
    expect(target.listenerCount('SIGHUP')).toBe(0);
  });
});
