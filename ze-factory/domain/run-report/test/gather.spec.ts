import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { folderFacts } from '../src/folder.ts';
import { gatherReport, runsRootOf } from '../src/gather.ts';
import type { GatherInput } from '../src/gather.ts';
import type { RunReport } from '../src/report-types.ts';
import { parseEvents } from '../src/events.ts';
import { endLine, lineOf } from './support/events.ts';

const ROOT = '/repo/.git/scratch/o/m';
const RUN = 'o/m/w1@20261220T090000Z';
const DIR = `${ROOT}/w1@20261220T090000Z`;
const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 20, 9, 0, 0);
const ORDER_JSON = JSON.stringify({
  state: 'red-review',
  model: 'grok-4.7',
  issue: { number: 384 },
});

function seeded(): ReturnType<typeof memoryFolder> {
  const files = memoryFolder({
    [`${DIR}/work-order.md`]: '# order',
    [`${DIR}/work-order.json`]: ORDER_JSON,
    [`${DIR}/result-1.json`]: '{}',
    [`${DIR}/result-2.json`]: '{}',
    [`${DIR}/result-accepted.json`]: '{}',
    [`${DIR}/run-ended.json`]: 'x',
    [`${DIR}/work-order-2.md`]:
      '# Work order\n\nYou asked for: issue 5. The agent-director did it:\nmore',
    [`${DIR}/work-order-10.md`]:
      '# Work order\n\nYour result was refused: effect 1 (comment) was refused: x.\n',
  });
  files.times.set(`${DIR}/work-order.md`, T0 + 2 * MIN);
  files.times.set(`${DIR}/result-1.json`, T0 + 12 * MIN);
  files.times.set(`${DIR}/result-2.json`, T0 + 30 * MIN);
  files.times.set(`${DIR}/result-accepted.json`, T0 + 32 * MIN);
  files.times.set(`${DIR}/run-ended.json`, T0 + 35 * MIN);
  return files;
}

