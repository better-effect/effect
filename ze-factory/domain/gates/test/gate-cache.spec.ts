import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { FAKE_SHA } from '@better-effect/zf-testkit';
import type { GitPort } from '@better-effect/zf-ports';
import type { FakeGit } from '@better-effect/zf-testkit';
import { CACHED_GATES, decodePasses } from '../src/gate-pass.ts';
import {
  GOOD_PREFLIGHT,
  MAIN_SHA,
  NOW,
  PASS_FILE,
  RUNNER,
  again,
  gate,
  gateNamesOf,
  passDisk,
  setup,
} from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const OTHER_SHA = 'd'.repeat(40);
const ISO = new Date(NOW).toISOString();
const RED = {
  state: 'red',
  pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' },
} as const;
const PREFLIGHT_FAIL = GOOD_PREFLIGHT.replace('no-stubs  4.0s  ok', 'no-stubs  4.0s  FAIL');

function stored(disk: ReturnType<typeof passDisk>): readonly string[] {
  return decodePasses(disk.files.get(PASS_FILE)).map((pass) => pass.gate);
}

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

describe('gate pass cache: unit tests generated from this BDD description: Given a runner fingerprint and a clean worktree, When the same head passes the gates again, Then the four cached gates are skipped with a note and an event, a failed result, a dirty tree, a head that moved during the gate, a stopped run and an undefined runner store nothing, any other value of the key misses, the gates that read other things are never cached, and a store that cannot be read or written never fails a gate', () => {
  it('[GPS-01] the second run on the same head, base and runner skips the four cached gates, adds one note for each and one event for each (valid)', async () => {
    const first = setup({ runner: RUNNER, input: RED });
    expect((await again(first)).kind).toBe('pass');
    expect(stored(first.disk)).toStrictEqual([
      'changed-lint',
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
        `changed-lint: passed earlier at ${ISO}`,
        `vocabulary: passed earlier at ${ISO}`,
        `preflight: passed earlier at ${ISO}`,
        `red-lint-types: passed earlier at ${ISO}`,
      ],
    });
    expect(heavyCalls(first)).toHaveLength(heavyFirst);
    expect(first.log.events.filter((event) => event.event === 'gate-pass-reused')).toHaveLength(4);
    expect(first.log.events.find((event) => event.event === 'gate-pass-reused')).toStrictEqual({
      slot: 'mbp-worker-1',
      event: 'gate-pass-reused',
      detail: { issue: 3570, gate: 'changed-lint', head: FAKE_SHA, base: MAIN_SHA, passedAt: NOW },
    });
  });

  it('[GPS-02] a pass is reused only for the same head, the same base, the same runner and the same preflight config: any other value misses (valid, invalid)', async () => {
    const disk = passDisk();
    const seed = await gate({ runner: RUNNER, disk });
    expect(seed.result).toMatchObject({ kind: 'pass', notes: [] });
    const reused = [
      `changed-lint: passed earlier at ${ISO}`,
      `vocabulary: passed earlier at ${ISO}`,
    ];
    const variants: readonly (readonly [Setup, readonly string[]])[] = [
      [{ git: { heads: { '/work/wt': OTHER_SHA } } }, []],
      [{ git: { remote: { 'origin/main': OTHER_SHA } } }, []],
      [{ runner: 'runner-tree-2' }, []],
      [{ input: { state: 'red', pull: RED.pull } }, reused],
      [{ input: { expectedRedFailures: true } }, reused],
    ];
    for (const [variant, notes] of variants) {
      const { result } = await gate({ runner: RUNNER, disk, ...variant });
      expect(result.kind === 'pass' ? result.notes : ['failed']).toStrictEqual(notes);
    }
  });

  it('[GPS-03] a failed gate stores no pass, and the next run runs it again (invalid)', async () => {
    const made = setup({
      runner: RUNNER,
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: PREFLIGHT_FAIL } }],
    });
    expect((await again(made)).kind).toBe('follow-up');
    expect(stored(made.disk)).toStrictEqual(['changed-lint', 'vocabulary']);
    const heavy = heavyCalls(made).length;
    expect((await again(made)).kind).toBe('follow-up');
    expect(heavyCalls(made).slice(heavy)).toStrictEqual(['preflight']);
  });

  it('[GPS-04] a worktree that is dirty after a gate stores no pass, and a worktree that is dirty before the gate neither reads nor stores one (invalid)', async () => {
    for (const dirtyFrom of [2, 3]) {
      const made = setup({ runner: RUNNER, tweak: dirtyFromCall(dirtyFrom) });
      expect((await again(made)).kind).toBe('pass');
      expect(made.disk.writes).toStrictEqual([]);
      expect(made.log.events.some((event) => event.event === 'gate-pass-reused')).toBe(false);
    }
  });

  it('[GPS-05] a head that moved during the gate stores no pass for that gate (exceptional)', async () => {
    const made = setup({
      runner: RUNNER,
      tweak: (git): GitPort => ({
        ...git,
        head: () => async () =>
          Promise.resolve(
            ok(
              made.exec.calls.some((call) => call.args.includes('tools:changed-lint'))
                ? OTHER_SHA
                : FAKE_SHA,
            ),
          ),
      }),
    });
    expect((await again(made)).kind).toBe('pass');
    expect(stored(made.disk)).not.toContain('changed-lint');
  });

  it('[GPS-06] a run that a person stopped stores no pass (exceptional)', async () => {
    const made = setup({ runner: RUNNER, input: { stopped: () => true } });
    expect(await again(made)).toStrictEqual({ kind: 'failed', cause: 'stopped-by-a-person' });
    expect(made.disk.writes).toStrictEqual([]);
  });

  it('[GPS-07] an undefined runner turns the cache off: nothing is read, nothing is written and every gate runs again (valid)', async () => {
    const made = setup({ runner: undefined });
    await again(made);
    await again(made);
    expect(made.disk.writes).toStrictEqual([]);
    expect(made.disk.files.has(PASS_FILE)).toBe(false);
    expect(gateNamesOf(made)).toStrictEqual([
      'clean-room',
      'changed-lint',
      'vocabulary',
      'preflight',
      'clean-room',
      'changed-lint',
      'vocabulary',
      'preflight',
    ]);
    expect(made.log.events.some((event) => event.event === 'gate-pass-reused')).toBe(false);
  });

  it('[GPS-08] the gates that read the tracker, the remote or the main clone are never cached: they run on every round and no pass names them (valid)', async () => {
    const made = setup({ runner: RUNNER, input: RED });
    await again(made);
    await again(made);
    expect(gateNamesOf(made).filter((name) => name === 'red-scope')).toHaveLength(2);
    expect(gateNamesOf(made).filter((name) => name === 'clean-room')).toHaveLength(2);
    const names = decodePasses(made.disk.files.get(PASS_FILE)).map((pass) => pass.gate);
    expect(names.every((name) => CACHED_GATES.includes(name))).toBe(true);
    expect(CACHED_GATES).toStrictEqual([
      'changed-lint',
      'vocabulary',
      'preflight',
      'red-lint-types',
    ]);
  });

  it('[GPS-09] a store that cannot be read, cannot be written or holds broken text never fails a gate: the gates run and pass (exceptional)', async () => {
    const unreadable = passDisk();
    unreadable.broken.read = true;
    expect((await gate({ runner: RUNNER, disk: unreadable })).result).toMatchObject({
      kind: 'pass',
      notes: [],
    });
    const unwritable = passDisk();
    unwritable.broken.write = true;
    expect((await gate({ runner: RUNNER, disk: unwritable })).result).toMatchObject({
      kind: 'pass',
    });
    const unrenamable = passDisk();
    unrenamable.broken.rename = true;
    expect((await gate({ runner: RUNNER, disk: unrenamable })).result).toMatchObject({
      kind: 'pass',
    });
    const broken = passDisk({ [PASS_FILE]: '{"version":1,"passes":' });
    const { result, s } = await gate({ runner: RUNNER, disk: broken });
    expect(result).toMatchObject({ kind: 'pass', notes: [] });
    expect(stored(s.disk)).toStrictEqual(['changed-lint', 'vocabulary', 'preflight']);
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
    expect(made.disk.writes).toStrictEqual([]);
    expect(gateNamesOf(made)).toContain('preflight');
  });
});
