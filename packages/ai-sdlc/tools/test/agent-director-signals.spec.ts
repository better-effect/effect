import { EventEmitter } from 'node:events';
import { describe, expect, it } from '@rstest/core';
import { listenSignals } from '../agent-director/src/airlocks/signals.ts';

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
});
