import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { ok, op, run, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  EXIT_FAILURE,
  gitDirectoryOf,
  INSPECT_CONCURRENCY,
  inspectWorktrees,
  parseCwdList,
  readSources,
  repositoryFacts,
  workerReport,
} from '../src/index.ts';
import type { GitAnswer, GitRun, GitRunOf, Sources } from '../src/index.ts';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folderOf(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'worker-report-speed-'));
  folders.push(folder);
  return folder;
}

async function valueOf<A>(target: Op<A>): Promise<A | undefined> {
  const result = await run(target);
  return result.kind === 'ok' ? result.value : undefined;
}

interface Call {
  readonly directory: string;
  readonly args: readonly string[];
}

interface Recorder {
  readonly run: GitRun;
  readonly calls: Call[];
  readonly peak: () => number;
}

function recorder(answer: (call: Call) => GitAnswer): Recorder {
  const calls: Call[] = [];
  let flying = 0;
  let peak = 0;
  return {
    calls,
    peak: () => peak,
    run: async (directory, args) => {
      const call = { directory, args };
      calls.push(call);
      flying += 1;
      peak = Math.max(peak, flying);
      await yieldNow();
      flying -= 1;
      return answer(call);
    },
  };
}

const done = (stdout: string): GitAnswer => ({ failed: false, stdout });
const failed: GitAnswer = { failed: true, stdout: '' };

function worktreeFolder(root: string, name: string, lock: boolean): string {
  const folder = path.join(root, name);
  const gitFolder = path.join(root, `${name}.git`);
  mkdirSync(folder);
  mkdirSync(gitFolder);
  writeFileSync(path.join(folder, '.git'), `gitdir: ${gitFolder}\n`);
  if (lock) writeFileSync(path.join(gitFolder, 'index.lock'), '');
  return folder;
}