function valueOf<A>(result: Result<A, unknown>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

async function gathered(input: GatherInput): Promise<RunReport> {
  return valueOf(await runOp(gatherReport(input)));
}

async function facts(files: ReturnType<typeof memoryFolder>, dir = DIR) {
  return valueOf(await runOp(folderFacts(files, dir)));
}

describe('run report gather: unit tests generated from this BDD description: Given run folders with a work order, results, an accepted result, an end mark and round files, When the report reads them through the run files port, Then the file times, the state, the model, the issue and line 3 of each round file come out in the order of the round numbers, the first result is result-1.json or else result.json, a missing file is no problem, a failed read or a missing folder is counted as unreadable and never stops the report, and the folder of a run is found from the config root or from a saved transcript path', () => {
  it('[ADRR-30] the times, the order facts and the causes of the rounds are read in round order (valid)', async () => {
    expect(await facts(seeded())).toStrictEqual({
      orderAt: T0 + 2 * MIN,
      firstResultAt: T0 + 12 * MIN,
      acceptedAt: T0 + 32 * MIN,
      endedAt: T0 + 35 * MIN,
      state: 'red-review',
      model: 'grok-4.7',
      issue: 384,
      causes: [
        'You asked for: issue 5. The agent-director did it:',
        'Your result was refused: effect 1 (comment) was refused: x.',
      ],
      unreadable: 0,
    });
  });

  it('[ADRR-31] a folder with result.json only uses it as the first result, and a folder with no accepted result has none (valid)', async () => {
    const files = memoryFolder({
      [`${DIR}/work-order.md`]: '# order',
      [`${DIR}/result.json`]: '{}',
    });
    files.times.set(`${DIR}/work-order.md`, 10);
    files.times.set(`${DIR}/result.json`, 20);
    const read = await facts(files);
    expect(read).toMatchObject({
      orderAt: 10,
      firstResultAt: 20,
      acceptedAt: undefined,
      endedAt: undefined,
    });
    expect(read.unreadable).toBe(0);
  });

  it('[ADRR-32] a read that fails is counted and the other facts still come out (invalid)', async () => {
    const files = seeded();
    files.failNext('modifiedAt');
    files.failNext('list');
    const read = await facts(files);
    expect(read.unreadable).toBe(3);
    expect(read.state).toBe('red-review');
    expect(read.acceptedAt).toBe(T0 + 32 * MIN);
  });

  it('[ADRR-42] the target, the row and the summary of the state swap in the accepted result come out, and an accepted result with no swap has none (valid, invalid)', async () => {
    const swap = {
      kind: 'swap-state-label',
      from: 'red-review',
      to: 'green',
      row: 'tests-approve',
    };
    const read = await facts(
      memoryFolder({
        [`${DIR}/result-accepted.json`]: JSON.stringify({ effects: [swap], summary: 'x' }),
      }),
    );
    expect(read).toMatchObject({ swapTo: 'green', swapRow: 'tests-approve', summary: 'x' });
    expect((await facts(seeded())).swapTo).toBeUndefined();
  });

  it('[ADRR-33] a folder that does not exist is one unreadable and has no facts, and broken order JSON is no state (exceptional)', async () => {
    const none = await facts(memoryFolder(), `${ROOT}/gone`);
    expect(none).toMatchObject({ orderAt: undefined, state: undefined, causes: [], unreadable: 1 });
    const broken = memoryFolder({
      [`${DIR}/work-order.json`]: '{broken',
      [`${DIR}/work-order-2.md`]: 'a\nb',
    });
    const read = await facts(broken);
    expect(read).toMatchObject({ state: undefined, model: undefined, issue: undefined });
    expect(read.unreadable).toBe(1);
  });

  it('[ADRR-34] the report finds the folders from the given root, with the end mark of the run (valid)', async () => {
    const files = seeded();
    const text = endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z', extra: { state: 'red' } });
    const result = await gathered({
      files,
      eventsText: text,
      runsRoot: '/repo/.git/scratch',
      from: 0,
      to: T0 + 60 * MIN,
    });
    expect(result.rounds.map((row) => row.group)).toStrictEqual([
      'input request',
      'refused effect',
    ]);
    expect(result.times[0]?.phases[0]).toStrictEqual({ runs: 1, median: 2, max: 2 });
    expect(result.unreadable).toBe(0);
  });

  it('[ADRR-35] with no root the folders are found from a saved transcript path, and with none the runs count as unreadable (valid)', async () => {
    const files = seeded();
    const saved = lineOf({
      at: '2026-12-20T09:39:00.000Z',
      event: 'transcript-saved',
      slot: 'w1',
      detail: { path: `${DIR}/transcript.txt` },
    });
    const text = [saved, endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z' })].join('\n');
    expect(runsRootOf(parseEvents(text).events)).toBe('/repo/.git/scratch');
    const found = await gathered({
      files,
      eventsText: text,
      runsRoot: undefined,
      from: 0,
      to: T0 + 60 * MIN,
    });
    expect(found.times[0]?.state).toBe('red-review');
    const lost = await gathered({
      files,
      eventsText: endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z' }),
      runsRoot: undefined,
      from: 0,
      to: T0 + 60 * MIN,
    });
    expect(lost.unreadable).toBe(1);
    expect(lost.ends).toHaveLength(1);
  });

  it('[ADRR-36] a missing events file gives an empty report and a path that does not end with the run id gives no root (exceptional)', async () => {
    const empty = await gathered({
      files: memoryFolder(),
      eventsText: undefined,
      runsRoot: undefined,
      from: 0,
      to: T0 + 60 * MIN,
    });
    expect(empty.ends).toStrictEqual([]);
    expect(empty.unreadable).toBe(0);
    const odd = lineOf({
      at: '2026-12-20T09:39:00.000Z',
      event: 'transcript-saved',
      runId: RUN,
      detail: { path: '/elsewhere/transcript.txt' },
    });
    expect(runsRootOf(parseEvents(odd).events)).toBeUndefined();
  });

  it('[ADRR-42] a saved event that names its run id gives the root with no run end, and the root of an old event still comes from the run ends (valid)', () => {
    const named = lineOf({
      at: '2026-12-20T09:39:00.000Z',
      event: 'transcript-saved',
      runId: RUN,
      detail: { path: `${DIR}/transcript.txt` },
    });
    expect(runsRootOf(parseEvents(named).events)).toBe('/repo/.git/scratch');
  });

  it('[ADRR-43] a run id that is not a run id is never read as a folder, even with a root, and counts as unreadable (invalid)', async () => {
    const files = seeded();
    const text = [
      endLine({ run: '../../../etc/x@20261220T090000Z', at: '2026-12-20T09:40:00.000Z' }),
      endLine({ run: 'o/m/../w1@20261220T090000Z', at: '2026-12-20T09:41:00.000Z' }),
      endLine({ run: RUN, at: '2026-12-20T09:42:00.000Z' }),
    ].join('\n');
    const result = await gathered({
      files,
      eventsText: text,
      runsRoot: '/repo/.git/scratch',
      from: 0,
      to: T0 + 60 * MIN,
    });
    expect(result.unreadable).toBe(2);
    expect(result.ends).toHaveLength(3);
    const touched = files.calls.filter((call) => call.includes('etc') || call.includes('..'));
    expect(touched).toStrictEqual([]);
    expect(result.times[0]?.state).toBe('red-review');
  });

  it('[ADRR-44] a root that an event path gives must be absolute and plain, and the root of the config wins when it is given (invalid, exceptional)', async () => {
    const lineFor = (file: string): string =>
      lineOf({
        at: '2026-12-20T09:39:00.000Z',
        event: 'transcript-saved',
        runId: RUN,
        detail: { path: file },
      });
    expect(
      runsRootOf(parseEvents(lineFor(`relative/${RUN}/transcript.txt`)).events),
    ).toBeUndefined();
    expect(
      runsRootOf(parseEvents(lineFor(`/a/../b/${RUN}/transcript.txt`)).events),
    ).toBeUndefined();
    const files = seeded();
    const text = [
      lineFor(`/other/root/${RUN}/transcript.txt`),
      endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z' }),
    ].join('\n');
    const result = await gathered({
      files,
      eventsText: text,
      runsRoot: '/repo/.git/scratch',
      from: 0,
      to: T0 + 60 * MIN,
    });
    expect(result.times[0]?.state).toBe('red-review');
    expect(files.calls.some((call) => call.includes('/other/root'))).toBe(false);
  });

  it('[ADRR-45] the report reads only the lines of the window: a broken line before it is no problem and a run that ended before it is not read (valid, exceptional)', async () => {
    const files = seeded();
    const text = [
      '{"at":"2026-12-18T09:00:00.000Z","detail":{"broken":',
      endLine({ run: 'o/m/old@20261218T090000Z', at: '2026-12-18T09:40:00.000Z' }),
      endLine({ run: RUN, at: '2026-12-20T09:40:00.000Z' }),
    ].join('\n');
    const result = await gathered({
      files,
      eventsText: text,
      runsRoot: '/repo/.git/scratch',
      from: Date.UTC(2026, 11, 20),
      to: Date.UTC(2026, 11, 21),
    });
    expect(result.unreadable).toBe(0);
    expect(result.ends).toHaveLength(1);
    expect(files.calls.some((call) => call.includes('old@'))).toBe(false);
  });
});
