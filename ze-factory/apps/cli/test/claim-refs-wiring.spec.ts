import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { gitPort } from '@better-effect/zf-git';
import { execOf } from '@better-effect/zf-host-node';
import { eventProblems } from '@better-effect/zf-model';
import type { ClaimsConfig, GithubConfig, TrackerError } from '@better-effect/zf-model';
import type { Exec, GitPort, TrackerPort } from '@better-effect/zf-ports';
import { trackerPort } from '@better-effect/zf-tracker-github';
import { claimRefsWiring } from '../src/claim-refs-wiring.ts';
import { trackerInputOf } from '../src/main-wiring.ts';

const CASE_MS = 180_000;
const REPOSITORY = 'octo/repo';
const CLAIM = 'claim/red-7';
const FULL = `refs/heads/${CLAIM}`;
const ZERO = '0'.repeat(40);
const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.test',
});

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: ENVIRONMENT,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

interface Machine {
  readonly port: TrackerPort;
  readonly events: { readonly event: string; readonly detail?: unknown }[];
  readonly gh: (readonly string[])[];
  readonly git: GitPort;
}

interface World {
  readonly remote: string;
  readonly first: string;
  readonly second: string;
  readonly machine: (name: string, claims: ClaimsConfig | undefined, url?: string) => Machine;
  readonly shaNow: () => string;
}