describe('[worker-report-speed] the report reads its sources fast', () => {
  it('[WRS-01] reads the folder of each process from one lsof listing', () => {
    const text = [
      'p101',
      'fcwd',
      'n/work/a',
      'p102',
      'fcwd',
      'n/work/b c',
      'p103',
      'fcwd',
      '',
    ].join('\n');
    expect(parseCwdList(text)).toStrictEqual(
      new Map([
        [101, '/work/a'],
        [102, '/work/b c'],
      ]),
    );
    expect(parseCwdList('')).toStrictEqual(new Map());
  });

  it('[WRS-02] finds the git folder of a worktree from its .git file, with no git call', () => {
    const root = folderOf();
    const linked = path.join(root, 'linked');
    mkdirSync(linked);
    writeFileSync(path.join(linked, '.git'), `gitdir: ${path.join(root, 'main.git', 'wt')}\n`);
    expect(gitDirectoryOf(linked)).toStrictEqual(ok(path.join(root, 'main.git', 'wt')));
    const relative = path.join(root, 'relative');
    mkdirSync(relative);
    writeFileSync(path.join(relative, '.git'), 'gitdir: ../elsewhere\n');
    expect(gitDirectoryOf(relative)).toStrictEqual(ok(path.join(root, 'elsewhere')));
    const plain = path.join(root, 'plain');
    mkdirSync(path.join(plain, '.git'), { recursive: true });
    expect(gitDirectoryOf(plain)).toStrictEqual(ok(path.join(plain, '.git')));
    expect(gitDirectoryOf(path.join(root, 'missing'))).toStrictEqual(ok(undefined));
  });

  it('[WRS-03] inspects each worktree with three git calls (the config check, the status and the count), several worktrees at once, in the order listed', async () => {
    const root = folderOf();
    const listed = Array.from({ length: 20 }, (_, index) => ({
      path: worktreeFolder(root, `green-${String(index + 1)}`, index === 3),
      branch: `issue-${String(index + 1)}`,
    }));
    const git = recorder((call) => {
      if (call.args[0] === 'config') return done('');
      return call.args[0] === 'status' ? done(' M a.ts\n?? b.ts\n') : done('2\n');
    });
    const found = await valueOf(inspectWorktrees(listed, git.run));
    expect(found).toBeDefined();
    if (found === undefined) return;
    expect(found.map((worktree) => worktree.path)).toStrictEqual(
      listed.map((worktree) => worktree.path),
    );
    expect(found[0]).toMatchObject({ changed: ['a.ts', 'b.ts'], unpushed: 2, broken: undefined });
    expect(found[3]?.broken).toBe('a lock file is left');
    expect(git.calls).toHaveLength(60);
    expect(git.calls.some((call) => call.args.includes('rev-parse'))).toBe(false);
    expect(new Set(git.calls.map((call) => call.args.join(' ')))).toStrictEqual(
      new Set([
        'config --list --show-scope -z',
        'status --porcelain --ignore-submodules=dirty',
        'rev-list --count HEAD --not --exclude=origin/wip/[0-9]* --remotes',
      ]),
    );
    expect(git.peak()).toBeGreaterThan(1);
    expect(git.peak()).toBeLessThanOrEqual(INSPECT_CONCURRENCY * 2);
  });

  it('[WRS-04] leaves out a worktree that git cannot read', async () => {
    const root = folderOf();
    const good = { path: worktreeFolder(root, 'green-1', false), branch: 'issue-1' };
    const bad = { path: worktreeFolder(root, 'green-2', false), branch: 'issue-2' };
    const git = recorder((call) =>
      call.directory === bad.path ? failed : done(call.args[0] === 'status' ? '' : '0\n'),
    );
    const found = await valueOf(inspectWorktrees([bad, good], git.run));
    expect(found).toBeDefined();
    if (found === undefined) return;
    expect(found.map((worktree) => worktree.path)).toStrictEqual([good.path]);
  });

  it('[WRS-05] reads a repository with the clone first, then the list, the checked remote and the clone state together', async () => {
    const network: Call[] = [];
    const git = recorder((call) => {
      const text = call.args.join(' ');
      if (text.startsWith('rev-parse')) return done('/repo/.git\n');
      if (text.startsWith('worktree list')) {
        return done(
          'worktree /repo\nbranch refs/heads/main\n\nworktree /w/green-1\nbranch refs/heads/issue-1\n',
        );
      }
      if (text.startsWith('config --list')) return done('');
      if (text.startsWith('config --get remote.origin.url')) {
        return done('https://github.com/o/r.git\n');
      }
      if (text.startsWith('status')) return done(' M x.ts\n');
      return done('1\n');
    });
    const runOf: GitRunOf = (_base, _pin, words) => async (directory, args) => {
      network.push({ directory, args: [...args, JSON.stringify(words)] });
      return Promise.resolve(done('abc\trefs/heads/issue-1\nabd\trefs/heads/main\n'));
    };
    const facts = await valueOf(
      repositoryFacts('/w/green-1', git.run, { repository: 'o/r', env: {}, runOf }),
    );
    expect(facts).toBeDefined();
    if (facts === undefined) return;
    expect(facts.clone).toBe('/repo');
    expect(facts.listed).toStrictEqual([
      { path: '/repo', branch: 'main' },
      { path: '/w/green-1', branch: 'issue-1' },
    ]);
    expect(facts.remoteBranches).toStrictEqual(new Set(['issue-1', 'main']));
    expect(facts.mainClone).toMatchObject({ path: '/repo', changed: ['x.ts'], unpushed: 1 });
    expect(network).toStrictEqual([
      {
        directory: '/repo',
        args: ['ls-remote', '--heads', 'https://github.com/o/r.git', '{"protocol":"https"}'],
      },
    ]);
    expect(git.calls[0]?.args[0]).toBe('rev-parse');
    expect(git.calls.some((call) => call.args[0] === 'ls-remote')).toBe(false);
    expect(git.peak()).toBeGreaterThanOrEqual(3);
  });

  it('[WRS-06] starts every source before it waits for any of them', async () => {
    let started = 0;
    const seen: number[] = [];
    function source<A>(value: A): Op<A> {
      return op('source')(async () => {
        started += 1;
        for (let wait = 0; wait < 100 && started < 6; wait += 1) await yieldNow();
        seen.push(started);
        return value;
      });
    }
    const sources: Sources = {
      tracker: source({ claims: undefined, pulls: new Map() }),
      repository: source({
        clone: undefined,
        listed: undefined,
        remoteBranches: undefined,
        mainClone: undefined,
      }),
      processes: source(undefined),
      runs: source({ runs: undefined, links: undefined, source: 'file' }),
      sessions: source(undefined),
      director: source(undefined),
    };
    const facts = await valueOf(readSources(sources));
    expect(facts).toBeDefined();
    if (facts === undefined) return;
    expect(seen).toStrictEqual([6, 6, 6, 6, 6, 6]);
    expect(facts.runs.source).toBe('file');
    expect(facts.tracker.pulls.size).toBe(0);
  });

  it('[WRS-07] [regression] --self reads the git state of one worktree and nothing else', async () => {
    const repository = folderOf();
    const git = (args: readonly string[]): string =>
      execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8' });
    git(['init', '--quiet']);
    git([
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '--allow-empty',
      '-m',
      'x',
      '--quiet',
    ]);
    let reads = 0;
    const environment = {
      env: {
        T3_STATE_FILE: path.join(repository, 'none.sqlite'),
        AGENT_DIRECTOR_HOME: path.join(repository, 'none-director'),
        BE_OTEL_HOME: path.join(repository, 'none'),
      },
      cwd: repository,
      now: NOW,
      read: () => {
        reads += 1;
        return op('read')(async () => Promise.resolve(''));
      },
    };
    const outcome = await valueOf(workerReport(['--self'], environment));
    expect(outcome).toBeDefined();
    if (outcome === undefined) return;
    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.text).toContain('commits not pushed: 1');
    expect(reads).toBe(0);
  }, 60_000);
});
