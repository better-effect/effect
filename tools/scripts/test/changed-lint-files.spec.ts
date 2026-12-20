import { mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { changedFiles, inScope } from '../changed-lint-files.ts';
import type { ChangedFiles } from '../changed-lint-files.ts';
import {
  callerRepository,
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  repositoryState,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';

const BASE = 'origin/main';
const GIT_TIMEOUT_MS = 240_000;
const BASE_REF = 'refs/remotes/origin/main';
const SOURCE = 'export const answer = 42;\n';
const EDITED = 'export const answer = 43;\n';
const KERNEL = 'packages/kernel/package.json';
const MANIFEST = '{}\n';
const ANSWER = 'packages/a/src/a.ts';
const temporary: string[] = [];

interface Fixture {
  readonly folder: string;
  readonly root: string;
  readonly environment: GitEnvironment;
}

function repository(files: Readonly<Record<string, string>>): Fixture {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'changed-lint-files-')));
  temporary.push(folder);
  const root = path.join(folder, 'repository');
  const environment = isolatedGitEnvironment(path.join(folder, 'home'));
  writeTree(folder, { 'home/.keep': '', 'repository/.gitignore': 'ignored.ts\n' });
  fixtureGit(root, ['init', '--quiet'], environment);
  commitAll(root, files, environment);
  fixtureGit(root, ['update-ref', BASE_REF, 'HEAD'], environment);
  return { folder, root, environment };
}

function listed(result: ChangedFiles): readonly string[] {
  expect(result).toMatchObject({ ok: true });
  return result.ok ? result.files : [];
}

function expectAnswer({ root, environment }: Fixture, enforced: boolean): void {
  expect(changedFiles(root, BASE, environment)).toMatchObject({ ok: true, enforced });
}