function apiOver(remote: string, gh: (readonly string[])[]): Exec {
  const refused = (message: string): { code: number; stdout: string; stderr: string } => ({
    code: 1,
    stdout: '',
    stderr: `gh: ${message} (HTTP 422)`,
  });
  return ({ args }) => {
    gh.push(args);
    const field = (name: string): string =>
      args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
    const isDelete = args.includes('DELETE');
    const ref = isDelete
      ? (/git\/(refs\/heads\/\S+)$/u.exec(args.join(' '))?.[1] ?? '')
      : field('ref');
    const change = isDelete ? ['-d', ref] : [ref, field('sha'), ZERO];
    const there = spawnSync('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: remote });
    if (isDelete && there.status !== 0) {
      return async () => Promise.resolve(ok(refused('Reference does not exist')));
    }
    const done = spawnSync('git', ['update-ref', ...change], { cwd: remote, env: ENVIRONMENT });
    const answer =
      done.status === 0
        ? { code: 0, stdout: '{}', stderr: '' }
        : refused('Reference already exists');
    return async () => Promise.resolve(ok(answer));
  };
}

function build(root: string): World {
  const remote = path.join(root, 'remote.git');
  const seed = path.join(root, 'seed');
  sh(root, 'init', '-q', '--bare', '-b', 'main', remote);
  sh(root, 'init', '-q', '-b', 'main', seed);
  const shas = ['one', 'two'].map((text) => {
    writeFileSync(path.join(seed, 'f.txt'), text);
    sh(seed, 'add', 'f.txt');
    sh(seed, 'commit', '-q', '-m', text);
    return sh(seed, 'rev-parse', 'HEAD');
  });
  sh(seed, 'push', '-q', remote, 'main');
  return {
    remote,
    first: shas[0] ?? '',
    second: shas[1] ?? '',
    shaNow: () =>
      spawnSync('git', ['rev-parse', '--verify', '--quiet', FULL], {
        cwd: remote,
        encoding: 'utf8',
      }).stdout.trim(),
    machine: (name, claims, url = remote) => {
      const clone = path.join(root, name);
      sh(root, 'clone', '-q', remote, clone);
      const events: Machine['events'] = [];
      const gh: Machine['gh'] = [];
      const git = gitPort({
        mainClone: clone,
        exec: execOf(ENVIRONMENT),
        env: ENVIRONMENT,
        network: { kind: 'url', url },
      });
      const wiring = claimRefsWiring({
        claims,
        repository: REPOSITORY,
        git,
        log: { event: (entry) => void events.push(entry) },
      });
      const home = path.join(root, `${name}-home`);
      const parts = { home, exec: apiOver(remote, gh), ...wiring.tracker };
      return { port: trackerPort(trackerInputOf(parts, REPOSITORY, [])), events, gh, git };
    },
  };
}

async function said<A>(work: Op<A, TrackerError>): Promise<unknown> {
  const result = await run(work);
  if (result.kind === 'ok') return result.value;
  return result.kind === 'failure' ? `failed: ${result.error.class}` : result.kind;
}

describe('claim refs wiring: unit tests generated from this BDD description: Given one machine that writes its claim refs by git and one that writes them by the API, over one real bare repository, When both claim, list and release the same item, Then a claim of one is exists for the other and both list it (CRW-01, CRW-02), a claim that the API makes while the push is on its way wins and the push reads exists (CRW-03), a ref that the other machine made again is not deleted (CRW-04), a git that does not reach the remote falls back to the API (CRW-05), the key decides the path, the board client and the event (CRW-06), and a claim that is created by the API is still one lock with the git machine and is deleted by git (CRW-07), and the key questionScan of github reaches the tracker with its file (CRW-08)', () => {
  let root = '';
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zf-claim-wiring-')));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[CRW-01] a claim by git is exists for the API machine, which lists it and can delete it in a takeover, and then the git machine reads gone (valid)',
    async () => {
      const world = build(root);
      const byGit = world.machine('a', { refsBy: 'git' });
      const byAPI = world.machine('b', { refsBy: 'api' });
      expect(await said(byGit.port.createRef(CLAIM, world.first))).toBe('created');
      expect(await said(byAPI.port.createRef(CLAIM, world.first))).toBe('exists');
      expect(await said(byAPI.port.claimRefs())).toStrictEqual([FULL]);
      expect(await said(byAPI.port.deleteRef(CLAIM))).toBe('deleted');
      expect(await said(byGit.port.deleteRef(CLAIM))).toBe('gone');
      expect(byGit.gh).toStrictEqual([]);
    },
    CASE_MS,
  );

  it(
    '[CRW-02] a claim by the API is exists for the git machine, which lists it and can delete it in a takeover, and then the API machine reads gone (valid)',
    async () => {
      const world = build(root);
      const byGit = world.machine('a', { refsBy: 'git' });
      const byAPI = world.machine('b', { refsBy: 'api' });
      expect(await said(byAPI.port.createRef(CLAIM, world.first))).toBe('created');
      expect(await said(byGit.port.createRef(CLAIM, world.first))).toBe('exists');
      expect(await said(byGit.port.createRef(CLAIM, world.second))).toBe('exists');
      expect(await said(byGit.port.claimRefs())).toStrictEqual([FULL]);
      expect(await said(byGit.port.deleteRef(CLAIM))).toBe('deleted');
      expect(await said(byAPI.port.deleteRef(CLAIM))).toBe('gone');
      expect(byGit.gh).toStrictEqual([]);
    },
    CASE_MS,
  );

  it(
    '[CRW-03] a claim that lands by the API after the push saw no ref wins, also at the same commit, and the push reads exists (invalid)',
    async () => {
      const world = build(root);
      const byGit = world.machine('a', { refsBy: 'git' });
      const hook = path.join(world.remote, 'hooks', 'pre-receive');
      const create = `git update-ref ${FULL} ${world.first} ${ZERO}`;
      writeFileSync(hook, `#!/bin/sh\nenv -u GIT_QUARANTINE_PATH ${create}\n`);
      chmodSync(hook, 0o755);
      expect(await said(byGit.port.createRef(CLAIM, world.first))).toBe('exists');
      expect(world.shaNow()).toBe(world.first);
      expect(byGit.gh).toStrictEqual([]);
    },
    CASE_MS,
  );

  it(
    '[CRW-04] a release by git leaves the ref that the API machine made again at another commit, and says gone (invalid)',
    async () => {
      const world = build(root);
      const byGit = world.machine('a', { refsBy: 'git' });
      const byAPI = world.machine('b', undefined);
      await said(byGit.port.createRef(CLAIM, world.first));
      await said(byAPI.port.deleteRef(CLAIM));
      await said(byAPI.port.createRef(CLAIM, world.second));
      expect(await said(byGit.port.deleteRef(CLAIM))).toBe('gone');
      expect(world.shaNow()).toBe(world.second);
      expect(byGit.events.at(-1)).toMatchObject({ detail: { by: 'git', answer: 'moved' } });
    },
    CASE_MS,
  );

  it(
    '[CRW-05] a git that does not reach the remote falls back to the API, which keeps the lock (exceptional)',
    async () => {
      const world = build(root);
      const cut = world.machine('a', { refsBy: 'git' }, path.join(root, 'missing.git'));
      const other = world.machine('b', { refsBy: 'git' });
      expect(await said(cut.port.createRef(CLAIM, world.first))).toBe('created');
      expect(cut.gh).toHaveLength(1);
      expect(cut.events).toMatchObject([{ detail: { by: 'api', answer: 'created' } }]);
      expect(await said(other.port.createRef(CLAIM, world.first))).toBe('exists');
    },
    CASE_MS,
  );

  it(
    '[CRW-07] with createBy api the claim is made by the API, a git machine reads exists, git deletes it, and github.writes turns the REST assignee on (valid, invalid)',
    async () => {
      const world = build(root);
      const mixed = world.machine('a', { refsBy: 'git', createBy: 'api' });
      const byGit = world.machine('b', { refsBy: 'git' });
      expect(await said(mixed.port.createRef(CLAIM, world.first))).toBe('created');
      expect(await said(byGit.port.createRef(CLAIM, world.first))).toBe('exists');
      expect(await said(mixed.port.deleteRef(CLAIM))).toBe('deleted');
      expect(world.shaNow()).toBe('');
      expect(mixed.gh).toHaveLength(1);
      expect(await said(byGit.port.createRef(CLAIM, world.first))).toBe('created');
      expect(await said(mixed.port.createRef(CLAIM, world.second))).toBe('exists');
      const log = { event: () => undefined };
      const base = { repository: REPOSITORY, git: mixed.git, log, claims: undefined };
      const assignOf = (github: GithubConfig | undefined): unknown =>
        claimRefsWiring({ ...base, github }).tracker.restAssign;
      expect(assignOf({ writes: 'http' })).toBe(true);
      expect([assignOf(undefined), assignOf({ client: 'http' })]).toStrictEqual([
        undefined,
        undefined,
      ]);
    },
    CASE_MS,
  );

  it(
    '[CRW-06] the key git gives git writes and a board client, api and no key give neither, and the event holds its schema (valid)',
    async () => {
      const world = build(root);
      const machine = world.machine('a', { refsBy: 'git' });
      await said(machine.port.createRef(CLAIM, world.first));
      const [event] = machine.events;
      expect(eventProblems({ at: '2026-01-01T00:00:00Z', v: 2, ...event })).toStrictEqual([]);
      const log = { event: () => undefined };
      const base = { repository: REPOSITORY, git: machine.git, log };
      const byGit = claimRefsWiring({ ...base, claims: { refsBy: 'git' } });
      expect(byGit.tracker.claimRefs?.git).toBeDefined();
      expect(byGit.board).toBeDefined();
      for (const claims of [undefined, { refsBy: 'api' } as const]) {
        const byAPI = claimRefsWiring({ ...base, claims });
        expect(byAPI.tracker.claimRefs?.git).toBeUndefined();
        expect(byAPI.board).toBeUndefined();
      }
    },
    CASE_MS,
  );

  it('[CRW-08] the key questionScan reaches the tracker input with the file of the home, and with no key neither is there (valid, invalid)', () => {
    const inputOf = (github: GithubConfig | undefined) => {
      const wiring = claimRefsWiring({
        claims: undefined,
        github,
        repository: REPOSITORY,
        git: gitPort({ mainClone: root, exec: execOf(ENVIRONMENT), env: ENVIRONMENT }),
        log: { event: () => undefined },
      });
      const parts = { home: root, exec: execOf(ENVIRONMENT), ...wiring.tracker };
      return trackerInputOf(parts, REPOSITORY, []);
    };
    expect(inputOf({ questionScan: 'created' })).toMatchObject({
      questionScan: 'created',
      questionFile: path.join(root, 'question-scan.json'),
    });
    expect(inputOf(undefined)).not.toHaveProperty('questionFile');
  });
});
