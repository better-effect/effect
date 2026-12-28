import { op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { GitError, HOME_FILES, homeOf, serialLock } from '@better-effect/zf-model';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { worktreesRootOf } from '@better-effect/zf-worktrees';
import { fakeLog, sampleKnowledge } from '@better-effect/zf-testkit';
import { keepingPlace, parsePlace, placeText } from '../src/cleanup-place.ts';
import type { PlacePorts } from '../src/cleanup-place.ts';
import { newMemory } from '../src/loop-context.ts';
import { housekeepingPortsOf } from '../src/wiring-housekeeping.ts';
import { newCleanupMemory, worktreeCleanupOf } from '../src/worktree-cleanup.ts';
import type { CleanupMemory, CleanupPorts, TidyInput } from '../src/worktree-cleanup.ts';
import { testDeps, testHeavy } from './support/context.ts';
import { done } from './support/quiet-steps.ts';

const HOME = '/home/octo';
const FILE = 'cleanup-place.json';
const PATHS: readonly string[] = ['/w/red-1', '/w/red-2', '/w/red-3', '/w/red-4', '/w/red-5'];

type Folder = ReturnType<typeof memoryFolder>;

function rigOf(
  files: Folder,
  bound?: CleanupPorts['bound'],
  paths = PATHS,
  extra: Partial<CleanupPorts> = {},
) {
  const log = fakeLog();
  const taken: (readonly string[])[] = [];
  const seen: TidyInput[] = [];
  const ports: CleanupPorts = {
    log,
    entries: () => done(paths.map((each) => ({ path: each, head: 'a', branch: undefined }))),
    isCandidate: () => true,
    tidy: (input: TidyInput) => {
      seen.push(input);
      taken.push(input.slice.filter((each) => input.bound?.skips(each) !== true));
      for (const each of input.slice) {
        input.note({ path: each, name: each, outcome: 'kept-unpushed', why: 'one commit' });
      }
      return done({ worktrees: 0, scratch: 0 });
    },
    writeList: () => done(undefined),
    listFile: '/home/kept.txt',
    admins: () => done(new Map(paths.map((each) => [each, each] as const))),
    foreign: () => done<string | undefined>(undefined),
    fingerprint: () => done<string | undefined>('same'),
    live: () => new Set<string>(),
    ...(bound === undefined ? {} : { bound }),
    ...extra,
  };
  const place: PlacePorts = {
    log,
    read: () => files.readText(`${HOME}/${FILE}`),
    write: (text) => files.writeText(`${HOME}/${FILE}`, text),
  };
  const start = (memory: CleanupMemory = newCleanupMemory()) =>
    keepingPlace(place, memory, worktreeCleanupOf(ports, memory));
  const eventsOf = (): readonly string[] =>
    log.events.map((each) => each.event).filter((name) => name.startsWith('cleanup-place'));
  return { start, taken, seen, eventsOf, events: log.events, said: log.said };
}

describe('cleanup place: unit tests generated from this BDD description: Given a cleanup that looks at a part of the list in each pass, When the runner starts again, Then the next pass goes on after the last look, and a missing, broken or unreadable file only begins the list at its start', () => {
  it('[CUP-01] the first pass after a restart goes on where the last pass ended, and then wraps (valid)', async () => {
    const rig = rigOf(memoryFolder({}));
    await run(rig.start()({ now: 0, limit: 2 }));
    await run(rig.start()({ now: 1, limit: 2 }));
    await run(rig.start()({ now: 2, limit: 2 }));
    expect(rig.taken).toStrictEqual([
      ['/w/red-1', '/w/red-2'],
      ['/w/red-3', '/w/red-4'],
      ['/w/red-5', '/w/red-1'],
    ]);
    expect(rig.eventsOf()).toStrictEqual([]);
  });

  it('[CUP-02] the paths that the time bound left out come first after a restart (valid)', async () => {
    const bound = { passMs: 0, now: () => 1, recent: () => done<ReadonlySet<string>>(new Set()) };
    const rig = rigOf(memoryFolder({}), bound);
    await run(rig.start()({ now: 0, limit: 3 }));
    await run(rig.start()({ now: 1, limit: 3 }));
    expect(rig.taken).toStrictEqual([['/w/red-1'], ['/w/red-2']]);
  });

  it('[CUP-03] a file that is no place begins at the first name and says so once, and the pass writes a good one (invalid)', async () => {
    for (const text of ['', 'x', '[]', '{}', '{"cursor":7}', '{"rest":["/w/red-4"]}']) {
      const files = memoryFolder({ [`${HOME}/${FILE}`]: text });
      const rig = rigOf(files);
      await run(rig.start()({ now: 0, limit: 1 }));
      expect(rig.taken).toStrictEqual([['/w/red-1']]);
      expect(rig.eventsOf()).toStrictEqual(['cleanup-place-unread']);
      expect(parsePlace(files.texts.get(`${HOME}/${FILE}`) ?? '')?.cursor).toBe('/w/red-1');
    }
  });

  it('[CUP-04] a broken rest is left out and the cursor holds, and paths that are gone have no effect (near miss)', async () => {
    const broken = [[7], ['/w/red-5', 7], [], { paths: ['/w/red-5'] }, 'x'];
    for (const rest of broken) {
      expect(parsePlace(JSON.stringify({ cursor: '/w/red-2', rest }))).toStrictEqual({
        cursor: '/w/red-2',
        rest: undefined,
      });
    }
    const twice = '{"cursor":"/w/red-2","rest":["/w/red-5","/w/red-5"]}';
    expect(parsePlace(twice)?.rest).toStrictEqual(['/w/red-5']);
    const gone = { cursor: '/w/red-2', rest: ['/etc', '../x'] };
    const rig = rigOf(memoryFolder({ [`${HOME}/${FILE}`]: placeText(gone) }));
    await run(rig.start()({ now: 0, limit: 1 }));
    expect(rig.taken).toStrictEqual([['/w/red-3']]);
    const [live, foreign, young, other] = ['/w/red-1', '/w/red-2', '/w/red-3', '/w/docs'];
    const free = ['/w/red-4', '/w/red-5', '/w/red-6'];
    const all = [live, foreign, young, other, ...free];
    const recent = () => done<ReadonlySet<string>>(new Set([young]));
    for (const cursor of [young, live]) {
      const text = placeText({ cursor, rest: all });
      const files = memoryFolder({ [`${HOME}/${FILE}`]: text });
      const kept = rigOf(files, { passMs: 1e9, now: () => 1, recent }, all, {
        isCandidate: (entry) => entry.path !== other,
        foreign: (admin) => done(admin === foreign ? 'another runner' : undefined),
        live: () => new Set([live]),
      });
      await run(kept.start()({ now: 0, limit: 2 }));
      expect(kept.seen.map((each) => each.slice)).toStrictEqual([['/w/red-4', '/w/red-5']]);
      expect(kept.seen.flatMap((each) => each.entries.map((entry) => entry.path))).toStrictEqual([
        '/w/red-4',
        '/w/red-5',
      ]);
      expect(kept.seen.flatMap((each) => [...each.skip].toSorted())).toStrictEqual([
        live,
        foreign,
        young,
        '/w/red-6',
      ]);
    }
  });

  it('[CUP-05] a read and a write that fail are each told, and the pass goes on (exceptional)', async () => {
    const files = memoryFolder({});
    const rig = rigOf(files);
    files.failNext('readText');
    files.failNext('writeText');
    const report = await run(rig.start()({ now: 0, limit: 1 }));
    expect(report.kind).toBe('ok');
    expect(rig.eventsOf()).toStrictEqual(['cleanup-place-unread', 'cleanup-place-not-saved']);
    const filled: unknown = expect.stringMatching(/./);
    const problem = { problem: filled };
    expect(
      rig.events
        .filter((each) => each.event.startsWith('cleanup-place'))
        .map((each) => each.detail),
    ).toStrictEqual([problem, problem]);
  });

  it('[CUP-06] a pass that fails keeps the old place, a pass that moves nothing writes nothing, and a memory with a place never reads the file (exceptional)', async () => {
    const files = memoryFolder({ [`${HOME}/${FILE}`]: placeText({ cursor: '/w/red-2' }) });
    const memory = newCleanupMemory();
    const place: PlacePorts = {
      log: fakeLog(),
      read: () => files.readText(`${HOME}/${FILE}`),
      write: (text) => files.writeText(`${HOME}/${FILE}`, text),
    };
    const failing = keepingPlace(place, memory, () =>
      op<{ errors: GitError }>('no-list')(async (task) =>
        Promise.resolve(task.fail(new GitError({ message: 'no', args: [], stderr: '' }))),
      ),
    );
    expect((await run(failing({ now: 0, limit: 1 }))).kind).toBe('failure');
    await run(failing({ now: 1, limit: 1 }));
    expect(memory.cursor).toBe('/w/red-2');
    await run(rigOf(files, undefined, []).start(memory)({ now: 2, limit: 1 }));
    expect(memory.cursor).toBe('/w/red-2');
    expect(files.calls.map((call) => call.split(' ')[0])).toStrictEqual(['readText']);
  });

  it('[CUP-08] after a restart in the middle of the list, the line for a person waits until each worktree had its look, and with no file it comes at the end of the first round (near miss)', async () => {
    const ten = Array.from({ length: 10 }, (_, at) => `/w/red-${String(at)}`);
    const files = memoryFolder({});
    const before = rigOf(files, undefined, ten);
    const first = before.start();
    for (const now of [0, 1, 2, 3]) await run(first({ now, limit: 2 }));
    expect(before.said).toStrictEqual([]);
    const after = rigOf(files, undefined, ten);
    const second = after.start();
    for (const now of [4, 5, 6, 7]) await run(second({ now, limit: 2 }));
    expect(after.said).toStrictEqual([]);
    await run(second({ now: 8, limit: 2 }));
    expect(after.said).toStrictEqual([expect.stringContaining('10 worktrees hold work')]);
    const fresh = rigOf(memoryFolder({}), undefined, ten);
    const whole = fresh.start();
    for (const now of [0, 1, 2, 3, 4]) await run(whole({ now, limit: 2 }));
    expect(fresh.said).toStrictEqual([expect.stringContaining('10 worktrees hold work')]);
  });

  it('[CUP-09] a pass that finds nothing due ends the round, and a pass that the time bound cut does not (near miss)', async () => {
    const files = memoryFolder({ [`${HOME}/${FILE}`]: placeText({ cursor: '/w/red-2' }) });
    const rig = rigOf(files);
    const start = rig.start();
    await run(start({ now: 0, limit: 5 }));
    expect(rig.said).toStrictEqual([]);
    await run(start({ now: 1, limit: 5 }));
    expect(rig.said).toStrictEqual([expect.stringContaining('5 worktrees hold work')]);
    const bound = { passMs: 0, now: () => 1, recent: () => done<ReadonlySet<string>>(new Set()) };
    const cut = rigOf(memoryFolder({}), bound);
    await run(cut.start()({ now: 0, limit: 5 }));
    expect(cut.taken).toStrictEqual([['/w/red-1']]);
    expect(cut.said).toStrictEqual([]);
    const loaded = memoryFolder({ [`${HOME}/${FILE}`]: placeText({ cursor: '/w/red-2' }) });
    const foreign = rigOf(loaded, undefined, PATHS, { foreign: () => done('another runner') });
    await run(foreign.start()({ now: 0, limit: 5 }));
    expect(foreign.said).toStrictEqual([expect.stringContaining('5 worktrees hold work')]);
  });

  it('[CUP-10] a rest at the start of the list does not end the round, so the line counts each worktree (near miss)', async () => {
    const text = placeText({ cursor: '/w/red-2', rest: ['/w/red-2'] });
    const rig = rigOf(memoryFolder({ [`${HOME}/${FILE}`]: text }));
    const start = rig.start();
    for (const now of [0, 1, 2]) await run(start({ now, limit: 3 }));
    expect(rig.taken).toStrictEqual([
      ['/w/red-2'],
      ['/w/red-3', '/w/red-4', '/w/red-5'],
      ['/w/red-1'],
    ]);
    expect(rig.said).toStrictEqual([expect.stringContaining('5 worktrees hold work')]);
  });

  it('[CUP-07] the wiring of the housekeeping keeps the place in the home of the runner (valid)', async () => {
    const plain = testDeps();
    const root = worktreesRootOf(plain.plan.mainClone, plain.plan.config.worktreesFolder);
    const paths = ['red-11', 'red-12', 'red-13'].map((each) => `${root}/${each}`);
    const head = 'a'.repeat(40);
    const base = testDeps({
      git: { worktrees: paths.map((path) => ({ path, head, branch: 'issue-1' })) },
    });
    const wired = () => ({
      plan: base.plan,
      deps: base.deps,
      core: base.core,
      tracker: base.tracker,
      git: base.git,
      cell: base.cell,
      knowledge: sampleKnowledge(),
      lock: serialLock(),
      heavy: testHeavy(base),
      memory: newMemory(),
      commonDir: '/clone/.git',
    });
    const home = homeOf(base.deps.env, base.deps.host.userHome);
    const { runs } = base.deps.files;
    await run(runs.write(home, HOME_FILES.cleanupPlace, 'broken'));
    const reads: string[] = [];
    for (const now of [0, 1]) {
      await run(housekeepingPortsOf(wired(), memoryFolder({})).cleanup({ now, limit: 1 }));
      const read = await run(runs.read(home, HOME_FILES.cleanupPlace));
      reads.push(read.kind === 'ok' ? (read.value ?? '') : read.kind);
    }
    expect(base.log.events.map((each) => each.event)).toContain('cleanup-place-unread');
    expect(reads.map((text) => parsePlace(text)?.cursor)).toStrictEqual(paths.slice(0, 2));
  });
});
