import { describe, expect, it } from '@rstest/core';
import { eventProblems } from '@better-effect/zf-model';
import { noteAppOff } from '../src/app-off.ts';

const WHY = 'GitHub App: no key file on this machine, the user token sends the calls';

function noted(why: string | undefined): {
  readonly shown: readonly unknown[];
  readonly events: readonly object[];
} {
  const shown: unknown[] = [];
  const events: object[] = [];
  noteAppOff(why, {
    show: (stream, lines) => shown.push([stream, ...lines]),
    log: { event: (entry) => events.push(entry) },
  });
  return { shown, events };
}

describe('the note of a start with no key of the App: unit tests generated from this BDD description: Given the reason why the App sends no calls, or no reason, When the runner starts, Then one warning line and one event tell the reason, and with no reason nothing is told', () => {
  it('[AOF-01] a reason gives one warning line and one event (valid)', () => {
    expect(noted(WHY)).toStrictEqual({
      shown: [['err', `WARN ${WHY}`]],
      events: [{ event: 'github-app-off', detail: { why: WHY } }],
    });
  });

  it('[AOF-02] no reason gives no line and no event (invalid)', () => {
    expect(noted(undefined)).toStrictEqual({ shown: [], events: [] });
  });

  it('[AOF-03] the event holds the schema of the event log (exceptional)', () => {
    const [event] = noted(WHY).events;
    const line = { at: '2026-01-01T00:00:00Z', v: 2, ...event };
    expect(eventProblems(line)).toStrictEqual([]);
  });
});
