import { EventEmitter } from 'node:events';
import { describe, expect, it } from '@rstest/core';
import { fakeClock, ok, op, run } from '@better-effect/kernel';
import { EXIT, HANDOVER_VARIABLE } from '@better-effect/zf-model';
import { bootstrapEntry } from '../src/bootstrap.ts';
import { launchText, readLaunch, readLegacy } from '../src/handover.ts';
import { processTargets } from '../src/process-targets.ts';
import { newHealState } from '../src/supervisor-heal.ts';

const place = { restart: 2, last: { code: 75, signal: null, livedMs: 200 }, heal: newHealState() };

async function boot(
  ends: readonly (number | null)[],
  mutate?: (text: string, target: EventEmitter) => string | undefined,
) {
  const target = new EventEmitter();
  const targets = processTargets();
  const seen: (number | undefined)[] = [];
  let handover: string | undefined;
  const lines: string[] = [];
  const result = await run(
    bootstrapEntry({
      target,
      targets,
      args: ['--once'],
      clock: fakeClock(),
      event: () => undefined,
      env: { AGENT_DIRECTOR_RESTART: '2' },
      say: (line) => {
        lines.push(line);
      },
      read: () =>
        op('test-read')(async () =>
          Promise.resolve(mutate ? mutate(handover ?? '', target) : handover),
        ),
      spawn: ({ entry, env, args }) => {
        expect(entry).toEqual(targets.supervisor);
        expect(entry.at(-1)).toContain('supervisor-main.ts');
        expect(args).toStrictEqual(['--once']);
        expect(env['AGENT_DIRECTOR_RESTART']).toBeUndefined();
        const launch = readLaunch(env[HANDOVER_VARIABLE] ?? '');
        expect(launch).toBeDefined();
        seen.push(launch?.from?.restart);
        const code = ends[seen.length - 1] ?? null;
        handover = launchText(launch?.attempt ?? '', { ...place, restart: seen.length });
        return ok({
          done: Promise.resolve({ code, signal: code === null ? 'SIGKILL' : null, livedMs: 500 }),
          term: () => true,
        });
      },
    }),
  );
  expect(target.eventNames()).toStrictEqual([]);
  return { seen, result, lines };
}

describe('CLI bootstrap', () => {
  it('only replaces a closed supervisor after a valid handover on each 78', async () => {
    expect(await boot([78, 78, 78, 0])).toMatchObject({
      seen: [undefined, 1, 2, 3],
      result: { kind: 'ok', value: 0 },
    });
  });
  it('propagates terminal status and stops after supervisor loss', async () => {
    for (const code of [1, 5, 75, 76, 130, null]) {
      expect(await boot([code, 0])).toMatchObject({
        seen: [undefined],
        result: { kind: 'failure', error: { code: code ?? EXIT.fault } },
      });
    }
  });
  it('rejects stale, missing, corrupt and incompatible renewal state', async () => {
    for (const wrong of [undefined, '', '{}', '{', JSON.stringify(place)]) {
      expect(await boot([78, 0], () => wrong)).toMatchObject({
        seen: [undefined],
        result: { kind: 'failure', error: { code: EXIT.fault } },
      });
    }
    for (const field of [
      { version: 2 },
      { attempt: 'b22dd994-62aa-44ec-9539-f367cd480ba3' },
      { from: { ...place, heal: { fails: -1 } } },
      { from: { ...place, last: null } },
      { from: { ...place, restart: 0 } },
    ]) {
      expect(
        await boot([78, 0], (text) => JSON.stringify({ ...JSON.parse(text), ...field })),
      ).toMatchObject({
        seen: [undefined],
        result: { kind: 'failure', error: { code: EXIT.fault } },
      });
    }
  });
  it('rejects repeated restart counters even with a fresh attempt ID', async () => {
    expect(
      await boot([78, 78, 0], (text) =>
        JSON.stringify({ ...JSON.parse(text), from: { ...place, restart: 1 } }),
      ),
    ).toMatchObject({
      seen: [undefined, 1],
      result: { kind: 'failure', error: { code: EXIT.fault } },
    });
  });
  it('blocks replacement when stop races handover read', async () => {
    expect(
      await boot([78, 0], (text, target) => {
        target.emit('SIGTERM');
        return text;
      }),
    ).toMatchObject({ seen: [undefined], result: { kind: 'failure', error: { code: 130 } } });
  });
  it('recognises only complete legacy handovers', () => {
    expect(readLegacy(JSON.stringify(place))).toStrictEqual(place);
    for (const text of [
      '',
      '{}',
      JSON.stringify({ ...place, version: 2 }),
      JSON.stringify({ ...place, last: { ...place.last, code: 0 } }),
    ])
      expect(readLegacy(text)).toBeUndefined();
  });
});
