import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { GitPort } from '@better-effect/zf-ports';
import { configFindingsOf } from '../src/git-hardened.ts';
import { gitPort } from '../src/index.ts';
import {
  LAB_TEST_MS,
  commit,
  dropLab,
  makeLab,
  markersOf,
  realExec,
  repo,
  script,
  sh,
} from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

interface World {
  readonly main: string;
  readonly wt: string;
  readonly git: GitPort;
}

function build(lab: Lab): World {
  const main = repo(lab, 'main');
  commit(lab, main, 'f.txt', 'one\n', 'first');
  const wt = path.join(lab.root, 'wt');
  sh(lab, main, 'worktree', 'add', '-q', '--detach', wt, 'HEAD');
  const git = gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env });
  return { main, wt, git };
}

function refusal(result: {
  readonly kind: string;
  readonly error?: { readonly message: string };
}): string {
  return result.kind === 'failure' ? (result.error?.message ?? '') : result.kind;
}

describe('git config check: unit tests generated from this BDD description: Given a repository whose local or worktree git config a model could have written, When the runner runs a call that can start a driver or a transport, Then a key that can run code or change the transport fails the call with git-config-refused, the scope and the key, and no value (ZGC-02 to ZGC-05, ZGC-07), the keys of the owner and the global keys give no finding (ZGC-01, ZGC-06)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGC-01] the keys of the owner clone give no finding (valid)',
    async () => {
      const world = build(lab);
      sh(lab, world.main, 'config', 'core.hookspath', '.husky/_');
      sh(lab, world.main, 'config', 'remote.origin.url', 'git@github.com:o/r.git');
      sh(lab, world.main, 'config', 'branch.main.remote', 'origin');
      sh(lab, world.main, 'config', 'fetch.prune', 'true');
      const found = await run(world.git.configFindings(world.wt));
      expect(found.kind === 'ok' ? found.value : found.kind).toStrictEqual([]);
      const status = await run(world.git.status(world.wt));
      expect(status.kind).toBe('ok');
    },
    LAB_TEST_MS,
  );

  it(
    'pins historical snapshots and refuses a local checkout filter before archiving',
    async () => {
      const { git, main } = build(lab);
      const target = path.join(lab.root, 'snapshot.tar');
      const revision = sh(lab, main, 'rev-parse', 'HEAD').trim();
      expect((await run(git.archiveSnapshot(revision, target))).kind).toBe('ok');
      sh(lab, main, 'config', 'filter.local.smudge', 'untrusted');
      expect(refusal(await run(git.archiveSnapshot(revision, target)))).toContain(
        'filter.local.smudge',
      );
    },
    LAB_TEST_MS,
  );

  const CASES: readonly (readonly [string, string])[] = [
    ['filter.x.clean', 'program'],
    ['filter.x.smudge', 'program'],
    ['filter.x.process', 'program'],
    ['diff.external', 'program'],
    ['diff.x.command', 'program'],
    ['diff.x.textconv', 'program'],
    ['merge.x.driver', 'program'],
    ['credential.helper', 'program'],
    ['credential.https://github.com.helper', 'program'],
    ['url.x.insteadOf', 'https://example.test/'],
    ['url.x.pushInsteadOf', 'https://example.test/'],
    ['http.proxy', 'http://proxy.test'],
    ['http.https://github.com/.proxy', 'http://proxy.test'],
    ['http.extraheader', 'X: y'],
    ['http.sslverify', 'false'],
    ['include.path', '../extra'],
    ['includeIf.gitdir:/x.path', '../extra'],
    ['core.askPass', 'program'],
    ['core.gitProxy', 'program'],
  ];

  for (const [index, [key, value]] of CASES.entries()) {
    it(
      `[ZGC-02-${String(index + 1)}] a local ${key} fails status with git-config-refused and runs nothing (invalid)`,
      async () => {
        const world = build(lab);
        const marker = script(lab, 'program');
        writeFileSync(path.join(lab.root, 'extra'), '');
        sh(lab, world.main, 'config', key, value === 'program' ? marker : value);
        const result = await run(world.git.status(world.wt));
        const text = refusal(
          result.kind === 'failure'
            ? { kind: 'failure', error: result.error }
            : { kind: result.kind },
        );
        const named = key
          .replace(/^([^.]+)\./u, (head) => head.toLowerCase())
          .replace(/\.([^.]+)$/u, (tail) => tail.toLowerCase());
        expect(text).toBe(`git-config-refused: main-clone: ${named}`);
        expect(text).not.toContain(marker);
        expect(markersOf(lab)).toStrictEqual([]);
      },
      LAB_TEST_MS,
    );
  }

  it(
    '[ZGC-03] a key in config.worktree is found with the scope worktree (invalid)',
    async () => {
      const world = build(lab);
      sh(lab, world.main, 'config', 'extensions.worktreeConfig', 'true');
      sh(lab, world.wt, 'config', '--worktree', 'filter.x.clean', 'program');
      const found = await run(world.git.configFindings(world.wt));
      expect(found.kind === 'ok' ? found.value : found.kind).toStrictEqual([
        { scope: 'worktree', key: 'filter.x.clean' },
      ]);
      const status = await run(world.git.status(world.wt));
      expect(status.kind === 'failure' ? status.error.message : status.kind).toBe(
        `git-config-refused: worktree filter.x.clean in ${world.wt}`,
      );
      const other = await run(world.git.status(world.main));
      expect(other.kind).toBe('ok');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGC-04] a key that only an included file sets is found as local, next to include.path (invalid)',
    async () => {
      const world = build(lab);
      const extra = path.join(lab.root, 'extra.conf');
      writeFileSync(extra, '[filter "y"]\n\tclean = program\n');
      sh(lab, world.main, 'config', 'include.path', extra);
      const found = await run(world.git.configFindings(world.wt));
      expect(found.kind === 'ok' ? found.value : found.kind).toStrictEqual([
        { scope: 'local', key: 'filter.y.clean' },
        { scope: 'local', key: 'include.path' },
      ]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGC-05] a value with a line break and a subsection with a blank parse right, and the message holds no value (exceptional)',
    async () => {
      const world = build(lab);
      sh(lab, world.main, 'config', 'filter.a b.clean', 'secret-line-1\nsecret-line-2');
      const found = await run(world.git.configFindings(world.wt));
      expect(found.kind === 'ok' ? found.value : found.kind).toStrictEqual([
        { scope: 'local', key: 'filter.a b.clean' },
      ]);
      const status = await run(world.git.status(world.wt));
      const text = status.kind === 'failure' ? status.error.message : status.kind;
      expect(text).toBe('git-config-refused: main-clone: filter.a b.clean');
      expect(text).not.toContain('secret');
    },
    LAB_TEST_MS,
  );

  it('[ZGC-05b] a listing with a key that has no value and an odd tail parses without a throw (exceptional)', () => {
    expect(
      configFindingsOf(
        'local\0core.bare\nfalse\0local\0filter.x.clean\0global\0credential.helper\nx\0local',
      ),
    ).toStrictEqual([{ scope: 'local', key: 'filter.x.clean' }]);
    expect(configFindingsOf('')).toStrictEqual([]);
  });

  it(
    '[ZGC-06] a global credential helper of the home folder gives no finding (valid)',
    async () => {
      const world = build(lab);
      writeFileSync(path.join(lab.home, '.gitconfig'), '[credential]\n\thelper = program\n');
      const found = await run(world.git.configFindings(world.wt));
      expect(found.kind === 'ok' ? found.value : found.kind).toStrictEqual([]);
      expect((await run(world.git.status(world.wt))).kind).toBe('ok');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGC-07] info/attributes that names a filter is refused when the local config defines the filter, and runs nothing when it does not (invalid, valid)',
    async () => {
      const world = build(lab);
      const marker = script(lab, 'filter', 'cat');
      mkdirSync(path.join(world.main, '.git', 'info'), { recursive: true });
      writeFileSync(path.join(world.main, '.git', 'info', 'attributes'), '*.txt filter=x\n');
      writeFileSync(path.join(world.wt, 'f.txt'), 'changed\n');
      const clean = await run(world.git.diffWorking(world.wt));
      expect(clean.kind).toBe('ok');
      expect(markersOf(lab)).toStrictEqual([]);
      sh(lab, world.main, 'config', 'filter.x.clean', marker);
      const refused = await run(world.git.diffWorking(world.wt));
      expect(refused.kind === 'failure' ? refused.error.message : refused.kind).toBe(
        'git-config-refused: main-clone: filter.x.clean',
      );
      expect(markersOf(lab)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );
});
