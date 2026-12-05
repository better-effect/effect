import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import { countAddedLines, evaluate, main, prIdentity, reconcile } from '../pr-size.ts';
import type { PrSizeEnvironment } from '../pr-size.ts';
import { SIZE_EXCEPTIONS } from '../size-exceptions.ts';
import type { SizeException } from '../size-exceptions.ts';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from './support/isolated-git.ts';
import type { GitEnvironment } from './support/isolated-git.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const SCRIPT = path.join(REPO_ROOT, 'tools/scripts/pr-size.ts');
const REPOSITORY = 'better-effect/effect';
const CALLER_VARIABLES: readonly string[] = [
  'PR_SIZE_BASE',
  'PR_SIZE_QUEUE_REF',
  'PR_NUMBER',
  'PR_BODY',
  'GITHUB_REPOSITORY',
  'GITHUB_ACTIONS',
  'GITHUB_HEAD_REF',
  'GITHUB_REF',
  'GITHUB_REF_NAME',
];
const PASS_TAIL = '(limit 2000, warn above 1000)';
const WARNING = 'added lines is above 1000; aim to split';
const FAILURE = 'added lines is above the limit of';
const NO_CLAIM = 'Formatter-only claim does not hold for';
const TRAILER = 'Formatter-only: true';
const BODY_LINES = 300;
const SHORT_SHA = 7;
const FORMATTER_CONFIG = '{ "singleQuote": true }\n';
const QUEUE_PR = 7;
const QUEUE_REF = `refs/heads/gh-readonly-queue/main/pr-${String(QUEUE_PR)}-${'a'.repeat(40)}`;
const SAMPLE_EXCEPTION: SizeException = {
  repository: 'owner/repo',
  pr: QUEUE_PR,
  issue: 4321,
  limit: 3000,
  decision: 'DL-999',
  reason: 'sample',
};

type Files = Readonly<Record<string, string>>;

interface Repo {
  readonly cwd: string;
  readonly env: GitEnvironment;
}

interface Outcome {
  readonly status: number | null;
  readonly stdout: string;
  readonly output: string;
}

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'pr-size-'));
  tempDirs.push(dir);
  return dir;
}

function cleanEnvironment(home: string): GitEnvironment {
  return Object.fromEntries(
    Object.entries(isolatedGitEnvironment(home)).filter(
      ([name]) => !CALLER_VARIABLES.includes(name),
    ),
  );
}

function lines(count: number, label: string): string {
  return Array.from(
    { length: count },
    (_, index) => `export const ${label}${String(index)} = ${String(index)};\n`,
  ).join('');
}

function git(repo: Repo, ...args: readonly string[]): string {
  return fixtureGit(repo.cwd, args, repo.env).trim();
}

function commit(repo: Repo, files: Files = {}, message = 'change'): string {
  writeTree(repo.cwd, files);
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '--allow-empty', '--message', message);
  return git(repo, 'rev-parse', 'HEAD');
}

function claim(repo: Repo, files: Files = {}): string {
  return commit(repo, files, `style: format\n\n${TRAILER}`);
}

function repository(base: Files = {}): Repo {
  const root = tempDir();
  const repo: Repo = { cwd: path.join(root, 'repo'), env: cleanEnvironment(root) };
  writeTree(repo.cwd, { 'README.md': 'fixture\n', ...base });
  git(repo, 'init', '--quiet');
  commitAll(repo.cwd, {}, repo.env);
  git(repo, 'checkout', '--quiet', '-b', 'issue-740');
  return repo;
}

