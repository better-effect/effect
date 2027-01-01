import { describe, expect, it } from '@rstest/core';
import { samplesOf } from '../src/gate-times.ts';

describe('the runner log available to jobs', () => {
  it('[JGT-01] reads successful checks and no other payload while signalling partial reads (exceptional)', () => {
    const at = '2026-12-01T00:00:00Z';
    const since = Date.parse(at);
    const event = {
      at,
      event: 'gate-ran',
      runId: 'a',
      detail: { gate: 'build', result: 'ok', ms: 125, extra: 'private' },
    };
    const lines = [
      event,
      { ...event, event: 'gate-cached' },
      { ...event, at: '2026-11-30T00:00:00Z' },
      { ...event, detail: { ...event.detail, result: 'failed' } },
    ].map((row) => JSON.stringify(row));
    const expected = [{ gate: 'build', ms: 125, at: since, run: 'a' }];
    expect(samplesOf(lines.join('\n'), since)).toStrictEqual({ samples: expected, unread: false });
    lines.push('{');
    expect(samplesOf(lines.join('\n'), since)).toStrictEqual({ samples: expected, unread: true });
  });
});
