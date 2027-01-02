import { describe, expect, it } from '@rstest/core';
import { CAUSE_NOT_READ, NEWER_NOT_READ } from '../src/causes.ts';
import { SESSION_GAP, fileOf, rig, trace } from './support/rig.ts';
import type { Item, Rig, RunSeed } from './support/rig.ts';

const shaOf = (n: number): string => n.toString(16).padStart(40, '0');
const wipOf = (n: number): string =>
  `\nwip: branch=wip/7 sha=${shaOf(n)} folder=.wip/run-${String(n)}`;
const pathOf = (n: number): string => `${shaOf(n)}:.wip/run-${String(n)}/trace.md`;
const fileFor = (cause: string): string => `TRACE worker=w model=m\nread: a.md\ncause: ${cause}`;

const failing = (notes: readonly string[], over: RunSeed = {}, number = 7): Item => ({
  number,
  comments: notes.map((note, i) => trace({ outcome: 'failed', hours: i + 1, note, ...over })),
});
const newestFirst = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, i) => wipOf(i + 1));

const causesOf = async (r: Rig): Promise<readonly string[]> =>
  fileOf((await r.pass()).plan).hits.map(({ cause }) => cause);

const gitCalls = ({ git }: Rig): readonly string[] =>
  git.calls.map(({ method, args }) =>
    method === 'showFile' ? args.map(String).join(':') : method,
  );

