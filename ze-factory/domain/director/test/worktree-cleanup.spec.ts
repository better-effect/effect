import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { GitError, StateError } from '@better-effect/zf-model';
import type { WorktreeEntry } from '@better-effect/zf-ports';
import { fakeLog } from '@better-effect/zf-testkit';
import type { TidyOutcome } from '@better-effect/zf-worktrees';
import { CLEANUP_KEPT_RECHECK_MS, DAY_MS } from '../src/housekeeping.ts';
import { newCleanupMemory, worktreeCleanupOf } from '../src/worktree-cleanup.ts';
import type { CleanupPorts, TidyInput } from '../src/worktree-cleanup.ts';
import { done } from './support/quiet-steps.ts';

const ROOT = '/main/.worktrees';
const LIST_FILE = '/home/kept-worktrees.txt';

function entryOf(name: string): WorktreeEntry {
  return { path: `${ROOT}/${name}`, head: 'a'.repeat(40), branch: undefined };
}

function pathsOf(count: number): readonly string[] {
  return Array.from({ length: count }, (_, at) => `${ROOT}/red-${String(1000 + at)}`);
}

interface Rig {
  readonly ports: CleanupPorts;
  readonly log: ReturnType<typeof fakeLog>;
  readonly tidied: TidyInput[];
  readonly written: string[];
  readonly printed: string[];
  readonly prints: Map<string, string | undefined>;
}

function rigOf(
  paths: readonly string[],
  outcomes: Readonly<Record<string, TidyOutcome>> = {},
  patch: Partial<CleanupPorts> = {},
): Rig {
  const log = fakeLog();
  const tidied: TidyInput[] = [];
  const written: string[] = [];
  const printed: string[] = [];
  const prints = new Map<string, string | undefined>();
  const entries = [...paths.map((path) => ({ ...entryOf('x'), path })), entryOf('docs')];
  const ports: CleanupPorts = {
    log,
    entries: () => done<readonly WorktreeEntry[]>(entries),
    isCandidate: (entry) => entry.path.startsWith(`${ROOT}/red-`),
    tidy: (input) => {
      tidied.push(input);
      let removed = 0;
      for (const path of input.slice) {
        const outcome = outcomes[path];
        if (outcome === undefined) continue;
        if (outcome === 'removed') removed += 1;
        input.note({
          path,
          name: path.slice(path.lastIndexOf('/') + 1),
          outcome,
          why: `why ${outcome}`,
        });
      }
      return done({ worktrees: removed, scratch: 0 });
    },
    writeList: (text) => {
      written.push(text);
      return done(undefined);
    },
    listFile: LIST_FILE,
    admins: () => done(new Map(entries.map((entry) => [entry.path, `/admin${entry.path}`]))),
    foreign: () => done<string | undefined>(undefined),
    fingerprint: (entry) => {
      printed.push(entry.path);
      return done(prints.has(entry.path) ? prints.get(entry.path) : `print ${entry.path}`);
    },
    live: () => new Set<string>(),
    ...patch,
  };
  return { ports, log, tidied, written, printed, prints };
}

function failingGit(message: string): Op<never, GitError> {
  return op<{ errors: GitError }>('boom')(async (task) =>
    Promise.resolve(task.fail(new GitError({ message, args: ['worktree'], stderr: '' }))),
  );
}

function detailOf(rig: Rig, at = 0): Readonly<Record<string, unknown>> {
  return rig.log.events.filter((event) => event.event === 'worktree-cleanup')[at]?.detail ?? {};
}

