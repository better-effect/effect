import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { err, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { GitTimes } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';
import type { ListNote } from '../src/index.ts';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo, sh } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const CLAIM = 'refs/heads/claim/red-7';
const CLAIMS = 'refs/heads/claim/*';
const MAIN = 'refs/heads/main';
const TIMES: GitTimes = {
  callSeconds: 7,
  fetchSeconds: 9,
  listSeconds: 4,
  listTries: 2,
  pushMinutes: 2,
};

interface World {
  readonly sha: string;
  readonly notes: ListNote[];
  readonly asked: ExecInput[];
  readonly sent: (word: string) => number;
  readonly port: ReturnType<typeof gitPort>;
}

function hanging(real: Exec, asked: ExecInput[], times: number): Exec {
  return (input) => {
    if (!input.args.includes('ls-remote')) return real(input);
    asked.push(input);
    if (asked.length > times) return real(input);
    const error = new ExecError({
      message: `git: no end after ${String(input.timeout)} ms`,
      command: [input.command, ...input.args],
      reason: 'timeout',
    });
    return async () => Promise.resolve(err(error));
  };
}

function build(lab: Lab, hung: number, times?: GitTimes, target?: string): World {
  const remote = path.join(lab.root, 'remote.git');
  sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
  const main = repo(lab, 'main');
  const sha = commit(lab, main, 'f.txt', 'one\n', 'first');
  sh(lab, main, 'push', '-q', remote, 'main', `main:${CLAIM}`);
  const notes: ListNote[] = [];
  const asked: ExecInput[] = [];
  const seen: ExecInput[] = [];
  const port = gitPort({
    mainClone: main,
    exec: hanging(realExec(lab.env, seen), asked, hung),
    env: lab.env,
    network: { kind: 'url', url: target ?? remote },
    note: (note) => {
      notes.push(note);
    },
    ...(times === undefined ? {} : { times }),
  });
  return {
    sha,
    notes,
    asked,
    sent: (word) => seen.filter((call) => call.args.includes(word)).length,
    port,
  };
}

function textOf(result: {
  readonly kind: string;
  readonly error?: { readonly message: string };
}): string {
  return result.kind === 'failure' ? (result.error?.message ?? '') : result.kind;
}

describe('git remote list with a limit: unit tests generated from this BDD description: Given a git port over a bare remote whose ls-remote calls can hang, When a call gives no answer in its limit, Then the port ends it and tries again (ZGL-4976-1), a read whose every try hangs fails and never says absent or empty (ZGL-4976-2), an answer that is an error is not tried again (ZGL-4976-3), the limit and the count of tries come from the config (ZGL-4976-4), and a claim ref is neither confirmed nor deleted after a read that failed (ZGL-4976-5, ZGL-4976-6)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGL-4976-1] a hung read of a head is ended at 20 seconds and tried again, and the second try gives the head (valid)',
    async () => {
      const world = build(lab, 1);
      expect(await run(world.port.remoteHead('main'))).toMatchObject({
        kind: 'ok',
        value: world.sha,
      });
      expect(world.asked.map((call) => call.timeout)).toStrictEqual([20_000, 20_000]);
      expect(world.notes).toStrictEqual([
        { event: 'ls-remote-timeout', ref: MAIN, attempt: 1, tries: 3, limitMs: 20_000 },
        { event: 'ls-remote-retry', ref: MAIN, attempt: 2, tries: 3, limitMs: 20_000 },
      ]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGL-4976-2] a list whose three tries all hang fails, is no empty list, and names each try (exceptional)',
    async () => {
      const world = build(lab, 99);
      expect(textOf(await run(world.port.remoteRefs(CLAIMS)))).toContain('timed out');
      expect(world.asked).toHaveLength(3);
      expect(world.notes.map(({ event, attempt }) => `${event} ${String(attempt)}`)).toStrictEqual([
        'ls-remote-timeout 1',
        'ls-remote-retry 2',
        'ls-remote-timeout 2',
        'ls-remote-retry 3',
        'ls-remote-timeout 3',
      ]);
      expect((await run(world.port.remoteHead('main'))).kind).toBe('failure');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGL-4976-3] a remote that answers with an error is asked once and gives no note (invalid)',
    async () => {
      const world = build(lab, 0, undefined, path.join(lab.root, 'timed out.git'));
      expect((await run(world.port.remoteRefs(CLAIMS))).kind).toBe('failure');
      expect(world.asked).toHaveLength(1);
      expect(world.notes).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGL-4976-4] the config gives the limit and the count of tries, and one try means no retry (valid)',
    async () => {
      const world = build(lab, 99, TIMES);
      expect((await run(world.port.remoteHead('main'))).kind).toBe('failure');
      expect(world.asked.map((call) => call.timeout)).toStrictEqual([4000, 4000]);
      dropLab(lab);
      lab = makeLab();
      const once = build(lab, 99, { ...TIMES, listTries: 1 });
      expect((await run(once.port.remoteHead('main'))).kind).toBe('failure');
      expect(once.notes.map((note) => note.event)).toStrictEqual(['ls-remote-timeout']);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGL-4976-5] a created claim ref whose read back hangs in every try is unclear and not created (exceptional)',
    async () => {
      const world = build(lab, 99);
      const made = await run(
        world.port.createRemoteRef({ ref: 'refs/heads/claim/red-8', sha: world.sha }),
      );
      expect(textOf(made)).toBe('claim-ref-unclear');
      expect(world.asked).toHaveLength(3);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGL-4976-6] a delete with no sha whose read hangs in every try pushes nothing (exceptional)',
    async () => {
      const world = build(lab, 99);
      expect((await run(world.port.deleteRemoteRef({ ref: CLAIM, sha: undefined }))).kind).toBe(
        'failure',
      );
      expect(world.sent('push')).toBe(0);
    },
    LAB_TEST_MS,
  );
});
