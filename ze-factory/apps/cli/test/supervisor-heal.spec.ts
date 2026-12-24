import { describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import type { ChildEnd } from '@better-effect/zf-host-node';
import { GitError } from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';
import { baseRefOf, branchOfBase, healer, repositoryOfOrigin } from '../src/supervisor-heal.ts';
import type { HealGit, HealTarget } from '../src/supervisor-heal.ts';
import { supervise } from '../src/supervisor.ts';
import type { SupervisorPorts } from '../src/supervisor.ts';

const MINUTE = 60_000;
const CLONE = '/clone';

interface World {
  head: string;
  tip: string | undefined;
  dirty: boolean;
  fetchFails: boolean;
  mergeFails: boolean;
  readonly calls: string[];
  readonly events: { name: string; detail: Readonly<Record<string, JSONValue>> }[];
  readonly said: string[];
}

function worldOf(head: string, tip: string | undefined = head): World {
  return {
    head,
    tip,
    dirty: false,
    fetchFails: false,
    mergeFails: false,
    calls: [],
    events: [],
    said: [],
  };
}

function gitError(message: string): GitError {
  return new GitError({ message, args: [], stderr: '' });
}

function gitOf(world: World): HealGit {
  return {
    fetch: (refspec) =>
      op<{ errors: GitError }>('fake-fetch')(async (ctx) => {
        world.calls.push(`fetch ${refspec ?? ''}`);
        return Promise.resolve(world.fetchFails ? ctx.fail(gitError('offline')) : undefined);
      }),
    status: () =>
      op<{ errors: GitError }>('fake-status')(async () =>
        Promise.resolve(world.dirty ? [' M file'] : []),
      ),
    head: () => op<{ errors: GitError }>('fake-head')(async () => Promise.resolve(world.head)),
    revParse: () =>
      op<{ errors: GitError }>('fake-rev-parse')(async () => Promise.resolve(world.tip)),
    merge: (_cwd, ref, mode) =>
      op<{ errors: GitError }>('fake-merge')(async (ctx) => {
        world.calls.push(`merge ${ref} ${mode}`);
        if (world.mergeFails) return Promise.resolve(ctx.fail(gitError('not a fast-forward')));
        world.head = world.tip ?? world.head;
        return Promise.resolve('merged' as const);
      }),
    checkoutDetached: (_cwd, sha) =>
      op<{ errors: GitError }>('fake-checkout')(async () => {
        world.calls.push(`checkout ${sha}`);
        world.head = sha;
        return Promise.resolve();
      }),
  };
}

function healerOf(world: World, open?: () => HealTarget | undefined): ReturnType<typeof healer> {
  const target: HealTarget = { git: gitOf(world), mainClone: CLONE };
  return healer({
    open: () => op('fake-open')(async () => Promise.resolve(open === undefined ? target : open())),
    baseRef: 'origin/main',
    event: (name, detail) => {
      world.events.push({ name, detail });
    },
    say: (line) => {
      world.said.push(line);
    },
  });
}

function endOf(livedMs: number, code: number | null = 1): ChildEnd {
  return { code, signal: null, livedMs };
}

async function beforeAll(
  before: ReturnType<typeof healer>,
  steps: readonly (ChildEnd | undefined)[],
): Promise<void> {
  for (const [restart, last] of steps.entries()) {
    await run(before({ restart, last }));
  }
}

describe('supervisor heal: unit tests generated from this BDD description: Given a supervisor that restarts the runner, When a restart ends fast, Then the main clone is fetched and fast-forwarded when its tree is clean, and after 3 fast failures on one head it goes back to the last head that lived long enough', () => {
  it('[AD-HEAL-01] a fast end fetches the base branch and fast-forwards a clean clone (valid)', async () => {
    const world = worldOf('aaa', 'bbb');
    await beforeAll(healerOf(world), [undefined, endOf(5000)]);
    expect(world.calls).toStrictEqual(['fetch main', 'merge origin/main ff-only']);
    expect(world.head).toBe('bbb');
    expect(world.events.map((event) => event.name)).toStrictEqual(['supervisor-heal-moved']);
  });

  it('[AD-HEAL-02] a child that lived long enough or the first start fetches nothing (valid)', async () => {
    const world = worldOf('aaa', 'bbb');
    await beforeAll(healerOf(world), [undefined, endOf(2 * MINUTE), endOf(40 * MINUTE, 75)]);
    expect(world.calls).toStrictEqual([]);
    expect(world.head).toBe('aaa');
  });

  it('[AD-HEAL-03] a dirty clone is neither fetched nor moved, and an event says why (invalid)', async () => {
    const world = worldOf('aaa', 'bbb');
    world.dirty = true;
    await beforeAll(healerOf(world), [undefined, endOf(5000)]);
    expect(world.calls).toStrictEqual([]);
    expect(world.events[0]).toStrictEqual({
      name: 'supervisor-heal-skipped',
      detail: { reason: 'dirty' },
    });
  });

  it('[AD-HEAL-04] a failed fetch writes an event and the merge still uses the refs in the clone (exceptional)', async () => {
    const world = worldOf('aaa', 'bbb');
    world.fetchFails = true;
    await beforeAll(healerOf(world), [undefined, endOf(5000)]);
    expect(world.events[0]?.name).toBe('supervisor-heal-fetch-failed');
    expect(world.head).toBe('bbb');
  });

  it('[AD-HEAL-05] a merge that is not a fast-forward leaves the head and writes an event (exceptional)', async () => {
    const world = worldOf('aaa', 'bbb');
    world.mergeFails = true;
    await beforeAll(healerOf(world), [undefined, endOf(5000)]);
    expect(world.head).toBe('aaa');
    expect(world.events.map((event) => event.name)).toContain('supervisor-heal-not-moved');
  });

  it('[AD-HEAL-06] 3 fast failures on one head after a good run check out the last good head, detached, and write an event (valid)', async () => {
    const world = worldOf('good', 'good');
    const before = healerOf(world);
    await beforeAll(before, [undefined, endOf(40 * MINUTE, 75)]);
    world.head = 'bad';
    world.tip = 'bad';
    await run(before({ restart: 2, last: endOf(40 * MINUTE, 75) }));
    await beforeAll(before, []);
    await run(before({ restart: 3, last: endOf(2000) }));
    await run(before({ restart: 4, last: endOf(2000) }));
    expect(world.head).toBe('bad');
    await run(before({ restart: 5, last: endOf(2000) }));
    expect(world.calls.at(-1)).toBe('checkout good');
    expect(world.head).toBe('good');
    expect(world.events.map((event) => event.name)).toContain('supervisor-fallback');
    expect(world.said).toHaveLength(1);
  });

  it('[AD-HEAL-07] after the fall back the bad tip is not merged again, and a new tip is fast-forwarded (valid)', async () => {
    const world = worldOf('good', 'good');
    const before = healerOf(world);
    await beforeAll(before, [undefined, endOf(40 * MINUTE, 75)]);
    world.head = 'bad';
    world.tip = 'bad';
    await run(before({ restart: 2, last: endOf(40 * MINUTE, 75) }));
    for (const restart of [3, 4, 5]) await run(before({ restart, last: endOf(2000) }));
    expect(world.head).toBe('good');
    world.calls.length = 0;
    await run(before({ restart: 6, last: endOf(2000) }));
    expect(world.calls).toStrictEqual(['fetch main']);
    expect(world.head).toBe('good');
    world.tip = 'fixed';
    await run(before({ restart: 7, last: endOf(2000) }));
    expect(world.head).toBe('fixed');
  });

  it('[AD-HEAL-08] 3 fast failures with no good head known only write one event and move nothing (exceptional)', async () => {
    const world = worldOf('bad', 'bad');
    const before = healerOf(world);
    await beforeAll(before, [undefined, endOf(2000), endOf(2000), endOf(2000), endOf(2000)]);
    expect(world.calls.filter((call) => call.startsWith('checkout'))).toStrictEqual([]);
    expect(world.events.filter((event) => event.name === 'supervisor-no-good-head')).toHaveLength(
      1,
    );
  });

  it('[AD-HEAL-09] a clone that cannot be opened, or a git port that fails, ends the heal without a throw (exceptional)', async () => {
    const world = worldOf('aaa', 'bbb');
    await beforeAll(
      healerOf(world, () => undefined),
      [undefined, endOf(5000)],
    );
    expect(world.calls).toStrictEqual([]);
    const failing: HealGit = {
      ...gitOf(world),
      status: () =>
        op<{ errors: GitError }>('bad-status')(async (ctx) =>
          Promise.resolve(ctx.fail(gitError('boom'))),
        ),
    };
    const before = healer({
      open: () => op('open')(async () => Promise.resolve({ git: failing, mainClone: CLONE })),
      baseRef: 'origin/main',
      event: (name, detail) => {
        world.events.push({ name, detail });
      },
      say: () => undefined,
    });
    await beforeAll(before, [undefined, endOf(5000)]);
    expect(world.events.at(-1)?.detail).toStrictEqual({ reason: 'status' });
  });

  it('[AD-HEAL-10] a base ref that is not origin/<branch> is not fetched (invalid)', async () => {
    const world = worldOf('aaa', 'bbb');
    const target: HealTarget = { git: gitOf(world), mainClone: CLONE };
    const before = healer({
      open: () => op('open')(async () => Promise.resolve(target)),
      baseRef: 'upstream/main',
      event: () => undefined,
      say: () => undefined,
    });
    await beforeAll(before, [undefined, endOf(5000)]);
    expect(world.calls.some((call) => call.startsWith('fetch'))).toBe(false);
  });

  it('[AD-HEAL-11] the base ref comes from --base-ref and falls back to origin/main, and the branch is read after origin/ (valid)', () => {
    expect(baseRefOf(['--base-ref', 'origin/dev'])).toBe('origin/dev');
    expect(baseRefOf([])).toBe('origin/main');
    expect(baseRefOf(['--base-ref'])).toBe('origin/main');
    expect(branchOfBase('origin/dev')).toBe('dev');
    expect(branchOfBase('origin/')).toBeUndefined();
    expect(branchOfBase('main')).toBeUndefined();
  });

  it('[AD-HEAL-12] only a github origin url names a repository (invalid)', () => {
    expect(repositoryOfOrigin('https://github.com/a/b.git')).toBe('a/b');
    expect(repositoryOfOrigin('git@github.com:a/b')).toBe('a/b');
    expect(repositoryOfOrigin('ssh://git@github.com/a/b.git')).toBe('a/b');
    expect(repositoryOfOrigin('https://evil.example/a/b.git')).toBeUndefined();
    expect(repositoryOfOrigin('/tmp/repo')).toBeUndefined();
    expect(repositoryOfOrigin('https://github.com/a/b/c')).toBeUndefined();
  });

  it('[AD-HEAL-13] the supervisor runs beforeStart before each start with the last end, and a stop during it ends with 130 (valid)', async () => {
    const seen: string[] = [];
    const flags = { stop: false };
    const ends = [endOf(1000, 4), endOf(1000, 0)];
    let index = 0;
    const ports: SupervisorPorts = {
      beforeStart: (info) =>
        op('before')(async () => {
          seen.push(
            `${String(info.restart)}:${info.last === undefined ? 'none' : String(info.last.code)}`,
          );
          return Promise.resolve(undefined);
        }),
      start: () =>
        op('start')(async () => {
          index += 1;
          return Promise.resolve(ends[index - 1] ?? endOf(1000, 0));
        }),
      sleep: () => op('sleep')(async () => Promise.resolve()),
      personStopped: () => flags.stop,
      event: () => undefined,
    };
    const done = await run(supervise(ports));
    expect(done).toStrictEqual(ok(0));
    expect(seen).toStrictEqual(['0:none', '1:4']);
    const stopping: SupervisorPorts = {
      ...ports,
      beforeStart: () =>
        op('stop-before')(async () => {
          flags.stop = true;
          return Promise.resolve(undefined);
        }),
    };
    const stopped = await run(supervise(stopping));
    expect(stopped).toStrictEqual(ok(130));
  });

  it('[AD-HEAL-14] the start event names the head commit of the first child, and each restart writes the head that the next child starts on, also after the heal moved the clone (valid, exceptional)', async () => {
    const world = worldOf('a1');
    const events: { name: string; detail: Readonly<Record<string, JSONValue>> }[] = [];
    const ends = [endOf(1000, 4), endOf(40 * MINUTE, 4), endOf(1000, 0)];
    let index = 0;
    const ports: SupervisorPorts = {
      beforeStart: healerOf(world),
      start: () =>
        op('start')(async () => {
          index += 1;
          if (index === 1) world.tip = 'b2';
          return Promise.resolve(ends[index - 1] ?? endOf(1000, 0));
        }),
      sleep: () => op('sleep')(async () => Promise.resolve()),
      personStopped: () => false,
      event: (name, detail) => {
        events.push({ name, detail });
      },
    };
    expect(await run(supervise(ports))).toStrictEqual(ok(0));
    expect(events.filter((event) => event.name !== 'supervisor-restart')).toStrictEqual([
      { name: 'supervisor-start', detail: { head: 'a1' } },
      { name: 'supervisor-restart-head', detail: { restart: 1, head: 'b2' } },
      { name: 'supervisor-restart-head', detail: { restart: 2, head: 'b2' } },
      { name: 'supervisor-end', detail: { code: 0, signal: null, restart: 2 } },
    ]);
    const closed: string[] = [];
    const blind: SupervisorPorts = {
      ...ports,
      beforeStart: healerOf(world, () => undefined),
      event: (name, detail) => {
        closed.push(`${name} ${JSON.stringify(detail)}`);
      },
    };
    await run(supervise(blind));
    expect(closed[0]).toBe('supervisor-start {}');
  });
});
