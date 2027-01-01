import { describe, it, expect } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { trackerPort } from '../src/index.ts';
const early = '2026-12-01T10:00:00Z';
const late = '2026-12-02T10:00:00Z';
const label = 'wait:owner';
function row(event: string, created: string, name = label) {
  return { event, created_at: created, label: { name } };
}
async function read(events: readonly object[], code = 0) {
  const tracker = trackerPort({
    repository: 'octo/repo',
    trustedLogins: [],
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: '/bodies',
    exec:
      ({ args }) =>
      async () => {
        expect(args).toContain('--paginate');
        expect(args.some((a) => a.includes('/issues/1/events?'))).toBe(true);
        return Promise.resolve(
          ok({
            code,
            stdout: events.map((e) => JSON.stringify(e)).join('\n'),
            stderr: code === 0 ? '' : 'unavailable',
          }),
        );
      },
  });
  return tracker.labelTimes(1, label)({});
}
describe('reading label event history', () => {
  it('[QLT-01] takes the latest event of each kind across pages', async () => {
    const page = Array.from({ length: 100 }, () => row('labeled', early));
    expect(
      await read([...page, row('unlabeled', early), row('labeled', late), row('labeled', early)]),
    ).toMatchObject({ kind: 'ok', value: { on: late, off: early } });
  });
  it('[QLT-02] ignores other labels and nonlabel events', async () => {
    expect(
      await read([row('unlabeled', late), row('labeled', late, 'blocked'), { event: 'commented' }]),
    ).toMatchObject({ kind: 'ok', value: { on: undefined, off: late } });
  });
  it('[QLT-03] returns empty times without events', async () => {
    expect(await read([])).toMatchObject({ kind: 'ok', value: { on: undefined, off: undefined } });
  });
  it('[QLT-04] fails on a broken page or unreadable event', async () => {
    expect((await read([], 1)).kind).toBe('failure');
    for (const event of [{}, { event: 'labeled' }, row('labeled', 'invalid')])
      expect((await read([event])).kind).toBe('failure');
  });
});
