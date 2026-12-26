import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { GitError, StateError } from '@better-effect/zf-model';
import { FAKE_SHA, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import type { GitPort } from '@better-effect/zf-ports';
import type { FakeGit } from '@better-effect/zf-testkit';
import { CACHED_GATES } from '../src/gate-pass.ts';
import { memoryPassStore } from '../src/gate-pass-memory.ts';
import {
  GOOD_PREFLIGHT,
  MAIN_SHA,
  NOW,
  RUNNER,
  WORKTREE,
  again,
  gate,
  gateNamesOf,
  setup,
  storedGatesOf,
} from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const OTHER_SHA = 'd'.repeat(40);
const ISO = new Date(NOW).toISOString();
const RED = {
  state: 'red',
  pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' },
} as const;
const PREFLIGHT_FAIL = GOOD_PREFLIGHT.replace('no-stubs  4.0s  ok', 'no-stubs  4.0s  FAIL');

function heavyCalls(made: ReturnType<typeof setup>): string[] {
  return made.exec.calls
    .filter((call) => call.command === 'pnpm')
    .map((call) => call.args.join(' '));
}

function dirtyFromCall(call: number): (git: FakeGit) => GitPort {
  let reads = 0;
  return (git): GitPort => ({
    ...git,
    status: () => async () => {
      reads += 1;
      return Promise.resolve(ok(reads >= call ? ['M leftover.ts'] : []));
    },
  });
}

describe('gate pass cache: unit tests generated from this BDD description: Given a runner fingerprint and a clean worktree, When the same head passes the gates again, Then the cached gates are skipped, the clean room only in the same run, with a note and an event, a failed result, a dirty tree, a head that moved during the gate, a stopped run and an undefined runner store nothing, any other value of the key misses, the gates that read other things are never cached, and the store lives in the memory of the process and is shared by all slots', () => {
  it('[GPS-01] the second run on the same head, base and runner skips the cached gates, adds one note for each and one event for each (valid)', async () => {
    const first = setup({ runner: RUNNER, input: RED });
    expect((await again(first)).kind).toBe('pass');
    expect(await storedGatesOf(first)).toStrictEqual([
      'clean-room',
      'vocabulary',
      'preflight',
      'red-lint-types',
    ]);
    const heavyFirst = heavyCalls(first).length;
    const second = await again(first);
    expect(second).toStrictEqual({
      kind: 'pass',
      head: FAKE_SHA,
      notes: [
        `clean-room: passed earlier at ${ISO}`,
        `vocabulary: passed earlier at ${ISO}`,
        `preflight: passed earlier at ${ISO}`,
        `red-lint-types: passed earlier at ${ISO}`,
      ],
    });
    expect(heavyCalls(first)).toHaveLength(heavyFirst);
    expect(first.log.events.filter((event) => event.event === 'gate-pass-reused')).toHaveLength(4);
    expect(
      first.log.events.find(
        (event) => event.event === 'gate-pass-reused' && event.detail?.['gate'] === 'vocabulary',
      ),
    ).toStrictEqual({
      slot: 'mbp-worker-1',
      event: 'gate-pass-reused',
      detail: { issue: 3570, gate: 'vocabulary', head: FAKE_SHA, base: MAIN_SHA, passedAt: NOW },
    });
  });

  it('[GPS-02] a pass is reused only for the same head, the same base, the same runner and the same preflight config: any other value misses (valid, invalid)', async () => {
    const passes = memoryPassStore();
    const seed = await gate({ runner: RUNNER, passes });
    expect(seed.result).toMatchObject({ kind: 'pass', notes: [] });
    const reused = [`clean-room: passed earlier at ${ISO}`, `vocabulary: passed earlier at ${ISO}`];
    const variants: readonly (readonly [Setup, readonly string[]])[] = [
      [{ git: { heads: { '/work/wt': OTHER_SHA } } }, []],
      [{ git: { remote: { 'origin/main': OTHER_SHA } } }, []],
      [{ runner: 'runner-tree-2' }, []],
      [{ input: { state: 'red', pull: RED.pull } }, reused],
      [
        { input: { expectedRedFailures: true } },
        [...reused, `lint-types: passed earlier at ${ISO}`],
      ],
    ];
    for (const [variant, notes] of variants) {
      const { result } = await gate({ runner: RUNNER, passes, ...variant });
      expect(result.kind === 'pass' ? result.notes : ['failed']).toStrictEqual(notes);
    }
  });

  it('[GPS-03] a failed gate stores no pass, and the same head gets the failure back at once with no gate run (invalid)', async () => {
    const made = setup({
      runner: RUNNER,
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: PREFLIGHT_FAIL } }],
    });
    expect((await again(made)).kind).toBe('follow-up');
    expect(await storedGatesOf(made)).toStrictEqual(['clean-room', 'vocabulary', 'lint-types']);
    const heavy = heavyCalls(made).length;
    expect((await again(made)).kind).toBe('follow-up');
    expect(heavyCalls(made).slice(heavy)).toStrictEqual([]);
  });

  it('[GPS-04] a worktree that is dirty after a gate stores no pass, and a worktree that is dirty before the gate neither reads nor stores one (invalid)', async () => {
    for (const dirtyFrom of [2, 3]) {
      const made = setup({ runner: RUNNER, tweak: dirtyFromCall(dirtyFrom) });
      expect((await again(made)).kind).toBe('pass');
      expect(await storedGatesOf(made)).toStrictEqual([]);
      expect(made.log.events.some((event) => event.event === 'gate-pass-reused')).toBe(false);
    }
  });

  it('[GPS-05] a head that moved during the gate stores no pass for that gate and is a follow-up of that gate (exceptional)', async () => {
    const made = setup({
      runner: RUNNER,
      tweak: (git): GitPort => ({
        ...git,
        head: () => async () =>
          Promise.resolve(
            ok(
              made.exec.calls.some((call) => call.args.includes('vocabulary'))
                ? OTHER_SHA
                : FAKE_SHA,
            ),
          ),
      }),
    });
    expect(await again(made)).toMatchObject({ kind: 'follow-up', gate: 'vocabulary' });
    expect(await storedGatesOf(made)).not.toContain('vocabulary');
  });

  it('[GPS-06] a run that a person stopped stores no pass (exceptional)', async () => {
    const made = setup({ runner: RUNNER, input: { stopped: () => true } });
    expect(await again(made)).toStrictEqual({ kind: 'failed', cause: 'stopped-by-a-person' });
    expect(await storedGatesOf(made)).toStrictEqual([]);
  });

  it('[GPS-07] an undefined runner turns the cache off: nothing is read, nothing is written and every gate runs again (valid)', async () => {
    const made = setup({ runner: undefined });
    await again(made);
    await again(made);
    expect(await storedGatesOf(made)).toStrictEqual([]);
    expect(gateNamesOf(made)).toStrictEqual([
      'clean-room',
      'vocabulary',
      'preflight',
      'clean-room',
      'vocabulary',
      'preflight',
    ]);
    expect(made.log.events.some((event) => event.event === 'gate-pass-reused')).toBe(false);
  });

  it('[GPS-08] the gates that read the tracker or the remote are never cached: they run on every round and no pass names them (valid)', async () => {
    const made = setup({ runner: RUNNER, input: RED });
    await again(made);
    await again(made);
    expect(gateNamesOf(made).filter((name) => name === 'red-scope')).toHaveLength(2);
    const names = await storedGatesOf(made);
    expect(names.every((name) => CACHED_GATES.includes(name))).toBe(true);
    expect(CACHED_GATES).toStrictEqual([
      'api-report',
      'clean-room',
      'red-repository',
      'red-coverage',
      'green-repository',
      'repo-checks',
      'vocabulary',
      'preflight',
      'red-proof',
      'red-lint-types',
      'lint-types',
    ]);
    expect(CACHED_GATES).not.toContain('main-merge');
    expect(CACHED_GATES).not.toContain('frozen-paths');
  });

  it('[GPS-09] a pass that slot A saved is reused by slot B in the same process, and a store of another process starts empty (valid)', async () => {
    const passes = memoryPassStore();
    const seed = await gate({ runner: RUNNER, passes, input: { slot: 'mbp-worker-1' } });
    expect(seed.result).toMatchObject({ kind: 'pass', notes: [] });
    const second = await gate({ runner: RUNNER, passes, input: { slot: 'mbp-worker-2' } });
    expect(second.result).toMatchObject({ kind: 'pass' });
    expect(second.result.kind === 'pass' ? second.result.notes : []).toHaveLength(4);
    expect(second.s.log.events.find((event) => event.event === 'gate-pass-reused')).toMatchObject({
      slot: 'mbp-worker-2',
    });
    const fresh = await gate({ runner: RUNNER, input: { slot: 'mbp-worker-2' } });
    expect(fresh.result).toMatchObject({ kind: 'pass', notes: [] });
  });

  it('[GPS-19] a changed installed state misses, an unchanged one hits, and a worktree without the installed-state file runs every gate with no cache (valid, invalid)', async () => {
    const passes = memoryPassStore();
    const seed = await gate({ runner: RUNNER, passes, modules: 'layout: a' });
    expect(seed.result).toMatchObject({ kind: 'pass', notes: [] });
    const same = await gate({ runner: RUNNER, passes, modules: 'layout: a' });
    expect(same.result.kind === 'pass' ? same.result.notes : []).toHaveLength(4);
    const changed = await gate({ runner: RUNNER, passes, modules: 'layout: b' });
    expect(changed.result).toMatchObject({ kind: 'pass', notes: [] });
    const before = (await storedGatesOf(changed.s)).length;
    const none = await gate({ runner: RUNNER, passes, modules: null });
    expect(none.result).toMatchObject({ kind: 'pass', notes: [] });
    expect(await storedGatesOf(none.s)).toHaveLength(before);
    expect(gateNamesOf(none.s)).toContain('preflight');
  });

  it('[GPS-20] an installed-state file that cannot be read means no cache for the run (exceptional)', async () => {
    const made = setup({ runner: RUNNER, modules: 'layout: a' });
    const broken = {
      ...made,
      deps: {
        ...made.deps,
        readText: (file: string) =>
          file.endsWith('.modules.yaml')
            ? async () => {
                await Promise.resolve();
                return err(
                  new StateError({ message: 'unreadable', file, problems: ['unreadable'] }),
                );
              }
            : made.deps.readText(file),
      },
    };
    expect((await again(broken)).kind).toBe('pass');
    expect(await storedGatesOf(broken)).toStrictEqual([]);
  });

  it('[GPS-10] the git state that the cache needs cannot be read: the gate runs without the cache (exceptional)', async () => {
    const made = setup({
      runner: RUNNER,
      tweak: (git): GitPort => ({
        ...git,
        revParse: () => async () => Promise.resolve(ok(undefined)),
      }),
    });
    expect((await again(made)).kind).toBe('pass');
    expect(await storedGatesOf(made)).toStrictEqual([]);
    expect(gateNamesOf(made)).toContain('preflight');
  });

  it('[GPS-21] main moved between two rounds: a gate that reads the change since the fork is reused, and red-proof and the preflight run again (valid, invalid)', async () => {
    const passes = memoryPassStore();
    const input = { ...RED, localGates: ['vocabulary', 'red-lint-types', 'preflight'] } as const;
    const mergeBases = { [`${WORKTREE}|origin/main`]: MAIN_SHA };
    await gate({ runner: RUNNER, passes, input, git: { mergeBases } });
    const moved = { mergeBases, remote: { 'origin/main': OTHER_SHA } };
    const second = await gate({ runner: RUNNER, passes, input, git: moved });
    expect(second.result).toMatchObject({ kind: 'pass' });
    expect(gateNamesOf(second.s)).toStrictEqual(['preflight']);
    const merged = { ...moved, mergeBases: { [`${WORKTREE}|origin/main`]: OTHER_SHA } };
    const third = await gate({ runner: RUNNER, passes, input, git: merged });
    expect(gateNamesOf(third.s)).toStrictEqual(['vocabulary', 'red-lint-types']);
  });

  it('[GPS-22] a pass of the clean room counts only for the same run and the same commit of the main clone (valid, invalid)', async () => {
    const passes = memoryPassStore();
    const input = { localGates: ['clean-room'] } as const;
    await gate({ runner: RUNNER, passes, input });
    const ranIn = async (more: Setup): Promise<readonly string[]> =>
      gateNamesOf((await gate({ runner: RUNNER, passes, input, ...more })).s);
    expect(await ranIn({})).toStrictEqual([]);
    expect(await ranIn({ input: { ...input, runID: 'run-2' } })).toStrictEqual(['clean-room']);
    expect(await ranIn({ git: { heads: { [SAMPLE_MAIN_CLONE]: OTHER_SHA } } })).toStrictEqual([
      'clean-room',
    ]);
  });

  it('[GPS-23] a main clone with changes and a fork that cannot be read turn the cache off for the gates that need them (exceptional)', async () => {
    const dirty = setup({
      runner: RUNNER,
      input: { localGates: ['clean-room'] },
      git: { statuses: { [SAMPLE_MAIN_CLONE]: ['M tool.ts'] } },
    });
    await again(dirty);
    expect(await storedGatesOf(dirty)).toStrictEqual([]);
    const unread = setup({ runner: RUNNER, input: { localGates: ['vocabulary'] } });
    unread.git.failNext('mergeBase', 'fatal: no merge base');
    expect((await again(unread)).kind).toBe('pass');
    expect(await storedGatesOf(unread)).toStrictEqual([]);
  });

  it('[GPS-24] a pass of the clean room counts only for the same commit of the reference clone that its command names, and a reference that cannot be read keeps no pass (valid, invalid, exceptional)', async () => {
    const passes = memoryPassStore();
    const reference = `${SAMPLE_MAIN_CLONE}/upstream/reference`;
    const cleanRoom = ['node', 'clean-room', '--upstream', '{mainClone}/upstream/reference'];
    const { commands } = setup({}).input;
    const input = { localGates: ['clean-room'], commands: { ...commands, cleanRoom } } as const;
    const ranAt = async (sha: string): Promise<readonly string[]> =>
      gateNamesOf(
        (await gate({ runner: RUNNER, passes, input, git: { heads: { [reference]: sha } } })).s,
      );
    expect(await ranAt(MAIN_SHA)).toStrictEqual(['clean-room']);
    expect(await ranAt(MAIN_SHA)).toStrictEqual([]);
    expect(await ranAt(OTHER_SHA)).toStrictEqual(['clean-room']);
    const lost = setup({
      runner: RUNNER,
      input,
      tweak: (git) => ({
        ...git,
        head: (cwd) =>
          cwd === reference
            ? async () =>
                Promise.resolve(err(new GitError({ message: 'no clone', args: [], stderr: '' })))
            : git.head(cwd),
      }),
    });
    expect((await again(lost)).kind).toBe('pass');
    expect(await storedGatesOf(lost)).toStrictEqual([]);
  });
});