describe('the cause of a hit: unit tests generated from this BDD description: Given failed runs whose note on the issue is the short one, When a session starts, Then the hit has the newest cause that the notes on the wip branch hold', () => {
  it('[HCS-01] the cause comes from the trace.md of the newest failed run, after one fetch, and no older note is read, also with CRLF (valid)', async () => {
    const files = { [pathOf(1)]: fileFor('gate-tool-fault'), [pathOf(2)]: fileFor('old') };
    for (const end of ['', '\n', '\r\n']) {
      const notes = newestFirst(3).map((note) => `${note}${end}`);
      const r = rig({ items: [failing(notes)], files });
      expect(await causesOf(r)).toStrictEqual(['gate-tool-fault']);
      expect(gitCalls(r)).toStrictEqual(['fetch', pathOf(1)]);
    }
  });

  it('[HCS-02] a newer cause on the branch wins over an older one on the issue, and a newer one on the issue needs no git (valid)', async () => {
    const files = { [pathOf(1)]: fileFor('on the branch') };
    const older = rig({ items: [failing([wipOf(1), '\ncause: on the issue', ''])], files });
    expect(await causesOf(older)).toStrictEqual(['on the branch']);
    const newer = rig({ items: [failing(['\ncause: on the issue', wipOf(1), wipOf(1)])], files });
    expect(await causesOf(newer)).toStrictEqual(['on the issue']);
    expect(gitCalls(newer)).toStrictEqual([]);
  });

  it('[HCS-03] a note that is gone, empty or no trace is not read: the next older cause counts, and with none the hit says so (exceptional)', async () => {
    for (const lost of [{}, { [pathOf(1)]: '' }, { [pathOf(1)]: 'cause: not of a trace' }]) {
      const next = rig({
        items: [failing(newestFirst(3))],
        files: { ...lost, [pathOf(2)]: fileFor('older') },
      });
      expect(await causesOf(next)).toStrictEqual([`${NEWER_NOT_READ}older`]);
      const none = rig({ items: [failing([wipOf(1), '', ''])], files: lost });
      expect(await causesOf(none)).toStrictEqual([CAUSE_NOT_READ]);
    }
  });

  it('[HCS-04] [regression] a note with its whole text on the issue reads no file of git (valid)', async () => {
    const whole = `${wipOf(1)}\nwip file not kept: trace.md (the mask failed)`;
    const files = { [pathOf(1)]: fileFor('from the branch') };
    const r = rig({ items: [failing([whole, whole, whole])], files });
    expect(await causesOf(r)).toStrictEqual(['']);
    const none = rig({ items: [failing(['', '', ''])], files });
    expect(await causesOf(none)).toStrictEqual(['']);
    expect(gitCalls(none)).toStrictEqual([]);
    expect(gitCalls(r)).not.toContain(pathOf(1));
  });

  it('[HCS-05] a trace.md with no cause line is read and gives none (valid)', async () => {
    const files = { [pathOf(1)]: 'TRACE worker=w\nsummary: the cause: none' };
    const r = rig({ items: [failing([wipOf(1), '', ''])], files });
    expect(await causesOf(r)).toStrictEqual(['']);
    expect(gitCalls(r)).toStrictEqual(['fetch', pathOf(1)]);
  });

  it('[HCS-06] a run that did not fail, a run of another stage, a hit that waits and a pass with no session read no note (invalid)', async () => {
    const files = { [pathOf(1)]: fileFor('not asked') };
    const handed = failing([1, 1, 1, 1, 1, 1].map(wipOf), { outcome: 'handed-off' });
    const passing = rig({ items: [handed], files });
    expect(await causesOf(passing)).toStrictEqual(['']);
    expect(gitCalls(passing)).toStrictEqual([]);
    expect(JSON.stringify(passing.stored.value)).not.toContain('wip');
    const other = trace({ outcome: 'failed', stage: 'red', hours: 0.5, note: wipOf(1) });
    const mixed = { number: 7, comments: [...(failing(['', '', '']).comments ?? []), other] };
    const stages = rig({ items: [mixed], files });
    expect(await causesOf(stages)).toStrictEqual(['']);
    const many = Array.from({ length: 11 }, (_, i) => failing([wipOf(i + 1), '', ''], {}, i + 1));
    const full = rig({ items: many });
    await full.pass();
    expect(gitCalls(full)).toStrictEqual([
      'fetch',
      ...many.slice(0, 10).map((_, i) => pathOf(i + 1)),
    ]);
    await full.pass();
    expect(gitCalls(full)).toHaveLength(11);
  });

  it('[HCS-07] when the fetch or one read fails, the pass goes on with what the clone has (exceptional)', async () => {
    const files = { [pathOf(1)]: fileFor('in the clone'), [pathOf(2)]: fileFor('the older one') };
    const offline = rig({ items: [failing(newestFirst(3))], files });
    offline.git.failNext('fetch', 'no network');
    expect(await causesOf(offline)).toStrictEqual(['in the clone']);
    const broken = rig({ items: [failing(newestFirst(3))], files });
    broken.git.failNext('showFile', 'bad object');
    expect(await causesOf(broken)).toStrictEqual([`${NEWER_NOT_READ}the older one`]);
  });

  it('[HCS-08] the file for the model has the cause on one line of 200 characters and no word of the wip line (invalid)', async () => {
    const files = { [pathOf(1)]: fileFor(`a\u0007b ${'x'.repeat(900)}`) };
    const r = rig({ items: [failing(newestFirst(3))], files });
    const { plan } = await r.pass();
    const [hit] = fileOf(plan).hits;
    expect(Array.from(hit?.cause ?? '')).toHaveLength(200);
    expect(Object.keys(hit?.runs[0] ?? {})).toStrictEqual([
      'at',
      'stage',
      'outcome',
      'class',
      'gate',
      'cost',
      'run',
    ]);
    expect(JSON.stringify(plan)).not.toContain('wip');
  });

  it('[HCS-09] a cause on the issue that is older than the 20 runs of the hit stays, when no newer note can be read (exceptional)', async () => {
    const notes = [...newestFirst(20), '\ncause: the old one'];
    expect(await causesOf(rig({ items: [failing(notes)] }))).toStrictEqual([
      `${NEWER_NOT_READ}the old one`,
    ]);
  });

  it('[HCS-10] a hit that comes again after a failed session has its cause again, from the facts of the store (exceptional)', async () => {
    const files = { [pathOf(1)]: fileFor('runner-fault') };
    const r = rig({ items: [failing(newestFirst(3))], files });
    expect(await causesOf(r)).toStrictEqual(['runner-fault']);
    await r.clock.advance(SESSION_GAP);
    expect(await causesOf(r)).toStrictEqual(['runner-fault']);
    expect(r.tracker.calls.filter(({ method }) => method === 'comments')).toHaveLength(1);
  });

  it('[HCS-11] a failed run that the store holds with no word about its note counts as not read, and no comment is read for it (exceptional)', async () => {
    const files = { [pathOf(1)]: fileFor('on the branch') };
    const rows: readonly (readonly [string, string])[] = [
      ['', CAUSE_NOT_READ],
      ['\ncause: older', `${NEWER_NOT_READ}older`],
    ];
    for (const [older, wanted] of rows) {
      const items = [failing([wipOf(1), older, ''])];
      const before = rig({ items, files });
      await before.pass();
      const text = JSON.stringify(before.stored.value);
      const stored: unknown = JSON.parse(text, (key, value: unknown) => {
        if (key === 'note') return undefined;
        return key === 'sessionAt' ? null : value;
      });
      const r = rig({ items, files, stored });
      expect(await causesOf(r)).toStrictEqual([wanted]);
      expect(gitCalls(r)).not.toContain(pathOf(1));
      expect(r.tracker.calls.filter(({ method }) => method === 'comments')).toStrictEqual([]);
    }
  });

  it('[HCS-12] the cause of a blocked run with a short note comes from its trace.md (valid)', async () => {
    const files = { [pathOf(1)]: fileFor('blocked on a gate') };
    const r = rig({ items: [failing(newestFirst(3), { outcome: 'blocked' })], files });
    expect(await causesOf(r)).toStrictEqual(['blocked on a gate']);
    expect(gitCalls(r)).toStrictEqual(['fetch', pathOf(1)]);
  });

  it('[HCS-13] a trace.md whose header names another run, stage or outcome is not read, and the older cause counts (invalid)', async () => {
    for (const mismatch of ['run=other', 'stage=red', 'outcome=completed']) {
      const files = { [pathOf(1)]: `TRACE worker=w ${mismatch}\ncause: unrelated` };
      const r = rig({ items: [failing([wipOf(1), '\ncause: previous', ''])], files });
      expect(await causesOf(r)).toStrictEqual([`${NEWER_NOT_READ}previous`]);
    }
  });

  it('[HCS-14] a run that is older than 72 hours gives no cause, also when its cause is in the store (valid)', async () => {
    const item = {
      ...failing([wipOf(1), '', ''], { hours: 70 }),
      labels: ['stage:green', 'stage:red'],
    };
    const r = rig({ items: [item], files: { [pathOf(1)]: fileFor('expired') } });
    expect(await causesOf(r)).toStrictEqual(['expired']);
    await r.clock.advance(SESSION_GAP);
    expect(await causesOf(r)).toStrictEqual(['']);
    expect(gitCalls(r)).toStrictEqual(['fetch', pathOf(1)]);
  });
});
