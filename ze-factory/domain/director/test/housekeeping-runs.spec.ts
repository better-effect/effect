import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { StateError } from '@better-effect/zf-model';
import { fakeFiles, fakeLog, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { RunFolderPort } from '@better-effect/zf-ports';
import {
  runFoldersPastRetention,
  liveRunDirs,
  removeOldRunFolders,
} from '../src/housekeeping-runs.ts';

const DAY = 86_400_000;
const NOW = 100 * DAY;
const ROOT = '/clone/.git/ai-sdlc-scratchpad';
const HOME = '/home/octo/ad';
const dirOf = (name: string): string => `${ROOT}/octo/mbp/${name}`;

async function folders(
  names: readonly string[],
  over: {
    readonly ages: Readonly<Record<string, number>>;
    readonly failed?: readonly string[];
    readonly live?: readonly string[];
    readonly extra?: Readonly<Record<string, string>>;
    readonly wrap?: (runs: RunFolderPort) => RunFolderPort;
  },
): Promise<{
  readonly removed: number | undefined;
  readonly left: readonly string[];
  readonly jobs: readonly string[];
  readonly privates: readonly string[];
  readonly log: ReturnType<typeof fakeLog>;
}> {
  const files = fakeFiles({
    changedAt: Object.fromEntries(
      names.map((name) => [dirOf(name), NOW - (over.ages[name] ?? 0) * DAY]),
    ),
    failedRuns: (over.failed ?? []).map(dirOf),
  });
  for (const name of names) await run(files.runs.write(dirOf(name), 'run-id', name));
  for (const [file, text] of Object.entries(over.extra ?? {})) {
    await run(
      files.runs.write(
        file.slice(0, file.lastIndexOf('/')),
        file.slice(file.lastIndexOf('/') + 1),
        text,
      ),
    );
  }
  const log = fakeLog();
  const result = await run(
    removeOldRunFolders({
      runs: over.wrap === undefined ? files.runs : over.wrap(files.runs),
      root: ROOT,
      home: HOME,
      live: new Set((over.live ?? []).map(dirOf)),
      now: NOW,
      days: 14,
      failedDays: 30,
      log,
    }),
  );
  return {
    removed: result.kind === 'ok' ? result.value : undefined,
    privates: Object.keys(files.runFiles()).filter((key) => key.startsWith(HOME)),
    left: Object.keys(files.runFiles())
      .filter((key) => key.endsWith('/run-id'))
      .map((key) => key.slice(`${ROOT}/octo/mbp/`.length, -'/run-id'.length)),
    jobs: Object.keys(files.runFiles()).filter((key) => key.startsWith(`${HOME}/`)),
    log,
  };
}

describe('run folder retention: unit tests generated from this BDD description: Given run folders under the scratch root with an age, a failed mark and a live run in the state, When the housekeeping removes the folders past their retention, Then a folder older than the run days goes (ADHK-10), a folder of a live run stays whatever its age (ADHK-11), a legacy scratch folder with a git file stays and one without goes (ADHK-12, ADHK-15), a failed run keeps the longer days (ADHK-13), a removal that fails leaves the folder and the others still go (ADHK-14), and the private job folder of a run goes with its run folder (ADHK-50 to ADHK-52); the private folder of a run goes with its run folder and stays with it (RSM-57)', () => {
  it('[ADHK-10] a folder older than the run days is removed with one event and a newer folder stays (valid)', async () => {
    const found = await folders(['a@1', 'b@2'], { ages: { 'a@1': 15, 'b@2': 13 } });
    expect(found.removed).toBe(1);
    expect(found.left).toStrictEqual(['b@2']);
    expect(found.log.events).toStrictEqual([
      { event: 'run-folder-removed', detail: { dir: dirOf('a@1'), failed: false, ageDays: 15 } },
    ]);
  });

  it('[ADHK-11] the folder of a live run stays although it is older than any limit (invalid)', async () => {
    const found = await folders(['a@1', 'b@2'], { ages: { 'a@1': 90, 'b@2': 90 }, live: ['a@1'] });
    expect(found.left).toStrictEqual(['a@1']);
    expect(found.removed).toBe(1);
  });

  it('[ADHK-12] a legacy scratch folder that holds a git file keeps the run folder (invalid)', async () => {
    const found = await folders(['a@1', 'b@2'], {
      ages: { 'a@1': 60, 'b@2': 60 },
      extra: { [`${dirOf('a@1')}/scratch-worktrees/mbp-scratch-1/.git`]: 'gitdir: /x' },
    });
    expect(found.left).toStrictEqual(['a@1']);
    expect(found.removed).toBe(1);
  });

  it('[ADHK-13] a failed run keeps thirty days, an ok run fourteen (valid)', async () => {
    const found = await folders(['a@1', 'b@2', 'c@3'], {
      ages: { 'a@1': 20, 'b@2': 20, 'c@3': 40 },
      failed: ['a@1', 'c@3'],
    });
    expect(found.left).toStrictEqual(['a@1']);
    expect(found.removed).toBe(2);
  });

  it('[ADHK-14] a removal that fails leaves its folder and the others still go (exceptional)', async () => {
    const found = await folders(['a@1', 'b@2'], {
      ages: { 'a@1': 60, 'b@2': 60 },
      wrap: (runs) => ({
        ...runs,
        remove: (dir) =>
          dir === dirOf('a@1')
            ? async () =>
                Promise.resolve({
                  kind: 'failure' as const,
                  error: new StateError({ message: 'busy', file: dir, problems: ['busy'] }),
                })
            : runs.remove(dir),
      }),
    });
    expect(found.left).toStrictEqual(['a@1']);
    expect(found.removed).toBe(1);
  });

  it('[RSM-57] the private folder of a run goes with the run folder, and stays when the run folder stays (valid, exceptional)', async () => {
    const mark = (name: string): string =>
      `${HOME}/runs-private/octo/mbp/${name}/requests-done.json`;
    const input = {
      ages: { 'a@1': 60, 'b@2': 1, 'c@3': 90 },
      live: ['c@3'],
      extra: { [mark('a@1')]: '{}', [mark('b@2')]: '{}', [mark('c@3')]: '{}' },
    };
    const found = await folders(['a@1', 'b@2', 'c@3'], input);
    expect(found.left).toStrictEqual(['b@2', 'c@3']);
    expect(found.privates).toStrictEqual([mark('b@2'), mark('c@3')]);
    const stuck = await folders(['a@1'], {
      ...input,
      wrap: (runs) => ({
        ...runs,
        remove: (dir) =>
          dir.startsWith(HOME)
            ? async () =>
                Promise.resolve({
                  kind: 'failure' as const,
                  error: new StateError({ message: 'busy', file: dir, problems: ['busy'] }),
                })
            : runs.remove(dir),
      }),
    });
    expect(stuck.left).toStrictEqual(['a@1']);
  });

  it('[ADHK-15] a legacy scratch folder without a git file does not keep the run folder (valid)', async () => {
    const found = await folders(['a@1'], {
      ages: { 'a@1': 60 },
      extra: { [`${dirOf('a@1')}/scratch-worktrees/mbp-scratch-1/note.txt`]: 'x' },
    });
    expect(found.left).toStrictEqual([]);
  });

  it('[ADHK-18] the live set holds the run folder of each slot run and the rule keeps a row exactly at its limit out of the keep list (valid)', () => {
    const state = sampleState({
      slots: [sampleSlot({ run: sampleRun({ runDir: '/x/run-1' }) }), sampleSlot({ run: null })],
    });
    expect([...liveRunDirs(state)]).toStrictEqual(['/x/run-1']);
    const rows = [
      { dir: '/x/a', changedAt: NOW - 14 * DAY, failed: false },
      { dir: '/x/b', changedAt: NOW - 14 * DAY + 1, failed: false },
    ];
    expect(
      runFoldersPastRetention(rows, { live: new Set(), now: NOW, days: 14, failedDays: 30 }).map(
        (row) => row.dir,
      ),
    ).toStrictEqual(['/x/a']);
  });

  it('[ADHK-50] the private job folder of a run goes with its run folder, and the one of a run that stays is kept (valid)', async () => {
    const jobOf = (name: string): string => `${HOME}/jobs/octo/mbp/${name}/gate-1.log`;
    const found = await folders(['a@1', 'b@2', 'c@3'], {
      ages: { 'a@1': 60, 'b@2': 1, 'c@3': 60 },
      live: ['c@3'],
      extra: { [jobOf('a@1')]: 'x', [jobOf('b@2')]: 'x', [jobOf('c@3')]: 'x' },
    });
    expect(found.left).toStrictEqual(['b@2', 'c@3']);
    expect(found.jobs).toStrictEqual([jobOf('b@2'), jobOf('c@3')]);
  });

  it('[ADHK-51] a private job folder that cannot be removed keeps its run folder for the next pass (exceptional)', async () => {
    const found = await folders(['a@1', 'b@2'], {
      ages: { 'a@1': 60, 'b@2': 60 },
      wrap: (runs) => ({
        ...runs,
        remove: (dir) =>
          dir === `${HOME}/jobs/octo/mbp/a@1`
            ? async () =>
                Promise.resolve({
                  kind: 'failure' as const,
                  error: new StateError({ message: 'busy', file: dir, problems: ['busy'] }),
                })
            : runs.remove(dir),
      }),
    });
    expect(found.left).toStrictEqual(['a@1']);
    expect(found.removed).toBe(1);
  });

  it('[ADHK-52] a run-id file in the root itself never removes the whole job root (invalid)', async () => {
    const files = fakeFiles({ changedAt: { [ROOT]: 0 } });
    await run(files.runs.write(ROOT, 'run-id', 'x'));
    await run(files.runs.write(`${HOME}/jobs/octo/mbp/a@1`, 'gate-1.log', 'x'));
    await run(
      removeOldRunFolders({
        runs: files.runs,
        root: ROOT,
        home: HOME,
        live: new Set(),
        now: NOW,
        days: 14,
        failedDays: 30,
        log: fakeLog(),
      }),
    );
    expect(Object.keys(files.runFiles())).toContain(`${HOME}/jobs/octo/mbp/a@1/gate-1.log`);
  });

  it('[ADHK-19] a missing root lists nothing and removes nothing (exceptional)', async () => {
    const files = fakeFiles();
    const result = await run(
      removeOldRunFolders({
        runs: files.runs,
        root: '/nowhere',
        home: HOME,
        live: new Set(),
        now: NOW,
        days: 14,
        failedDays: 30,
        log: fakeLog(),
      }),
    );
    expect(result.kind === 'ok' ? result.value : undefined).toBe(0);
  });
});