function run(repo: Repo, variables: GitEnvironment = {}): Outcome {
  const result = spawnSync(execPath, [SCRIPT], {
    cwd: repo.cwd,
    env: { ...repo.env, PR_SIZE_BASE: 'main', ...variables },
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout,
    output: `${result.stdout}${result.stderr}`,
  };
}

function expectPass(outcome: Outcome, added: number): void {
  expect(outcome.output).toContain(`pr-size: ${String(added)} added lines ${PASS_TAIL}`);
  expect(outcome.output).not.toContain(WARNING);
  expect(outcome.status, outcome.output).toBe(0);
}

function expectWarning(outcome: Outcome, added: number): void {
  expect(outcome.output).toContain(`pr-size: ${String(added)} ${WARNING} (limit 2000)`);
  expect(outcome.status, outcome.output).toBe(0);
}

function expectFailure(outcome: Outcome, added: number): void {
  expect(outcome.output).toContain(`pr-size: ${String(added)} ${FAILURE} 2000;`);
  expect(outcome.status, outcome.output).toBe(1);
}

function added(count: number, file = 'src/new.ts'): Repo {
  const repo = repository();
  commit(repo, { [file]: lines(count, 'added') });
  return repo;
}

function block(signature: string, opening: readonly string[], indent: string): string {
  const body = Array.from({ length: BODY_LINES }, (_, index) => `${indent}step(${String(index)});`);
  const closing = opening.length === 0 ? [] : ['  }'];
  return [signature, ...opening, ...body, ...closing, "  step('end');", '}', ''].join('\n');
}

const PLAIN = block('export function f(): void {', [], '  ');
const WRAPPED = block('export function f(flag: boolean): void {', ['  if (flag) {'], '  ');
const REINDENTED = block('export function f(flag: boolean): void {', ['  if (flag) {'], '    ');
const UNFORMATTED = block('export function f(): void {', [], '');
const WRAP_FILES: Files = { '.oxfmtrc.json': FORMATTER_CONFIG, 'src/f.ts': PLAIN };
const INDENT_FILES: Files = { '.oxfmtrc.json': FORMATTER_CONFIG, 'src/f.ts': UNFORMATTED };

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

describe('[pr-size] added lines', () => {
  it('[PS-01] more deletions than additions passes with the warning', () => {
    const repo = repository({ 'src/old.ts': lines(3000, 'old') });
    rmSync(path.join(repo.cwd, 'src/old.ts'));
    commit(repo, { 'src/new.ts': lines(1500, 'fresh') });

    expectWarning(run(repo), 1500);
  });

  it('[PS-02] 2001 added lines fail and name the count, the limit and the exception route', () => {
    const outcome = run(added(2001));

    expect(outcome.output).toContain(
      'pr-size: 2001 added lines is above the limit of 2000; split the PR (docs/process.md row I07) or ask the owner for an entry in tools/scripts/size-exceptions.ts',
    );
    expect(outcome.status, outcome.output).toBe(1);
  });

  it('[PS-03] 1000 added lines pass without a warning', () => {
    expectPass(run(added(1000)), 1000);
  });

  it('[PS-03] 2000 added lines pass with the warning', () => {
    expectWarning(run(added(2000)), 2000);
  });

  it('[PS-04] a pull request that only deletes passes without a warning', () => {
    const repo = repository({ 'src/old.ts': lines(2500, 'old') });
    rmSync(path.join(repo.cwd, 'src/old.ts'));
    commit(repo);

    expectPass(run(repo), 0);
  });

  it('[PS-05] a binary file and a pure rename count 0, and an unusual path is one path', () => {
    const repo = repository({ 'src/old.ts': lines(40, 'moved') });
    renameSync(path.join(repo.cwd, 'src/old.ts'), path.join(repo.cwd, 'src/renamed.ts'));
    commit(repo, {
      'src/blob.bin': `\u0000\n${lines(50, 'blob')}`,
      'src/a b → ü.ts': lines(3, 'odd'),
    });

    expectPass(run(repo), 3);
  });

  it('[PS-05] the numstat reader keys each record by its whole path, a rename by the new one', () => {
    const numstat = [
      '3\t0\tsrc/a b → ü.ts\u0000',
      '2\t1\t\u0000src/old name.ts\u0000src/new → name.ts\u0000',
      '-\t-\tsrc/blob.bin\u0000',
    ].join('');

    const counted = countAddedLines(numstat, new Set());

    expect(counted.get('src/a b → ü.ts')).toBe(3);
    expect(counted.get('src/new → name.ts')).toBe(2);
    expect(counted.get('src/blob.bin')).toBe(0);
    expect(counted.has('src/old name.ts')).toBe(false);
  });

  it('[PS-13] the numstat reader ignores blank input and a record that is not numstat', () => {
    expect(countAddedLines('', new Set()).size).toBe(0);

    const counted = countAddedLines(
      'not a record\u00004\t0\tsrc/a.ts\u00009\t0\tgen/a.ts\u0000',
      new Set(['gen/a.ts']),
    );

    expect([...counted]).toStrictEqual([['src/a.ts', 4]]);
  });
});

describe('[pr-size] spec files are not counted', () => {
  const NOTICE = 'pr-size: .spec.ts files not counted:';

  function notice(count: number): string {
    return `${NOTICE} ${String(count)} added lines`;
  }

  it('[PS-23] a branch with most of its added lines in spec files passes on the rest', () => {
    const repo = repository();
    commit(repo, {
      'src/new.ts': lines(600, 'kept'),
      'src/a.spec.ts': lines(1000, 'first'),
      'test/b.spec.ts': lines(900, 'second'),
    });

    const outcome = run(repo);

    expectPass(outcome, 600);
    expect(outcome.output).toContain(notice(1900));
  });

  it('[PS-24] lines outside spec files still fail above the limit however many spec lines there are', () => {
    const repo = repository();
    commit(repo, { 'src/new.ts': lines(2001, 'kept'), 'src/big.spec.ts': lines(1500, 'spec') });

    const outcome = run(repo);

    expectFailure(outcome, 2001);
    expect(outcome.output).toContain(notice(1500));
  });

  it('[PS-24] lines outside spec files still warn above 1000 however many spec lines there are', () => {
    const repo = repository();
    commit(repo, { 'src/new.ts': lines(1001, 'kept'), 'src/big.spec.ts': lines(1500, 'spec') });

    expectWarning(run(repo), 1001);
  });

  it('[PS-25] [regression] only a path ending in .spec.ts is left out; other test paths count', () => {
    const repo = repository();
    commit(repo, {
      'test/util.ts': lines(500, 'util'),
      'src/typetest.ts': lines(500, 'types'),
      'fixtures/data.ts': lines(500, 'data'),
      'src/spec.ts': lines(500, 'bare'),
      'src/a.spec.tsx': lines(500, 'tsx'),
    });

    const outcome = run(repo);

    expectFailure(outcome, 2500);
    expect(outcome.output).not.toContain(NOTICE);
  });

  it('[PS-26] a rename into a spec file adds nothing and a rename out of one counts its edits', () => {
    const repo = repository({
      'src/a.ts': lines(2000, 'inward'),
      'src/b.spec.ts': lines(3000, 'outward'),
    });
    rmSync(path.join(repo.cwd, 'src/a.ts'));
    rmSync(path.join(repo.cwd, 'src/b.spec.ts'));
    commit(repo, {
      'src/a.spec.ts': `${lines(2000, 'inward')}${lines(1500, 'more')}`,
      'src/b.ts': `${lines(3000, 'outward')}${lines(100, 'extra')}`,
    });

    const outcome = run(repo);

    expectPass(outcome, 100);
    expect(outcome.output).toContain(notice(1500));
  });

  it('[PS-27] a generated path is in neither count, and the notice names only counted spec lines', () => {
    const repo = repository({ '.gitattributes': 'gen/** linguist-generated=true\n' });
    commit(repo, {
      'gen/big.ts': lines(2500, 'generated'),
      'gen/big.spec.ts': lines(400, 'generated-spec'),
      'src/new.ts': lines(500, 'kept'),
      'src/new.spec.ts': lines(700, 'spec'),
    });

    const outcome = run(repo);

    expectPass(outcome, 500);
    expect(outcome.output).toContain(notice(700));
  });

  it('[PS-28] the notice comes before the verdict line and is printed once', () => {
    const repo = repository();
    commit(repo, { 'src/new.ts': lines(3, 'kept'), 'src/new.spec.ts': lines(4, 'spec') });

    const printed = run(repo).stdout.split('\n');

    expect(printed.filter((line) => line.startsWith(NOTICE))).toStrictEqual([notice(4)]);
    expect(printed.indexOf(notice(4))).toBeLessThan(
      printed.findIndex((line) => line.startsWith('pr-size: 3 added lines')),
    );
  });

  it('[PS-28] [regression] no notice is printed when no spec lines were left out', () => {
    const outcome = run(added(5));

    expectPass(outcome, 5);
    expect(outcome.output).not.toContain('not counted');
  });

  it('[PS-29] a formatter-only claim credits the non-spec file only', () => {
    const repo = repository({ ...WRAP_FILES, 'src/f.spec.ts': PLAIN });
    commit(repo, { 'src/f.ts': WRAPPED, 'src/f.spec.ts': WRAPPED });
    const formatter = claim(repo, { 'src/f.ts': REINDENTED, 'src/f.spec.ts': REINDENTED });

    const outcome = run(repo);

    expect(outcome.output).toContain(
      `pr-size: Formatter-only commit ${formatter.slice(0, SHORT_SHA)}: ${String(BODY_LINES)} raw, 0 with -w`,
    );
    expect(outcome.output).toContain(
      `pr-size: Formatter-only credit applied: ${String(BODY_LINES)} lines`,
    );
    expect(outcome.output).toContain(notice(BODY_LINES + 3));
    expectPass(outcome, 3);
  });

  it('[PS-30] the numstat reader leaves out a spec path, also as the new path of a rename', () => {
    const numstat = [
      '4\t0\tsrc/a.spec.ts\u0000',
      '5\t0\tsrc/b.ts\u0000',
      '2\t1\t\u0000src/old.ts\u0000src/c.spec.ts\u0000',
      '1\t0\tsrc/d.spec.ts.bak\u0000',
      '3\t0\t\u0000src/e.spec.ts\u0000src/e.ts\u0000',
    ].join('');

    const counted = countAddedLines(numstat, new Set());

    expect([...counted]).toStrictEqual([
      ['src/b.ts', 5],
      ['src/d.spec.ts.bak', 1],
      ['src/e.ts', 3],
    ]);
  });
});

describe('[pr-size] base and history', () => {
  it('[PS-06] a base that does not exist exits 2 and says to fetch the full history', () => {
    const outcome = run(added(1), { PR_SIZE_BASE: 'nowhere' });

    expect(outcome.output).toContain(
      'no merge base with nowhere; fetch the full history (fetch-depth: 0)',
    );
    expect(outcome.status, outcome.output).toBe(2);
  });

  it('[PS-06] without a configured base the check uses origin/main and never passes silently', () => {
    const outcome = run(added(1), { PR_SIZE_BASE: undefined });

    expect(outcome.output).toContain('no merge base with origin/main;');
    expect(outcome.status, outcome.output).toBe(2);
  });

  it('[PS-06] a shallow clone has no merge base and exits 2', () => {
    const source = added(1);
    git(source, 'checkout', '--quiet', 'main');
    commit(source, { 'src/main.ts': lines(1, 'main') });
    const root = tempDir();
    const clone: Repo = { cwd: path.join(root, 'clone'), env: cleanEnvironment(root) };
    fixtureGit(
      root,
      [
        'clone',
        '--quiet',
        '--depth=1',
        '--no-single-branch',
        '--branch=issue-740',
        pathToFileURL(source.cwd).href,
        clone.cwd,
      ],
      clone.env,
    );

    const outcome = run(clone, { PR_SIZE_BASE: 'origin/main' });

    expect(outcome.output).toContain('no merge base with origin/main; fetch the full history');
    expect(outcome.status, outcome.output).toBe(2);
  });
});

const GENERATED_FILES: Files = {
  '.gitattributes': [
    'docs/api-map/** linguist-generated=true',
    'docs/api-map/manual.md linguist-generated=false',
    '/pnpm-lock.yaml linguist-generated=true',
    '',
  ].join('\n'),
};

describe('[pr-size] generated paths', () => {
  it('[PS-07] lines under a generated path are not counted', () => {
    const repo = repository(GENERATED_FILES);
    commit(repo, {
      'docs/api-map/a b → ü.md': lines(5000, 'page'),
      'pnpm-lock.yaml': lines(700, 'lock'),
      'src/new.ts': lines(900, 'hand'),
    });

    expectPass(run(repo), 900);
  });

  it('[PS-07] handwritten lines above the limit fail whatever the generated lines are', () => {
    const repo = repository(GENERATED_FILES);
    commit(repo, {
      'docs/api-map/a.md': lines(3000, 'page'),
      'src/new.ts': lines(2001, 'hand'),
    });

    expectFailure(run(repo), 2001);
  });

  it('[PS-07] a look-alike path and a path marked false are counted', () => {
    const repo = repository(GENERATED_FILES);
    commit(repo, {
      'src/docs/api-map/x.ts': lines(10, 'nested'),
      'docs/api-map-notes.md': lines(11, 'notes'),
      'packages/x/pnpm-lock.yaml': lines(12, 'lock'),
      'docs/api-map/manual.md': lines(13, 'manual'),
      'docs/api-map/real.md': lines(14, 'real'),
    });

    expectPass(run(repo), 46);
  });

  it('[PS-07] for a rename the new path decides', () => {
    const repo = repository({
      ...GENERATED_FILES,
      'src/in.md': lines(30, 'inward'),
      'docs/api-map/out.md': lines(30, 'outward'),
    });
    rmSync(path.join(repo.cwd, 'src/in.md'));
    rmSync(path.join(repo.cwd, 'docs/api-map/out.md'));
    commit(repo, {
      'docs/api-map/in.md': `${lines(30, 'inward')}${lines(5, 'more')}`,
      'src/out.md': `${lines(30, 'outward')}${lines(7, 'extra')}`,
    });

    expectPass(run(repo), 7);
  });

  it('[PS-07] a folder that only the candidate marks is counted', () => {
    const repo = repository(GENERATED_FILES);
    commit(repo, {
      '.gitattributes': `${GENERATED_FILES['.gitattributes'] ?? ''}new/** linguist-generated=true\n`,
      'new/a.ts': lines(2001, 'self'),
    });

    expectFailure(run(repo), 2002);
  });

  it('[PS-07] a folder whose marker the candidate deletes is counted', () => {
    const repo = repository({ '.gitattributes': 'gen/** linguist-generated=true\n' });
    commit(repo, { '.gitattributes': '', 'gen/a.ts': lines(2001, 'kept') });

    expectFailure(run(repo), 2001);
  });

  it('[PS-07] a marker that is restored only in the working tree does not hide committed lines', () => {
    const repo = repository({ '.gitattributes': 'gen/** linguist-generated=true\n' });
    commit(repo, { '.gitattributes': '', 'gen/a.ts': lines(2001, 'kept') });
    writeFileSync(path.join(repo.cwd, '.gitattributes'), 'gen/** linguist-generated=true\n');

    expectFailure(run(repo), 2001);
  });

  it('[PS-14] the repository declares its generated paths in .gitattributes alone', async () => {
    const attributes = readFileSync(path.join(REPO_ROOT, '.gitattributes'), 'utf8')
      .split('\n')
      .filter((line) => line.includes('linguist-generated'));
    const answers = fixtureGit(
      REPO_ROOT,
      [
        'check-attr',
        'linguist-generated',
        '--',
        'docs/api-map/README.md',
        'pnpm-lock.yaml',
        'tools/scripts/pr-size.ts',
      ],
      cleanEnvironment(tempDir()),
    );
    const exported = Object.keys(await import('../pr-size.ts'));

    expect(attributes.length).toBeGreaterThan(0);
    expect(
      attributes.filter((line) => !/\slinguist-generated=true(?:\s|$)/u.test(line)),
    ).toStrictEqual([]);
    expect(answers.trim().split('\n')).toStrictEqual([
      'docs/api-map/README.md: linguist-generated: true',
      'pnpm-lock.yaml: linguist-generated: true',
      'tools/scripts/pr-size.ts: linguist-generated: unspecified',
    ]);
    expect(exported.filter((name) => name.includes('GENERATED_PATHS'))).toStrictEqual([]);
  });

  it.each(['-diff', 'binary'])(
    '[PS-22] a candidate attribute %s cannot hide added lines',
    (attribute) => {
      const repo = repository();
      commit(repo, {
        '.gitattributes': `src/** ${attribute}\n`,
        'src/new.ts': lines(2001, 'hidden'),
        'src/blob.bin': `\u0000\n${lines(40, 'blob')}`,
      });

      expectFailure(run(repo), 2002);
    },
  );

  it('[PS-22] a formatter commit under such an attribute still prints its raw and -w counts', () => {
    const repo = repository(INDENT_FILES);
    commit(repo, { '.gitattributes': 'src/** -diff\n' });
    const formatter = claim(repo, { 'src/f.ts': PLAIN });

    const outcome = run(repo);

    expect(outcome.output).toContain(`Formatter-only commit ${formatter.slice(0, SHORT_SHA)}`);
    expect(outcome.output).toContain(`: ${String(BODY_LINES)} raw, 0 with -w`);
    expectPass(outcome, 1);
  });
});

function problemsOf(list: readonly SizeException[]): readonly string[] {
  const pairs = list.map((entry) => `${entry.repository}#${String(entry.pr)}`);
  const positive = (value: number): boolean => Number.isInteger(value) && value > 0;
  return list.flatMap((entry, index) => {
    const checks: readonly (readonly [boolean, string])[] = [
      [/^[\w.-]+\/[\w.-]+$/u.test(entry.repository), 'repository'],
      [positive(entry.pr), 'pr'],
      [positive(entry.issue), 'issue'],
      [entry.limit > 2000, 'limit'],
      [/^DL-\d+$/u.test(entry.decision), 'decision'],
      [entry.reason.trim() !== '', 'reason'],
      [pairs.indexOf(pairs[index] ?? '') === index, 'duplicate'],
    ];
    return checks.filter(([holds]) => !holds).map(([, name]) => name);
  });
}

describe('[pr-size] exceptions', () => {
  it('[PS-08] an exception raises the limit of its own pull request and names its decision', () => {
    const input = { repository: 'owner/repo', pr: QUEUE_PR, exceptions: [SAMPLE_EXCEPTION] };

    const within = evaluate({ ...input, added: 2001 });
    const atLimit = evaluate({ ...input, added: 3000 });
    const above = evaluate({ ...input, added: 3001 });

    expect(within.code).toBe(0);
    expect(within.lines).toContainEqual(expect.stringMatching(/DL-999.*4321|4321.*DL-999/u));
    expect(atLimit.code).toBe(0);
    expect(above.code).toBe(1);
    expect(above.lines.join('\n')).toContain(`3001 ${FAILURE} 3000;`);
  });

  it('[PS-09] only the repository and pull request number of the event reach an exception', () => {
    const repo = added(2001);
    const approved = { GITHUB_REPOSITORY: REPOSITORY, PR_NUMBER: '938' };

    const granted = run(repo, approved);
    expect(granted.output).toContain('DL-218');
    expect(granted.status, granted.output).toBe(0);

    expectFailure(run(repo, { ...approved, PR_NUMBER: '939' }), 2001);
    expectFailure(run(repo, { ...approved, GITHUB_REPOSITORY: 'other/effect' }), 2001);
    const textOnly = run(repo, {
      GITHUB_REPOSITORY: REPOSITORY,
      PR_BODY: 'Closes #740',
      GITHUB_HEAD_REF: 'issue-740',
    });
    expect(textOnly.output).toContain('pr-size: no PR identity (');
    expectFailure(textOnly, 2001);
  });

  it('[PS-11] the shipped exception list is well formed and holds the two approved entries', () => {
    const broken: readonly (readonly SizeException[])[] = [
      [{ ...SAMPLE_EXCEPTION, repository: 'effect' }],
      [{ ...SAMPLE_EXCEPTION, pr: 0 }],
      [{ ...SAMPLE_EXCEPTION, issue: 1.5 }],
      [{ ...SAMPLE_EXCEPTION, limit: 2000 }],
      [{ ...SAMPLE_EXCEPTION, decision: 'Q135' }],
      [{ ...SAMPLE_EXCEPTION, reason: ' ' }],
      [SAMPLE_EXCEPTION, SAMPLE_EXCEPTION],
    ];

    expect(problemsOf([SAMPLE_EXCEPTION])).toStrictEqual([]);
    expect(broken.map((list) => problemsOf(list).length)).toStrictEqual(broken.map(() => 1));
    expect(problemsOf(SIZE_EXCEPTIONS)).toStrictEqual([]);
    expect(SIZE_EXCEPTIONS).toStrictEqual(
      expect.arrayContaining([
        expect.objectContaining({ repository: REPOSITORY, pr: 938, issue: 740 }),
        expect.objectContaining({ repository: REPOSITORY, pr: 866, issue: 743 }),
      ]),
    );
  });

  it.each([
    ['a warning', 1001, '::warning::', WARNING],
    ['a failure', 2001, '::error::', FAILURE],
  ])('[PS-10] in GitHub Actions %s is also an annotation', (_name, count, prefix, text) => {
    const repo = added(count);
    const annotated = (outcome: Outcome): readonly string[] =>
      outcome.stdout.split('\n').filter((line) => line.startsWith(prefix) && line.includes(text));

    expect(annotated(run(repo, { GITHUB_ACTIONS: 'true' }))).toHaveLength(1);
    const local = run(repo);
    expect(local.stdout).toContain(text);
    expect(local.stdout).not.toContain('::');
  });
});

describe('[pr-size] pull request identity', () => {
  const queueRef = (base: string, sha: string): string =>
    `refs/heads/gh-readonly-queue/${base}/pr-938-${sha}`;

  const identified: readonly (readonly [string, PrSizeEnvironment, boolean])[] = [
    ['the pull request number', { PR_NUMBER: '938' }, false],
    ['a queue ref', { PR_SIZE_QUEUE_REF: queueRef('main', 'a'.repeat(40)) }, true],
    ['a slashed base', { PR_SIZE_QUEUE_REF: queueRef('release/1', 'b'.repeat(64)) }, true],
  ];

  for (const [name, env, queue] of identified) {
    it(`[PS-19] ${name} gives the identity`, () => {
      expect(prIdentity(env)).toStrictEqual({ pr: 938, queue, note: undefined });
    });
  }

  const unidentified: readonly (readonly [string, PrSizeEnvironment])[] = [
    ['a leading zero', { PR_NUMBER: '0938' }],
    ['a negative number', { PR_NUMBER: '-1' }],
    ['a word', { PR_NUMBER: 'abc' }],
    ['a short queue sha', { PR_SIZE_QUEUE_REF: queueRef('main', 'a'.repeat(39)) }],
    ['an issue branch', { PR_SIZE_QUEUE_REF: 'refs/heads/issue-938' }],
    ['both variables', { PR_NUMBER: '938', PR_SIZE_QUEUE_REF: queueRef('main', 'a'.repeat(40)) }],
    ['neither variable', {}],
  ];

  for (const [name, env] of unidentified) {
    it(`[PS-19] ${name} gives no identity and says why`, () => {
      const identity = prIdentity(env);

      expect(identity.pr).toBeUndefined();
      expect(identity.note).toStrictEqual(expect.stringMatching(/\S/u));
    });
  }
});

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

function readRepoFile(relative: string): string {
  return readFileSync(path.join(REPO_ROOT, relative), 'utf8');
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

interface WorkflowStep {
  readonly run: string;
  readonly env: readonly string[];
}

function ownEntry(block: readonly string[], key: string): readonly string[] | undefined {
  const depth = indentOf(block[0] ?? '') + 2;
  const own = block.map((line, index) => (index === 0 ? line.replace('- ', '  ') : line));
  const start = own.findIndex(
    (line) => indentOf(line) === depth && line.trim().startsWith(`${key}:`),
  );
  if (start === -1) return undefined;
  const rest = own.slice(start + 1);
  const end = rest.findIndex((line) => line.trim() !== '' && indentOf(line) <= depth);
  return [own[start] ?? '', ...(end === -1 ? rest : rest.slice(0, end))];
}

function directLines(entry: readonly string[] | undefined): readonly string[] {
  const children = (entry ?? []).slice(1).filter((line) => line.trim() !== '');
  const depth = Math.min(...children.map(indentOf));
  return children.filter((line) => indentOf(line) === depth).map((line) => line.trim());
}

function runOf(entry: readonly string[] | undefined): string {
  const head = (entry?.[0] ?? '').trim().replace(/^run:\s*/u, '');
  return /^[|>]/u.test(head) ? directLines(entry).join('\n') : head;
}

function stepOf(workflow: string, name: string): WorkflowStep {
  const all = workflow.split('\n');
  const start = all.findIndex((line) => line.trim().startsWith(`- name: ${name}`));
  if (start === -1) return { run: '', env: [] };
  const depth = indentOf(all[start] ?? '');
  const rest = all.slice(start + 1);
  const end = rest.findIndex((line) => line.trim() !== '' && indentOf(line) <= depth);
  const block = [all[start] ?? '', ...(end === -1 ? rest : rest.slice(0, end))];
  return { run: runOf(ownEntry(block, 'run')), env: directLines(ownEntry(block, 'env')) };
}

const WORKFLOW_STEP_THAT_HIDES_VARIABLES = [
  '    steps:',
  '      - name: Full gate (pnpm check)',
  '        run: |',
  '          echo PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}',
  '        env:',
  '          NOTE: |',
  '            PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}',
  '            PR_SIZE_QUEUE_REF: ${{ github.event.merge_group.head_ref }}',
  '      - name: Other',
  '        env:',
  '          PR_NUMBER: ${{ github.event.pull_request.number }}',
].join('\n');

describe('[pr-size] wiring', () => {
  it('[PS-12] the gate is an uncached tools target in the gate list and gets the PR number', () => {
    const project = readRepoFile('tools/project.json');
    const target = /"pr-size": \{(?<body>(?:[^{}]|\{[^{}]*\})*)\}/u.exec(project)?.groups?.['body'];
    const check = /"check": "(?<script>[^"]*)"/u.exec(readRepoFile('package.json'));
    const targets = /run-many -t (?<list>[\w,:-]+)/u.exec(check?.groups?.['script'] ?? '');

    expect(target).toContain('"cache": false');
    expect(target).toContain('"executor": "nx:run-commands"');
    expect(target).toContain('"command": "node tools/scripts/pr-size.ts"');
    expect(targets?.groups?.['list']?.split(',')).toContain('pr-size');
    expect(stepOf(readRepoFile('.github/workflows/ci.yml'), 'Repository gates').env).toContain(
      'PR_NUMBER: ${{ github.event.pull_request.number }}',
    );
  });

  it('[PS-21] the merge queue passes its base and queue ref to the full gate', () => {
    const step = stepOf(
      readRepoFile('.github/workflows/merge-queue.yml'),
      'Full gate (pnpm check)',
    );

    expect(step.run).toBe('pnpm check');
    expect(step.env).toStrictEqual(
      expect.arrayContaining([
        'PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}',
        'PR_SIZE_QUEUE_REF: ${{ github.event.merge_group.head_ref }}',
      ]),
    );
  });

  it('[PS-12] [PS-21] [regression] a variable that sits in another value or in another step is not an env entry of the step', () => {
    const step = stepOf(WORKFLOW_STEP_THAT_HIDES_VARIABLES, 'Full gate (pnpm check)');

    expect(step.env).toStrictEqual(['NOTE: |']);
    expect(step.env).not.toContain('PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}');
    expect(stepOf(WORKFLOW_STEP_THAT_HIDES_VARIABLES, 'Repository gates').env).toStrictEqual([]);
    expect(stepOf(WORKFLOW_STEP_THAT_HIDES_VARIABLES, 'Other').env).toStrictEqual([
      'PR_NUMBER: ${{ github.event.pull_request.number }}',
    ]);
  });
});