describe('worktree cleanup: unit tests generated from this BDD description: Given the worktrees of the director in one clone and a bound for one pass, When the cleanup pass runs at the start and then on a period, Then it examines at most the bound and goes on after the cursor in the next pass, one event holds the counts by outcome (removed, kept-dirty, kept-unpushed, kept-not-owned, kept-in-use, kept-unread), the worktrees that only a person can decide on are listed in one file that changes only when the list changes, a line in the contribute log says how many there are and where the list is, once a day and only after one full round, and a git error while it lists the worktrees changes nothing (ADWC-01 to ADWC-08), and a worktree that only a person can decide on and whose fingerprint (the head, the times of its git files) is the same is not examined again for six hours, so a second pass over unchanged kept worktrees makes no per-worktree call, a changed fingerprint, a fingerprint that cannot be read, an outcome that is not a person outcome and a note older than six hours are examined in full, a worktree of a live slot is skipped before any call, the examined ones are the next ones that are not remembered so that worktrees beyond the first bound are reached, and a remembered worktree is always in the skip set so that no stale note can lead to a removal (ADWC-09 to ADWC-16), and a worktree whose mark names another runner is counted as not owned with no place in the slice, a git folder that is not known gets the full examination, the slice advances over the whole list, the worktrees that the bound left out are counted as waiting, and a young worktree and a scratch worktree with young changes have counts of their own (ADWC-17 to ADWC-21)', () => {
  it('[ADWC-01] a pass removes the owned, ended, clean and pushed worktree and the event counts it (valid)', async () => {
    const [first = '', second = ''] = pathsOf(2);
    const rig = rigOf([first, second], { [first]: 'removed', [second]: 'kept-in-use' });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    const report = await run(step({ now: 0, limit: 25 }));
    expect(report.kind === 'ok' ? report.value.removed : undefined).toBe(1);
    expect(detailOf(rig)).toMatchObject({
      candidates: 2,
      examined: 2,
      removed: 1,
      keptInUse: 1,
      keptDirty: 0,
      keptUnpushed: 0,
      keptNotOwned: 0,
      needPerson: 0,
    });
    expect(rig.log.events.filter((event) => event.event === 'worktree-cleanup')).toHaveLength(1);
  });

  it('[ADWC-02] dirty, unpushed, not owned and in-use worktrees are each counted with the right outcome, and a worktree with no note is not judged and never counted as in use (invalid)', async () => {
    const [a = '', b = '', c = '', d = '', e = ''] = pathsOf(5);
    const rig = rigOf([a, b, c, d, e], {
      [a]: 'kept-dirty',
      [b]: 'kept-unpushed',
      [c]: 'kept-not-owned',
      [d]: 'kept-unread',
    });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    expect(detailOf(rig)).toMatchObject({
      examined: 5,
      removed: 0,
      keptDirty: 1,
      keptUnpushed: 1,
      keptNotOwned: 1,
      keptUnread: 1,
      keptInUse: 0,
      notJudged: 1,
      needPerson: 3,
    });
  });

  it('[ADWC-03] the list file names the worktrees that only a person can decide on with the reason, leaves out the ones in use, and is written again only when it changes (valid)', async () => {
    const [a = '', b = '', c = ''] = pathsOf(3);
    const rig = rigOf([a, b, c], { [a]: 'kept-dirty', [b]: 'kept-not-owned', [c]: 'kept-in-use' });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    await run(step({ now: 1, limit: 25 }));
    expect(rig.written).toHaveLength(1);
    expect(rig.written[0]).toContain('worktrees that only a person can decide on: 2');
    expect(rig.written[0]).toContain(`kept-dirty\t${a}\twhy kept-dirty`);
    expect(rig.written[0]).toContain(`kept-not-owned\t${b}\twhy kept-not-owned`);
    expect(rig.written[0]).not.toContain(c);
  });

  it('[ADWC-04] the pass bound holds: a pass looks at no more than the limit and the next pass goes on after it, so a round covers every worktree once (valid)', async () => {
    const paths = pathsOf(60);
    const rig = rigOf(paths);
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    for (let pass = 0; pass < 3; pass += 1) await run(step({ now: pass, limit: 25 }));
    const slices = rig.tidied.map((input) => input.slice.length);
    expect(slices).toStrictEqual([25, 25, 25]);
    expect(rig.tidied[0]?.skip.size).toBe(35);
    expect(rig.tidied[0]?.slice[0]).toBe(paths[0]);
    expect(rig.tidied[1]?.slice[0]).toBe(paths[25]);
    expect(rig.tidied[2]?.slice[0]).toBe(paths[50]);
    expect(rig.tidied[2]?.slice).toContain(paths[0]);
    const seen = new Set(rig.tidied.flatMap((input) => [...input.slice]));
    expect(seen.size).toBe(60);
  });

  it('[ADWC-05] the log line comes once a day, only after a full round, names the count and the list file (valid)', async () => {
    const [a = '', b = ''] = pathsOf(2);
    const rig = rigOf([a, b], { [a]: 'kept-dirty', [b]: 'kept-unpushed' });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    await run(step({ now: 10 * 60_000, limit: 25 }));
    expect(rig.log.said).toHaveLength(1);
    expect(rig.log.said[0]).toContain(
      '2 worktrees hold work or an owner that only a person can decide on',
    );
    expect(rig.log.said[0]).toContain('1 with changes, 1 with commits on no remote branch');
    expect(rig.log.said[0]).toContain(LIST_FILE);
    await run(step({ now: DAY_MS + 1, limit: 25 }));
    expect(rig.log.said).toHaveLength(2);
  });

  it('[ADWC-06] no line is said before the round covered the whole list, and none when nothing needs a person (invalid)', async () => {
    const many = pathsOf(60);
    const [first = ''] = many;
    const partial = rigOf(many, { [first]: 'kept-dirty' });
    const step = worktreeCleanupOf(partial.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    expect(partial.log.said).toStrictEqual([]);
    const quiet = rigOf(pathsOf(2), {});
    await run(worktreeCleanupOf(quiet.ports, newCleanupMemory())({ now: 0, limit: 25 }));
    expect(quiet.log.said).toStrictEqual([]);
  });

  it('[ADWC-07] a git error while it lists the worktrees changes nothing and fails the pass, and the next pass works (exceptional)', async () => {
    const [a = ''] = pathsOf(1);
    let fail = true;
    const rig = rigOf(
      [a],
      { [a]: 'kept-dirty' },
      {
        entries: () => (fail ? failingGit('fatal: no list') : done([{ ...entryOf('x'), path: a }])),
      },
    );
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    const broken = await run(step({ now: 0, limit: 25 }));
    expect(broken.kind).toBe('failure');
    expect(rig.tidied).toStrictEqual([]);
    expect(rig.written).toStrictEqual([]);
    expect(rig.log.events).toStrictEqual([]);
    fail = false;
    const again = await run(step({ now: 1, limit: 25 }));
    expect(again.kind).toBe('ok');
    expect(rig.written).toHaveLength(1);
  });

  it('[ADWC-08] a list file that cannot be written is logged and the event and the next pass still happen, and a worktree that is gone leaves the list (exceptional)', async () => {
    const [a = '', b = ''] = pathsOf(2);
    let present = [a, b];
    const rig = rigOf(
      [a, b],
      { [a]: 'kept-dirty', [b]: 'kept-dirty' },
      {
        entries: () => done(present.map((path) => ({ ...entryOf('x'), path }))),
        writeList: () =>
          op<{ errors: StateError }>('write-fails')(async (task) =>
            Promise.resolve(
              task.fail(new StateError({ message: 'disk full', file: LIST_FILE, problems: [] })),
            ),
          ),
      },
    );
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    const first = await run(step({ now: 0, limit: 25 }));
    expect(first.kind).toBe('ok');
    expect(rig.log.events.map((event) => event.event)).toStrictEqual([
      'worktree-list-failed',
      'worktree-cleanup',
    ]);
    present = [a];
    await run(step({ now: 1, limit: 25 }));
    expect(detailOf(rig, 1)).toMatchObject({ candidates: 1, needPerson: 1 });
  });

  it('[ADWC-09] a second pass over unchanged kept worktrees makes no per-worktree call and counts them as remembered (valid)', async () => {
    const [a = '', b = '', c = ''] = pathsOf(3);
    const rig = rigOf([a, b, c], {
      [a]: 'kept-dirty',
      [b]: 'kept-unpushed',
      [c]: 'kept-not-owned',
    });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    await run(step({ now: 10 * 60_000, limit: 25 }));
    expect(rig.tidied).toHaveLength(1);
    expect(detailOf(rig, 1)).toMatchObject({
      candidates: 3,
      examined: 0,
      removed: 0,
      remembered: 3,
      needPerson: 3,
    });
  });

  it('[ADWC-10] a worktree whose fingerprint changed is examined again and the unchanged ones are not (valid)', async () => {
    const [a = '', b = ''] = pathsOf(2);
    const rig = rigOf([a, b], { [a]: 'kept-dirty', [b]: 'kept-unpushed' });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    rig.prints.set(b, 'moved');
    await run(step({ now: 60_000, limit: 25 }));
    expect(rig.tidied).toHaveLength(2);
    expect(rig.tidied[1]?.slice).toStrictEqual([b]);
    expect(rig.tidied[1]?.skip).toStrictEqual(new Set([a]));
    expect(detailOf(rig, 1)).toMatchObject({ examined: 1, remembered: 1 });
  });

  it('[ADWC-11] with 36 candidates and a bound of 25 the second pass reaches candidate 26 and later, and the third pass has nothing left to examine (valid)', async () => {
    const paths = pathsOf(36);
    const outcomes = Object.fromEntries(paths.map((path) => [path, 'kept-unpushed' as const]));
    const rig = rigOf(paths, outcomes);
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    for (let pass = 0; pass < 3; pass += 1) await run(step({ now: pass * 60_000, limit: 25 }));
    expect(rig.tidied).toHaveLength(2);
    expect(rig.tidied[0]?.slice).toHaveLength(25);
    expect(rig.tidied[1]?.slice).toStrictEqual(paths.slice(25));
    expect(detailOf(rig, 2)).toMatchObject({ candidates: 36, examined: 0, remembered: 36 });
    expect(detailOf(rig, 2)).toMatchObject({ needPerson: 36 });
  });

  it('[ADWC-12] a worktree of a live slot is skipped before any fingerprint or tidy call and stays in the skip set (valid)', async () => {
    const [a = '', b = ''] = pathsOf(2);
    const rig = rigOf([a, b], {}, { live: () => new Set([a]) });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    expect(rig.tidied[0]?.slice).toStrictEqual([b]);
    expect(rig.tidied[0]?.skip).toStrictEqual(new Set([a]));
    expect(rig.printed).not.toContain(a);
    expect(detailOf(rig)).toMatchObject({ candidates: 2, examined: 1, live: 1 });
  });

  it('[ADWC-13] a kept note older than six hours, and a clock that went back, never skip the examination (invalid)', async () => {
    const [a = ''] = pathsOf(1);
    const rig = rigOf([a], { [a]: 'kept-unpushed' });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    const start = 1_000_000;
    await run(step({ now: start, limit: 25 }));
    await run(step({ now: start + CLEANUP_KEPT_RECHECK_MS - 1, limit: 25 }));
    expect(rig.tidied).toHaveLength(1);
    await run(step({ now: start + CLEANUP_KEPT_RECHECK_MS, limit: 25 }));
    expect(rig.tidied).toHaveLength(2);
    await run(step({ now: start - 1, limit: 25 }));
    expect(rig.tidied).toHaveLength(3);
  });

  it('[ADWC-14] an outcome that is not for a person (in use, unread, removed) is never remembered, and a remembered worktree is never in the slice of a pass that removes (invalid)', async () => {
    const [a = '', b = '', c = '', d = ''] = pathsOf(4);
    const rig = rigOf([a, b, c, d], {
      [a]: 'kept-in-use',
      [b]: 'kept-unread',
      [c]: 'removed',
      [d]: 'kept-dirty',
    });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    await run(step({ now: 60_000, limit: 25 }));
    expect(rig.tidied[1]?.slice).toStrictEqual([a, b, c]);
    expect(rig.tidied[1]?.skip).toStrictEqual(new Set([d]));
  });

  it('[ADWC-15] a fingerprint that cannot be read or fails gives a full examination in every pass (exceptional)', async () => {
    const [a = '', b = ''] = pathsOf(2);
    const rig = rigOf([a, b], { [a]: 'kept-dirty', [b]: 'kept-dirty' });
    rig.prints.set(a, undefined);
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    await run(step({ now: 60_000, limit: 25 }));
    expect(rig.tidied[1]?.slice).toStrictEqual([a]);
    const broken = rigOf(
      [a],
      { [a]: 'kept-dirty' },
      { fingerprint: () => op('stat-fails')(async () => Promise.reject(new Error('stat failed'))) },
    );
    const again = worktreeCleanupOf(broken.ports, newCleanupMemory());
    await run(again({ now: 0, limit: 25 }));
    const second = await run(again({ now: 60_000, limit: 25 }));
    expect(second.kind).toBe('ok');
    expect(broken.tidied).toHaveLength(2);
  });

  it('[ADWC-16] a pass whose tidy fails remembers nothing, and the next pass examines the same worktrees (exceptional)', async () => {
    const [a = ''] = pathsOf(1);
    let fail = true;
    const rig = rigOf([a], { [a]: 'kept-dirty' }, {});
    const inner = rig.ports.tidy;
    const ports: CleanupPorts = {
      ...rig.ports,
      tidy: (input) => (fail ? failingGit('worktree list broke') : inner(input)),
    };
    const step = worktreeCleanupOf(ports, newCleanupMemory());
    const broken = await run(step({ now: 0, limit: 25 }));
    expect(broken.kind).toBe('failure');
    fail = false;
    await run(step({ now: 60_000, limit: 25 }));
    expect(rig.tidied).toHaveLength(1);
    expect(rig.tidied[0]?.slice).toStrictEqual([a]);
  });

  it('[ADWC-17] a worktree of another runner is counted and listed as not owned in every pass and never takes a place in the slice (valid)', async () => {
    const paths = pathsOf(4);
    const [mine = '', ...others] = paths;
    const rig = rigOf(
      paths,
      { [mine]: 'kept-in-use' },
      {
        foreign: (admin) =>
          done(admin === `/admin${mine}` ? undefined : 'its mark names another login'),
      },
    );
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 1 }));
    await run(step({ now: 60_000, limit: 1 }));
    expect(rig.tidied.map((input) => input.slice)).toStrictEqual([[mine], [mine]]);
    for (const at of [0, 1]) {
      expect(detailOf(rig, at)).toMatchObject({
        candidates: 4,
        examined: 1,
        keptNotOwned: 3,
        keptInUse: 1,
        waiting: 0,
        needPerson: 3,
      });
    }
    for (const path of others) expect(rig.written[0]).toContain(`kept-not-owned\t${path}`);
    expect(rig.printed).toStrictEqual([mine, mine]);
  });

  it('[ADWC-18] the slice advances over the whole list when no verdict is remembered, and the event counts the ones that wait (valid)', async () => {
    const paths = pathsOf(7);
    const rig = rigOf(paths, Object.fromEntries(paths.map((path) => [path, 'kept-in-use'])));
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    for (let pass = 0; pass < 3; pass += 1) await run(step({ now: pass, limit: 3 }));
    expect(rig.tidied.map((input) => input.slice)).toStrictEqual([
      paths.slice(0, 3),
      paths.slice(3, 6),
      [...paths.slice(6), ...paths.slice(0, 2)],
    ]);
    expect(rig.tidied[1]?.entries.map((entry) => entry.path)).toStrictEqual(paths.slice(3, 6));
    expect(detailOf(rig)).toMatchObject({ examined: 3, waiting: 4, notJudged: 0 });
  });

  it('[ADWC-19] a young worktree is looked at again in the next pass, and a scratch worktree with young changes is remembered and is not for a person (valid)', async () => {
    const [young = '', changed = ''] = pathsOf(2);
    const rig = rigOf([young, changed], { [young]: 'kept-recent', [changed]: 'kept-changes' });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    await run(step({ now: 60_000, limit: 25 }));
    expect(detailOf(rig)).toMatchObject({
      keptRecent: 1,
      keptChanges: 1,
      keptInUse: 0,
      needPerson: 0,
    });
    expect(rig.tidied[1]?.slice).toStrictEqual([young]);
    expect(detailOf(rig, 1)).toMatchObject({ remembered: 1 });
  });

  it('[ADWC-20] a mark that cannot be read gives the full examination and no verdict of its own (exceptional)', async () => {
    const [a = ''] = pathsOf(1);
    const rig = rigOf(
      [a],
      { [a]: 'removed' },
      {
        foreign: () =>
          op<{ errors: StateError }>('mark-fails')(async (task) =>
            Promise.resolve(
              task.fail(new StateError({ message: 'no read', file: a, problems: [] })),
            ),
          ),
      },
    );
    await run(worktreeCleanupOf(rig.ports, newCleanupMemory())({ now: 0, limit: 25 }));
    expect(detailOf(rig)).toMatchObject({ examined: 1, removed: 1, keptNotOwned: 0 });
  });

  it('[ADWC-21] git folders that cannot be listed give every worktree the full examination and remember nothing (exceptional)', async () => {
    const [a = ''] = pathsOf(1);
    const rig = rigOf([a], { [a]: 'kept-dirty' }, { admins: () => failingGit('no folder') });
    const step = worktreeCleanupOf(rig.ports, newCleanupMemory());
    await run(step({ now: 0, limit: 25 }));
    await run(step({ now: 60_000, limit: 25 }));
    expect(rig.printed).toStrictEqual([]);
    expect(rig.tidied.map((input) => input.slice)).toStrictEqual([[a], [a]]);
  });

  function boundRig(outcome: TidyOutcome, count: number, stepMs: number, young: string[] = []) {
    const clock = { at: 0 };
    const paths = pathsOf(count);
    const judged: string[][] = [];
    const rig = rigOf(
      paths,
      {},
      {
        bound: {
          passMs: 100,
          now: () => clock.at,
          recent: (open) => done(new Set(open.filter((path) => young.includes(path)))),
        },
        tidy: ({ slice, note, bound }) => {
          const seen: string[] = [];
          for (const path of slice) {
            if (bound?.skips(path) === true) continue;
            clock.at += stepMs;
            seen.push(path);
            note({ path, name: 'x', outcome, why: 'why' });
          }
          judged.push(seen);
          return done({ worktrees: 0, scratch: 0 });
        },
      },
    );
    return { rig, paths, judged, step: worktreeCleanupOf(rig.ports, newCleanupMemory()) };
  }

  it('[ADWC-22] with a time bound a pass stops at its end, and the next pass goes on with the worktrees that got no look (valid)', async () => {
    const { rig, paths, judged, step } = boundRig('kept-in-use', 6, 50);
    for (const now of [0, 1, 2]) await run(step({ now, limit: 50 }));
    expect(judged).toStrictEqual([paths.slice(0, 2), paths.slice(2, 4), paths.slice(4, 6)]);
    expect(detailOf(rig)).toMatchObject({ examined: 2, notJudged: 0, waiting: 4 });
  });

  it('[ADWC-23] one look that is longer than the bound still judges one worktree in each pass (exceptional)', async () => {
    const { paths, judged, step } = boundRig('kept-in-use', 2, 1000);
    await run(step({ now: 0, limit: 50 }));
    await run(step({ now: 1, limit: 50 }));
    expect(judged).toStrictEqual([[paths[0]], [paths[1]]]);
  });

  it('[ADWC-24] a low disk gives the pass more time in step with its larger slice (valid)', async () => {
    const { judged, step } = boundRig('kept-in-use', 20, 50);
    await run(step({ now: 0, limit: 200 }));
    expect(judged[0]).toHaveLength(8);
  });

  it('[ADWC-25] with a time bound a young worktree takes no place in the slice and is counted as recent (valid, invalid)', async () => {
    const young = pathsOf(3).slice(0, 2);
    const { rig, paths, judged, step } = boundRig('kept-dirty', 3, 1, [...young]);
    await run(step({ now: 0, limit: 1 }));
    expect(judged).toStrictEqual([[paths[2]]]);
    expect(detailOf(rig)).toMatchObject({ examined: 1, keptRecent: 2, waiting: 0 });
  });
});
