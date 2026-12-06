import { renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { main, reconcile } from '../pr-size.ts';
import { fixtureGit } from './support/isolated-git.ts';
import type { GitEnvironment } from './support/isolated-git.ts';
import {
  BODY_LINES,
  INDENT_FILES,
  PLAIN,
  QUEUE_PR,
  REINDENTED,
  SAMPLE_EXCEPTION,
  SHORT_SHA,
  TRAILER,
  WRAPPED,
  WRAP_FILES,
  claim,
  cleanEnvironment,
  commit,
  expectFailure,
  expectPass,
  git,
  lines,
  removeTempDirs,
  repository,
  run,
  tempDir,
} from './support/pr-size.ts';
import type { Outcome, Repo } from './support/pr-size.ts';

const NO_CLAIM = 'Formatter-only claim does not hold for';

const QUEUE_REF = `refs/heads/gh-readonly-queue/main/pr-${String(QUEUE_PR)}-${'a'.repeat(40)}`;

function wrappedThenFormatted(): { readonly repo: Repo; readonly formatter: string } {
  const repo = repository(WRAP_FILES);
  commit(repo, { 'src/f.ts': WRAPPED });
  return { repo, formatter: claim(repo, { 'src/f.ts': REINDENTED }) };
}

function expectRefused(outcome: Outcome, sha: string, named: RegExp, counted: number): void {
  expect(outcome.output).toContain(`${NO_CLAIM} ${sha.slice(0, SHORT_SHA)}`);
  expect(outcome.output).toMatch(named);
  expect(outcome.output).toContain(`pr-size: ${String(counted)} added lines`);
  expect(outcome.status, outcome.output).toBe(1);
}

interface Queue {
  readonly clone: Repo;
  readonly base: string;
}

interface QueueOptions {
  readonly message?: string;
  readonly published?: boolean;
}

function queued(change: (source: Repo) => void, options: QueueOptions = {}): Queue {
  const source = repository(WRAP_FILES);
  change(source);
  git(source, 'checkout', '--quiet', 'main');
  git(source, 'checkout', '--quiet', '-b', 'queue');
  const base = commit(source, { 'src/earlier.ts': lines(500, 'earlier') }, 'earlier queue entry');
  git(source, 'merge', '--quiet', '--squash', 'issue-740');
  git(source, 'commit', '--quiet', '--message', options.message ?? 'squash');
  const root = tempDir();
  const env = cleanEnvironment(root);
  const origin = path.join(root, 'origin.git');
  fixtureGit(root, ['init', '--quiet', '--bare', origin], env);
  git(source, 'push', '--quiet', origin, 'main', 'queue');
  if (options.published !== false) {
    git(source, 'push', '--quiet', origin, `issue-740:refs/pull/${String(QUEUE_PR)}/head`);
  }
  const clone: Repo = { cwd: path.join(root, 'clone'), env };
  fixtureGit(root, ['clone', '--quiet', '--branch=queue', origin, clone.cwd], env);
  return { clone, base };
}

function queueVariables(base: string, ref = QUEUE_REF): GitEnvironment {
  return { PR_SIZE_BASE: base, PR_SIZE_QUEUE_REF: ref };
}

function formattedChange(source: Repo): void {
  commit(source, { 'src/f.ts': WRAPPED });
  claim(source, { 'src/f.ts': REINDENTED });
}

afterEach(removeTempDirs);

describe('[pr-size] formatter-only commits', () => {
  it('[PS-15] a holding claim takes the re-indented lines off the total and prints them', () => {
    const { repo, formatter } = wrappedThenFormatted();

    const outcome = run(repo);

    expect(outcome.output).toContain(
      `pr-size: Formatter-only commit ${formatter.slice(0, SHORT_SHA)}`,
    );
    expect(outcome.output).toContain(`: ${String(BODY_LINES)} raw, 0 with -w`);
    expect(outcome.output).toContain(
      `pr-size: Formatter-only credit applied: ${String(BODY_LINES)} lines`,
    );
    expectPass(outcome, 3);
  });

  it('[PS-15] a credit is capped by the whitespace-only part of its own path', () => {
    expect(
      reconcile(new Map([['a.ts', 10]]), new Map([['a.ts', 4]]), new Map([['a.ts', 100]])),
    ).toStrictEqual({ total: 4, applied: 6 });
    expect(reconcile(new Map([['a.ts', 300]]), new Map(), new Map([['a.ts', 300]]))).toStrictEqual({
      total: 0,
      applied: 300,
    });
  });

  it('[PS-15] a credit on a path that the final diff does not have is dropped', () => {
    expect(
      reconcile(new Map([['b.ts', 5]]), new Map([['b.ts', 5]]), new Map([['a.ts', 300]])),
    ).toStrictEqual({ total: 5, applied: 0 });
  });

  const refusedKinds: readonly (readonly [string, RegExp, number])[] = [
    ['adds', /\(src\/added\.ts\)/u, 3],
    ['deletes', /\(src\/gone\.ts\)/u, 0],
    ['renames', /\(src\/(?:gone|moved)\.ts\)/u, 0],
  ];

  for (const [kind, named, count] of refusedKinds) {
    it(`[PS-16] a claimed commit that ${kind} a file is refused and counted raw`, () => {
      const repo = repository({ 'src/gone.ts': lines(3, 'gone') });
      const gone = path.join(repo.cwd, 'src/gone.ts');
      if (kind === 'deletes') rmSync(gone);
      if (kind === 'renames') renameSync(gone, path.join(repo.cwd, 'src/moved.ts'));
      const sha = claim(repo, kind === 'adds' ? { 'src/added.ts': lines(3, 'added') } : {});

      expectRefused(run(repo), sha, named, count);
    });
  }

  it('[PS-16] a claimed file that is not the formatter output of its parent is named', () => {
    const repo = repository({ ...INDENT_FILES, 'src/a.ts': 'export const a={b:1};\n' });
    const sha = claim(repo, {
      'src/a.ts': 'export const a = { b: 1 };\n',
      'src/f.ts': `${PLAIN}export const late = 1;\n`,
    });

    expectRefused(run(repo), sha, /\(src\/f\.ts\)/u, BODY_LINES + 2);
  });

  it('[PS-17] a claimed commit that also changes logic does not hold', () => {
    const repo = repository(WRAP_FILES);
    const sha = claim(repo, { 'src/f.ts': REINDENTED });

    expectRefused(run(repo), sha, /\(src\/f\.ts\)/u, BODY_LINES + 3);
  });

  it('[PS-17] without a trailer a re-indent keeps counting', () => {
    const repo = repository(WRAP_FILES);
    commit(repo, { 'src/f.ts': WRAPPED });
    commit(repo, { 'src/f.ts': REINDENTED });

    const outcome = run(repo);

    expect(outcome.output).not.toContain('Formatter-only commit');
    expectPass(outcome, BODY_LINES + 3);
  });

  it('[PS-17] a formatter that cannot run exits 2', async () => {
    const { repo } = wrappedThenFormatted();
    const missing = path.join(repo.cwd, 'no-formatter');

    await expect(main({ ...repo.env, PR_SIZE_BASE: 'main' }, repo.cwd, [], missing)).resolves.toBe(
      2,
    );
  });

  it('[PS-18] a credit never reaches lines written later in another file', () => {
    const repo = repository(INDENT_FILES);
    claim(repo, { 'src/f.ts': PLAIN });
    rmSync(path.join(repo.cwd, 'src/f.ts'));
    commit(repo, { 'src/b.ts': lines(2001, 'later') });

    const outcome = run(repo);

    expect(outcome.output).toContain(`: ${String(BODY_LINES)} raw, 0 with -w`);
    expectFailure(outcome, 2001);
  });
});

describe('[pr-size] merge queue', () => {
  it('[PS-20] a formatter commit of the pull request head earns its credit on the squash', () => {
    const { clone, base } = queued(formattedChange);

    const outcome = run(clone, queueVariables(base));

    expect(outcome.output).toContain(`Formatter-only credit applied: ${String(BODY_LINES)} lines`);
    expectPass(outcome, 3);
  });

  it('[PS-20] a trailer in the squash message alone is not a claim', () => {
    const { clone, base } = queued(
      (source) => {
        commit(source, { 'src/f.ts': WRAPPED });
        commit(source, { 'src/f.ts': REINDENTED });
      },
      { message: `squash\n\n${TRAILER}` },
    );

    const outcome = run(clone, queueVariables(base));

    expect(outcome.output).not.toContain('Formatter-only commit');
    expect(outcome.output).not.toContain(NO_CLAIM);
    expectPass(outcome, BODY_LINES + 3);
  });

  it('[PS-20] an exception of the queued pull request applies', async () => {
    const { clone, base } = queued((source) => {
      commit(source, { 'src/new.ts': lines(2001, 'queued') });
    });
    const env = { ...clone.env, ...queueVariables(base), GITHUB_REPOSITORY: 'owner/repo' };

    await expect(main(env, clone.cwd, [SAMPLE_EXCEPTION])).resolves.toBe(0);
    await expect(main(env, clone.cwd, [])).resolves.toBe(1);
  });

  it('[PS-20] a malformed queue ref gives the ordinary limit and a raw count', () => {
    const { clone, base } = queued(formattedChange);

    const outcome = run(clone, queueVariables(base, 'refs/heads/gh-readonly-queue/main/pr-7-abc'));

    expect(outcome.output).toContain('pr-size: no PR identity (');
    expect(outcome.output).not.toContain('Formatter-only commit');
    expectPass(outcome, BODY_LINES + 3);
  });

  it('[PS-20] a pull request head that cannot be fetched exits 2', () => {
    const { clone, base } = queued(formattedChange, { published: false });

    const outcome = run(clone, queueVariables(base));

    expect(outcome.output).toContain('pr-size: cannot fetch refs/pull/7/head from origin');
    expect(outcome.status, outcome.output).toBe(2);
  });
});
