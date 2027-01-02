import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { stopNow } from '../src/stop-now.ts';
import { pressEscape } from '../src/stop-jobs.ts';
import { runningSlot, stopRig } from './support/stop-rig.ts';
import type { StopRig } from './support/stop-rig.ts';

const DIALOG = [
  'Some tool wants to run a command',
  'Do you want to proceed?',
  '❯ 1. Yes',
  '  2. No',
].join('\n');

async function value<A, E>(op: Op<A, E>): Promise<A> {
  const result = await op({});
  if (result.kind !== 'ok') return panic(new Error(`the op did not return: ${result.kind}`));
  return result.value;
}

function keysOf(r: StopRig): readonly string[] {
  return r.core.calls
    .filter((call) => call.method === 'keys')
    .map((call) => JSON.stringify(call.args));
}

describe('stop keys: unit tests generated from this BDD description: Given a stop of a slot whose terminal shows a dialog, a model at work, or no readable screen, When the stop presses esc, Then esc goes only to a terminal that shows the model working, no key goes into a dialog or an unreadable screen, and the slot of a dialog needs a person', () => {
  it('[ADSK-01] a working agent with a plain screen gets esc (valid)', async () => {
    const r = stopRig({ working: true });
    r.core.setScreen('mbp-worker-1', 'Thinking... (esc to interrupt)');
    const slot = r.cell.get().slots[0];
    if (slot === undefined) return panic(new Error('no slot'));
    const pending = value(pressEscape(r.ports, slot));
    await r.clock.advance(10_000);
    await r.clock.advance(10_000);
    await r.clock.advance(10_000);
    await pending;
    expect(keysOf(r)[0]).toContain('esc');
  });

  it('[ADSK-02] a working agent whose screen shows an approval dialog gets no key and its session needs a person (invalid)', async () => {
    const r = stopRig({ working: true });
    r.core.setScreen('mbp-worker-1', DIALOG);
    const slot = r.cell.get().slots[0];
    if (slot === undefined) return panic(new Error('no slot'));
    await value(pressEscape(r.ports, slot));
    expect(keysOf(r)).toStrictEqual([]);
    expect(r.cell.get().slots[0]?.session.state).toBe('needs-person');
    expect(r.log.events.some((entry) => entry.event === 'esc-withheld')).toBe(true);
    expect(r.cell.get().holds).toMatchObject([
      { scope: 'slot:mbp-worker-1', cause: 'esc-withheld', evidence: 'dialog' },
    ]);
  });

  it('[ADSK-03] a blocked agent gets no key and its session needs a person (invalid)', async () => {
    const r = stopRig({ working: true });
    r.core.setStatus('mbp-worker-1', 'blocked');
    r.core.setScreen('mbp-worker-1', 'A dialog nobody knows');
    const slot = r.cell.get().slots[0];
    if (slot === undefined) return panic(new Error('no slot'));
    await value(pressEscape(r.ports, slot));
    expect(keysOf(r)).toStrictEqual([]);
    expect(r.cell.get().slots[0]?.session.state).toBe('needs-person');
    expect(r.cell.get().holds?.[0]).toMatchObject({ cause: 'esc-withheld', evidence: 'blocked' });
  });

  it('[ADSK-04] a working agent whose screen cannot be read gets no key (exceptional)', async () => {
    const r = stopRig({ working: true });
    r.core.failNext('read', 'down');
    const slot = r.cell.get().slots[0];
    if (slot === undefined) return panic(new Error('no slot'));
    await value(pressEscape(r.ports, slot));
    expect(keysOf(r)).toStrictEqual([]);
  });

  it('[ADSK-05] a stop now with a dialog on the pane still releases the claim and sends no key (valid)', async () => {
    const r = stopRig({ slots: [runningSlot('mbp-worker-1', 7)], working: true });
    r.core.setScreen('mbp-worker-1', DIALOG);
    const report = await value(stopNow(r.ports, { runs: r.runs, signalsAtStart: 0 }));
    expect(report.live).toStrictEqual([]);
    expect(keysOf(r)).toStrictEqual([]);
    expect(r.finished).toHaveLength(1);
  });
});