function refusal(result: ChangedFiles): string {
  expect(result).toMatchObject({ ok: false });
  return result.ok ? '' : result.reason;
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[changed-lint-files] the files a change touches', () => {
  it('[CLF-1] sources, tests, test helpers and tool scripts are in scope', () => {
    const files = [
      'packages/a/src/x.ts',
      'packages/a/test/x.spec.ts',
      'packages/a/test/support/y.ts',
      'tools/scripts/z.ts',
      'tools/scripts/test/z.spec.ts',
    ];
    expect(files.filter(inScope)).toStrictEqual(files);
  });

  it('[CLF-2] config files, other tool folders, other file kinds and fixture data are out of scope', () => {
    const files = [
      'packages/a/rslib.config.ts',
      'packages/a/README.md',
      'packages/a/src/x.tsx',
      'packages/a/src/x.json',
      'tools/lint-local/x.ts',
      'tools/rstest.config.ts',
      'eslint.config.ts',
      'docs/x.ts',
      'packages/a/src/fixtures/x.ts',
      'packages/a/test/fixtures/deep/y.ts',
      'tools/scripts/test/fixtures/z.ts',
      'apps/website/astro.config.ts',
      'apps/website/.astro/types.d.ts',
    ];
    expect(files.filter(inScope)).toStrictEqual([]);
  });

  it('[CLF-10] sources, tests and test helpers of a tool package are in scope, its config and fixtures are not', () => {
    const inside = [
      'packages/tools/a/src/x.ts',
      'packages/tools/a/src/airlocks/b.ts',
      'packages/tools/a/test/x.spec.ts',
      'packages/tools/a/test/support/y.ts',
    ];
    const outside = [
      'packages/tools/a/rslib.config.ts',
      'packages/tools/a/README.md',
      'packages/tools/a/src/fixtures/x.ts',
    ];
    expect(inside.filter(inScope)).toStrictEqual(inside);
    expect(outside.filter(inScope)).toStrictEqual([]);
  });

  it('[CLF-12] sources of an AI SDLC tool package and the AI SDLC tool tests under ze-factory/legacy are in scope, their config is not, and the old place is no longer a source', () => {
    const inside = [
      'ze-factory/legacy/pick/src/x.ts',
      'ze-factory/legacy/pick/src/airlocks/b.ts',
      'ze-factory/legacy/test/x.spec.ts',
      'ze-factory/legacy/test/support/y.ts',
    ];
    const outside = [
      'ze-factory/legacy/rstest.config.ts',
      'ze-factory/legacy/pick/project.json',
      'ze-factory/legacy/test/fixtures/x.ts',
      'packages/ai-sdlc/tools/pick/src/x.ts',
    ];
    expect(inside.filter(inScope)).toStrictEqual(inside);
    expect(outside.filter(inScope)).toStrictEqual([]);
  });

  it('[CLF-13] sources and tests of a ze-factory package and the legacy tests are in scope, their config, manifests, fixtures and a third level are not', () => {
    const inside = [
      'ze-factory/legacy/agent-director/src/x.ts',
      'ze-factory/legacy/test/x.spec.ts',
      'ze-factory/legacy/test/support/y.ts',
      'ze-factory/contracts/model/test/x.spec.ts',
      'ze-factory/contracts/model/src/airlocks/b.ts',
    ];
    const outside = [
      'ze-factory/legacy/rstest.config.ts',
      'ze-factory/contracts/model/project.json',
      'ze-factory/README.md',
      'ze-factory/legacy/test/fixtures/x.ts',
      'ze-factory/a/b/c/src/x.ts',
      'ze-factory/x.ts',
    ];
    expect(inside.filter(inScope)).toStrictEqual(inside);
    expect(outside.filter(inScope)).toStrictEqual([]);
  });

  it('[CLF-11] sources and tests of an app are in scope', () => {
    const files = ['apps/website/src/x.ts', 'apps/website/test/x.spec.ts'];
    expect(files.filter(inScope)).toEqual(files);
  });

  it(
    '[CLF-3] committed, uncommitted and untracked changes are listed once and sorted',
    () => {
      const { root, environment } = repository({
        'packages/a/src/c.ts': SOURCE,
        'packages/a/src/e.ts': SOURCE,
        'packages/a/src/same.ts': SOURCE,
      });
      commitAll(
        root,
        { 'packages/a/src/c.ts': EDITED, 'packages/a/src/d.ts': SOURCE },
        environment,
      );
      writeTree(root, {
        'packages/a/src/d.ts': EDITED,
        'packages/a/src/e.ts': EDITED,
        'packages/a/src/b.ts': SOURCE,
        'packages/a/src/ignored.ts': SOURCE,
        'docs/note.md': 'note\n',
      });
      writeTree(root, { 'packages/a/src/a.ts': SOURCE });
      fixtureGit(root, ['add', 'packages/a/src/a.ts'], environment);
      expect(listed(changedFiles(root, BASE, environment))).toStrictEqual([
        'packages/a/src/a.ts',
        'packages/a/src/b.ts',
        'packages/a/src/c.ts',
        'packages/a/src/d.ts',
        'packages/a/src/e.ts',
      ]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[CLF-4] a deleted file is left out and a renamed file is listed at its new path',
    () => {
      const { root, environment } = repository({
        'packages/a/src/gone.ts': SOURCE,
        'packages/a/src/before.ts': EDITED,
      });
      rmSync(path.join(root, 'packages/a/src/gone.ts'));
      renameSync(
        path.join(root, 'packages/a/src/before.ts'),
        path.join(root, 'packages/a/src/after.ts'),
      );
      commitAll(root, {}, environment);
      expect(listed(changedFiles(root, BASE, environment))).toStrictEqual([
        'packages/a/src/after.ts',
      ]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[CLF-5] a missing base ref and an unrelated history are refused with the ref named',
    () => {
      const { root, environment } = repository({ 'packages/a/src/a.ts': SOURCE });
      expect(refusal(changedFiles(root, 'origin/absent', environment))).toContain(
        'no merge base of origin/absent and HEAD',
      );
      fixtureGit(root, ['checkout', '--quiet', '--orphan', 'unrelated'], environment);
      commitAll(root, { 'packages/a/src/b.ts': SOURCE }, environment);
      expect(refusal(changedFiles(root, BASE, environment))).toContain(
        `no merge base of ${BASE} and HEAD`,
      );
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[CLF-6] commits that reached the base after the fork do not count',
    () => {
      const { root, environment } = repository({ 'packages/a/src/a.ts': SOURCE });
      fixtureGit(root, ['checkout', '--quiet', '-b', 'work'], environment);
      fixtureGit(root, ['checkout', '--quiet', '-b', 'later'], environment);
      commitAll(root, { 'packages/a/src/theirs.ts': SOURCE }, environment);
      fixtureGit(root, ['update-ref', BASE_REF, 'HEAD'], environment);
      fixtureGit(root, ['checkout', '--quiet', 'work'], environment);
      commitAll(root, { 'packages/a/src/mine.ts': SOURCE }, environment);
      expect(listed(changedFiles(root, BASE, environment))).toStrictEqual([
        'packages/a/src/mine.ts',
      ]);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[CLF-7] inherited git variables of another repository are ignored and that repository stays as it was',
    () => {
      const { folder, root, environment } = repository({ 'packages/a/src/a.ts': SOURCE });
      commitAll(root, { 'packages/a/src/a.ts': EDITED }, environment);
      const caller = path.join(folder, 'caller');
      const inherited = callerRepository(caller, environment);
      const before = repositoryState(caller, environment);
      expect(listed(changedFiles(root, BASE, inherited))).toStrictEqual(['packages/a/src/a.ts']);
      expect(repositoryState(caller, environment)).toStrictEqual(before);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[CLF-8] the gate is enforced exactly when the merge base holds the kernel manifest',
    () => {
      const without = repository({ [ANSWER]: SOURCE });
      commitAll(without.root, { [ANSWER]: EDITED }, without.environment);
      expect(changedFiles(without.root, BASE, without.environment)).toMatchObject({
        ok: true,
        enforced: false,
        files: [ANSWER],
      });
      const held = repository({ [KERNEL]: MANIFEST, [ANSWER]: SOURCE });
      commitAll(held.root, { [ANSWER]: EDITED }, held.environment);
      expect(changedFiles(held.root, BASE, held.environment)).toMatchObject({
        ok: true,
        enforced: true,
        files: [ANSWER],
      });
      rmSync(path.join(held.root, KERNEL));
      commitAll(held.root, {}, held.environment);
      expectAnswer(held, true);
    },
    GIT_TIMEOUT_MS,
  );

  it(
    '[CLF-9] a manifest that only the change or a later base commit holds does not enforce',
    () => {
      const own = repository({ [ANSWER]: SOURCE });
      writeTree(own.root, { [KERNEL]: MANIFEST });
      expectAnswer(own, false);
      fixtureGit(own.root, ['add', KERNEL], own.environment);
      expectAnswer(own, false);
      commitAll(own.root, {}, own.environment);
      expectAnswer(own, false);
      const later = repository({ [ANSWER]: SOURCE });
      fixtureGit(later.root, ['checkout', '--quiet', '-b', 'work'], later.environment);
      fixtureGit(later.root, ['checkout', '--quiet', '-b', 'later'], later.environment);
      commitAll(later.root, { [KERNEL]: MANIFEST }, later.environment);
      fixtureGit(later.root, ['update-ref', BASE_REF, 'HEAD'], later.environment);
      fixtureGit(later.root, ['checkout', '--quiet', 'work'], later.environment);
      commitAll(later.root, { [ANSWER]: EDITED }, later.environment);
      expectAnswer(later, false);
    },
    GIT_TIMEOUT_MS,
  );
});
