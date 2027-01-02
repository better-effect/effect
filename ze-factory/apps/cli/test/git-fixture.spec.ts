import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import type { Environment } from '@better-effect/zf-model';
import { GIT_ENVIRONMENT, gitEnvironmentOf, gitOutput } from './support/git-fixture.ts';

const TIME_LIMIT_MS = 60_000;
const SPREAD_OF_ENVIRONMENT: Readonly<RegExp> = Object.freeze(/(?<!['"`])\.\.\.process\.env/u);

function stateOf(environment: Environment, folder: string): readonly string[] {
  return [
    gitOutput(environment, folder, 'for-each-ref'),
    gitOutput(environment, folder, 'ls-files', '-s'),
    gitOutput(environment, folder, 'status', '--porcelain'),
    readFileSync(path.join(folder, '.git', 'config'), 'utf8'),
  ];
}

function sourcesIn(folder: string): readonly string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => file.split(path.sep).join('/'))
    .toSorted();
}

describe('the git fixture of the runner specs: unit tests generated from this BDD description: Given a caller whose environment names its own repository with GIT variables, When a spec builds its git environment from it and runs git in another folder, Then the repository of the caller does not change (GFX-01), only the GIT variables of the fixture remain (GFX-02), and no spec file that names git copies the whole environment of the process (GFX-03)', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it(
    '[GFX-01] init, add and commit work in the folder of the spec and leave the repository that the inherited variables name as it was (invalid)',
    () => {
      const root = mkdtempSync(path.join(tmpdir(), 'ad-git-fixture-'));
      roots.push(root);
      const caller = path.join(root, 'caller');
      const own = path.join(root, 'own');
      mkdirSync(caller);
      mkdirSync(own);
      const clean = { PATH: process.env['PATH'] };
      const identity = ['-c', 'user.name=Own', '-c', 'user.email=own@example.test'];
      gitOutput(clean, caller, 'init', '-q', '-b', 'main');
      writeFileSync(path.join(caller, 'caller.txt'), 'caller\n');
      gitOutput(clean, caller, 'add', 'caller.txt');
      gitOutput(clean, caller, ...identity, 'commit', '-q', '-m', 'caller');
      writeFileSync(path.join(caller, 'untracked.txt'), 'untracked\n');
      const before = stateOf(clean, caller);

      const environment = gitEnvironmentOf({
        ...clean,
        GIT_DIR: path.join(caller, '.git'),
        GIT_WORK_TREE: caller,
        GIT_INDEX_FILE: path.join(caller, '.git', 'index'),
      });
      gitOutput(environment, own, 'init', '-q', '-b', 'main');
      writeFileSync(path.join(own, 'own.txt'), 'own\n');
      gitOutput(environment, own, 'add', '--all');
      gitOutput(environment, own, ...identity, 'commit', '-q', '-m', 'own');

      expect(stateOf(clean, caller)).toStrictEqual(before);
      expect(gitOutput(environment, own, 'ls-files')).toBe('own.txt\n');
    },
    TIME_LIMIT_MS,
  );

  it('[GFX-02] the environment drops each inherited GIT name, keeps the other names and sets only its own GIT names (valid)', () => {
    expect(
      gitEnvironmentOf({
        PATH: '/usr/bin',
        GIT_DIR: '/caller/.git',
        GIT_WORK_TREE: '/caller',
        GIT_INDEX_FILE: '/caller/.git/index',
        GIT_COMMON_DIR: '/caller/common',
        GIT_OBJECT_DIRECTORY: '/caller/objects',
        GIT_AUTHOR_NAME: 'Caller',
        GIT_CONFIG_GLOBAL: '/caller/config',
      }),
    ).toStrictEqual({
      PATH: '/usr/bin',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
    });
    expect(
      Object.keys(GIT_ENVIRONMENT)
        .filter((name) => name.startsWith('GIT_'))
        .toSorted(),
    ).toStrictEqual([
      'GIT_AUTHOR_EMAIL',
      'GIT_AUTHOR_NAME',
      'GIT_COMMITTER_EMAIL',
      'GIT_COMMITTER_NAME',
      'GIT_CONFIG_GLOBAL',
      'GIT_CONFIG_SYSTEM',
    ]);
  });

  it('[GFX-03] no file of the test folder that names git spreads the environment of the process (invalid)', () => {
    const sources = sourcesIn(import.meta.dirname);
    expect(sources).toContain('git-fixture.spec.ts');
    const offenders = sources.filter((file) => {
      const text = readFileSync(path.join(import.meta.dirname, file), 'utf8');
      return text.includes('git') && SPREAD_OF_ENVIRONMENT.test(text);
    });
    expect(offenders).toStrictEqual([]);
  });
});
