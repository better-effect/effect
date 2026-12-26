import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { Marker } from '@better-effect/zf-process-rules';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import {
  GATE_LOG_INDEX,
  gateLogInputs,
  lastHandoffRun,
  newestGateLogs,
  runFolderOf,
} from '../src/gate-log-inputs.ts';

const BASE = '/main/.git/ai-sdlc-scratchpad';
const PREVIOUS = 'octo/mbp/w-1@20261201T100000Z';
const CURRENT = 'octo/mbp/w-2@20261202T100000Z';
const SITE_DIR = `${BASE}/${CURRENT}`;

function marker(key: string, firstLine: string): Marker {
  return {
    key,
    firstLine,
    body: firstLine,
    url: 'https://x/1',
    createdAt: '2026-12-01T00:00:00Z',
    id: 1,
    on: 'issue',
    kind: 'comment',
  };
}

const released = (reason: string, id: string): Marker =>
  marker('released', `RELEASED stage=red worker=w lease-until=none reason=${reason} run=${id}`);

describe('gate logs of the last hand-off run: unit tests generated from this BDD description: Given the markers of an item and the run folders of this machine, When the director copies the newest gate logs for a code review or a green order, Then the newest hand-off run is the last released marker with reason handoff and a run field (ADGL-01), the run folder is named next to the folder of this run and a name with .. is refused (ADGL-02), only the logs of the newest gate round are copied, each cut to its last lines, with an index (ADGL-03, ADGL-04), and a missing run, folder or log gives one index that says none on this machine (ADGL-05, ADGL-06)', () => {
  it('[ADGL-01] the last hand-off run is the newest released marker with reason handoff and a run field (valid, invalid)', () => {
    const markers = [
      released('handoff', PREVIOUS),
      released('handoff', 'octo/mbp/w-3@20261203T100000Z'),
      released('blocked', 'octo/mbp/w-4@20261204T100000Z'),
      marker('released', 'RELEASED stage=red worker=w lease-until=none reason=handoff'),
    ];
    expect(lastHandoffRun(markers)).toBe('octo/mbp/w-3@20261203T100000Z');
    expect(lastHandoffRun([released('blocked', PREVIOUS)])).toBeUndefined();
    expect(lastHandoffRun([])).toBeUndefined();
  });

  it('[ADGL-02] the run folder is next to the folder of this run; a run id with .. or an unrelated run folder is refused (valid, invalid)', () => {
    const site = { files: memoryFolder(), runDir: SITE_DIR, runId: CURRENT };
    expect(runFolderOf(site, PREVIOUS)).toBe(`${BASE}/${PREVIOUS}`);
    expect(runFolderOf(site, 'a/../../etc')).toBeUndefined();
    expect(runFolderOf(site, '/etc/passwd')).toBeUndefined();
    expect(runFolderOf({ ...site, runDir: '/other/place' }, PREVIOUS)).toBeUndefined();
  });

  it('[ADGL-03] only the logs of the newest gate round are kept, in name order (valid)', () => {
    expect(
      newestGateLogs([
        'gate-1-preflight.log',
        'gate-2-red-proof-1.log',
        'gate-2-preflight.log',
        'prepare-1.log',
        'gate-x.log',
      ]),
    ).toStrictEqual(['gate-2-preflight.log', 'gate-2-red-proof-1.log']);
    expect(newestGateLogs(['prepare-1.log'])).toStrictEqual([]);
  });

  it('[ADGL-04] the logs of the newest round are copied with an index, each cut to its last 2000 lines (valid)', async () => {
    const long = Array.from({ length: 2500 }, (_, at) => `line ${String(at)}`).join('\n');
    const files = memoryFolder({
      [`${BASE}/${PREVIOUS}/logs/gate-1-preflight.log`]: 'old',
      [`${BASE}/${PREVIOUS}/logs/gate-2-preflight.log`]: long,
    });
    const out = valueOf(
      await run(
        gateLogInputs({ files, runDir: SITE_DIR, runId: CURRENT }, [released('handoff', PREVIOUS)]),
      ),
    );
    expect(out.map((file) => file.name)).toStrictEqual([
      GATE_LOG_INDEX,
      'gate-logs/gate-2-preflight.log',
    ]);
    const copy = out[1]?.text ?? '';
    expect(copy.split('\n')[0]).toBe('line 500');
    expect(copy).toContain('line 2499');
    expect(out[0]?.text).toContain(PREVIOUS);
    expect(out[0]?.text).toContain('inputs/gate-logs/gate-2-preflight.log');
  });

  it('[ADGL-05] no hand-off run, a run folder that is not on this machine and a run with no gate log each give an index that says none on this machine (invalid)', async () => {
    const empty = memoryFolder();
    const site = { files: empty, runDir: SITE_DIR, runId: CURRENT };
    const noRun = valueOf(await run(gateLogInputs(site, [])));
    expect(noRun).toHaveLength(1);
    expect(noRun[0]?.text).toContain('none on this machine: no hand-off run');
    const away = valueOf(await run(gateLogInputs(site, [released('handoff', PREVIOUS)])));
    expect(away[0]?.text).toContain('none on this machine');
    expect(away[0]?.text).toContain('is not on this machine');
    expect(away[0]?.text).toContain('This is no gap of the item: do not report it.');
    expect(noRun[0]?.text).not.toContain('no gap');
    const bare = memoryFolder({ [`${BASE}/${PREVIOUS}/logs/prepare-1.log`]: 'x' });
    const none = valueOf(
      await run(
        gateLogInputs({ files: bare, runDir: SITE_DIR, runId: CURRENT }, [
          released('handoff', PREVIOUS),
        ]),
      ),
    );
    expect(none[0]?.text).toContain('left no gate log');
  });

  it('[ADGL-06] a folder that cannot be listed or a log that cannot be read gives the none index and never fails (exceptional)', async () => {
    const files = memoryFolder({ [`${BASE}/${PREVIOUS}/logs/gate-1-preflight.log`]: 'x' });
    files.failNext('list');
    const out = valueOf(
      await run(
        gateLogInputs({ files, runDir: SITE_DIR, runId: CURRENT }, [released('handoff', PREVIOUS)]),
      ),
    );
    expect(out[0]?.text).toContain('none on this machine');
  });
});
