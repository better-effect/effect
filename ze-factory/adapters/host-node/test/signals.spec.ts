import { EventEmitter } from 'node:events';
import { describe, expect, it } from '@rstest/core';
import { FORCE_AFTER, listenSignals, listenSupervisorSignals } from '../src/airlocks/signals.ts';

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

  it('[ADSG-01b] SIGHUP of a closed terminal counts as a SIGTERM, so the director drains and does not die with live claims', () => {
    const target = new EventEmitter();
    const port = listenSignals(target);
    target.emit('SIGHUP');
    expect(port.counts()).toStrictEqual({ sigint: 0, sigterm: 1 });
    port.close();
    expect(target.listenerCount('SIGHUP')).toBe(0);
  });

  it('[ADSG-02] arrival resolves at the next signal and not before', async () => {
    const target = new EventEmitter();
    const port = listenSignals(target);
    let arrived = false;
    const waiting = port.arrival().then(() => {
      arrived = true;
    });
    await Promise.resolve();
    expect(arrived).toBe(false);
    target.emit('SIGTERM');
    await waiting;
    expect(arrived).toBe(true);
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
    expect(forced).toBe(0);
    target.emit('SIGINT');
    expect(forced).toBe(1);
    target.emit('SIGINT');
    expect(forced).toBe(1);
    expect(port.counts()).toStrictEqual({ sigint: 3, sigterm: 2 });
    expect(FORCE_AFTER).toBe(4);
  });

  it('[ADSG-20] SIGHUP and SIGTERM call the quiet hook and count as a drain signal, and SIGINT does not call it (valid)', () => {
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
    expect(port.counts()).toStrictEqual({ sigint: 1, sigterm: 2 });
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
    const first = port.arrival().then(() => {
      arrived += 1;
    });
    await Promise.resolve();
    expect(arrived).toBe(0);
    target.emit('SIGINT');
    await first;
    const second = port.arrival().then(() => {
      arrived += 1;
    });
    port.close();
    await second;
    expect(arrived).toBe(2);
    expect(target.listenerCount('SIGINT')).toBe(0);
    expect(target.listenerCount('SIGTERM')).toBe(0);
    expect(target.listenerCount('SIGHUP')).toBe(0);
  });
});
