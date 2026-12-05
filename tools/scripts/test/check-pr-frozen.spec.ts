import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env, execPath } from 'node:process';
import { fileURLToPath } from 'node:url';
import { unreachable } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { containsAll } from './support/matchers.ts';

const GATE_SCRIPT = fileURLToPath(new URL('../check-pr-frozen.ts', import.meta.url));
const BUNDLE_FILE = fileURLToPath(new URL('../../gates/check-pr-frozen.mjs', import.meta.url));
const WORKFLOW_FILE = fileURLToPath(
  new URL('../../../.github/workflows/frozen-tests.yml', import.meta.url),
);

const BUNDLE_PATH = 'tools/gates/check-pr-frozen.mjs';
const NODE_ARGS: readonly string[] = ['--conditions=@better-effect/source'];
const USAGE_LINE = 'usage: check-tests-frozen';
const WORKFLOW_PATH = '.github/workflows/frozen-tests.yml';
const RUNNER_GATE_DIR = '$RUNNER_TEMP/gate';

const SOURCE = 'src/a.ts';
const BASE_SPEC = 'other/test/x.spec.ts';
const RED_SPEC = 'pkg/test/a.spec.ts';
const SECOND_RED_SPEC = 'pkg/test/b.spec.ts';
const ACCENT_FIXTURE = 'pkg/fixtures/é.json';
const ACCENT_SPEC = 'pkg/é.spec.ts';
const ACCENT_BASE_SPEC = 'other/test/ü.spec.ts';
const MAIN_SPEC = 'other/test/y.spec.ts';
const MERGE_SPEC = 'other/test/z.spec.ts';
const MERGE_BASE_TEXT = 'header\nbody\ntail\n';
const MERGE_RED_TEXT = 'header\nbody\ntail\nred case\n';
const MERGE_STRIPPED_TEXT = 'body\ntail\n';
const SPREAD_BASE_TEXT = 'header\nbody\nmiddle\ngap\ntail\n';
const SPREAD_RED_TEXT = 'header\nbody\nred case\nmiddle\ngap\ntail\n';
const SPREAD_STRIPPED_TEXT = 'body\nred case\nmiddle\ngap\ntail\n';
const SPREAD_STRIPPED_MAIN_TEXT = 'body\nmiddle\ngap\ntail\n';
const SPREAD_TAIL_MAIN_TEXT = 'body\nmiddle\ngap\ntail moved\n';

const MOVED_BASE_SPEC = 'pkg/test/x.spec.ts';
const MOVED_RED_SPEC = 'pkg/test/moved/a.spec.ts';
const SOURCE_INTO_TEST = 'pkg/test/a.ts';
const SPEC_INTO_SOURCE = 'src/moved.ts';
const RED_TEXT = 'red a\n';
const BASE_TEXT = 'base x\n';
const EDITED_TEXT = 'weakened\n';
const SHARED_TEXT = 'shared\n';
const FIRST_COPY = 'pkg/test/one.spec.ts';
const SECOND_COPY = 'pkg/test/two.spec.ts';
const FIRST_FROZEN = 'pkg/test/first.ts';
const FIRST_FROZEN_MOVED = 'pkg/test/moved/second.ts';
const SECOND_SOURCE = 'src/second.ts';
const SECOND_SOURCE_MOVED = 'src/first.ts';
const ACCENT_SPACED_SPEC = 'pkg/é a.spec.ts';
const MOVED_ACCENT_SPEC = 'pkg/test/é a.spec.ts';
const OWN_COPY = 'pkg/test/y.spec.ts';
const MAIN_MOVED_SPEC = 'other/test/moved/x.spec.ts';
const UNKNOWN_SHA = 'f'.repeat(40);
const SHORT_SHA_LENGTH = 7;
const PLAIN_BODY = 'Closes #1';
const GATE_VARIABLES: readonly string[] = ['PR_BODY', 'PR_DRAFT', 'BASE_SHA', 'BASE_REF'];
const EVENT_TYPES: readonly string[] = [
  'opened',
  'synchronize',
  'reopened',
  'edited',
  'ready_for_review',
  'converted_to_draft',
];
const EVENT_BASE_SHA = 'github.event.pull_request.base.sha';
const ENVIRONMENT_ONLY: readonly (readonly [string, string])[] = [
  ['github.event.pull_request.body', 'PR_BODY'],
  ['github.event.pull_request.draft', 'PR_DRAFT'],
  ['github.event.pull_request.base.ref', 'BASE_REF'],
];

const DRAFT_NOTICE = 'draft pull request without RED-SHA: frozen paths are not locked yet';
const NOT_NEEDED_NOTICE = 'no frozen path changed; no RED-SHA needed';
const NEEDS_BASELINE =
  'a ready pull request that changes frozen paths needs a RED-SHA line from RED review';
const CONFLICTING_LINES = /\b(?:two|different|conflicting|multiple|more than one)\b/iu;
const SAID_MISSING = /\b(?:missing|not set|unset|required)\b/iu;
const HEAD_REF = /^\s*ref:\s*\$\{\{\s*github\.event\.pull_request\.head\.sha\s*\}\}\s*(?:#.*)?$/u;
const FULL_HISTORY = /^\s*fetch-depth:\s*0\s*(?:#.*)?$/u;
const TIP_ASSIGNMENT =
  /\bbase_tip="\$\(git rev-parse --verify(?: --quiet)? "refs\/remotes\/origin\/\$BASE_REF\^\{commit\}"\)"/u;
const NO_GATE_ERROR =
  '::error::base branch main does not hold the frozen-tests gate; restore tools/gates/check-pr-frozen.mjs on that branch';
const STALE_ADVICE = /\b(?:push a commit|edit or reopen)\b/iu;
const PRINT_BASE_SHA = "process.stdout.write(process.env['BASE_SHA'] ?? 'unset');\n";
const JOB_KEY_COLUMN = 4;
const STEP_KEY_COLUMN = 8;
const JOB_ESCAPES: readonly string[] = ['if', 'needs', 'continue-on-error'];
const STEP_ESCAPES: readonly string[] = ['if', 'shell', 'continue-on-error'];
const YAML_KEY = /^\s*(?:- )?["']?(?<key>[\w-]+)["']?\s*:/u;
const ERREXIT_OFF = /\bset\s+\+(?:[a-z]*e|o\s+errexit)/u;
const TRAP = /(?:^|[;&|]\s*)\s*trap\s/mu;
const GATE_RUN_LAST = /(?:^|\n)(?:BASE_SHA="\$base_tip" )?node "[^"\n]*\/check-pr-frozen\.mjs"\n$/u;
const JOB_NAME_LINE = /^ {4}name: frozen-tests$/mu;
const STEP_ID_LINE = /^ {8}id: frozen-gate$/mu;
const GATE_RUN_LINE =
  /^(?<indent> +)(?<run>(?:BASE_SHA="\$base_tip" )?node "[^"\n]*check-pr-frozen\.mjs")$/mu;

type Files = Readonly<Record<string, string>>;
type Variables = Readonly<Record<string, string>>;

interface Repo {
  readonly cwd: string;
  readonly baseSha: string;
  readonly redSha: string;
}

interface RepoOptions {
  readonly base?: Files;
  readonly red?: Files;
}

interface Clone {
  readonly cwd: string;
  readonly runnerTemp: string;
}

interface StepOptions {
  readonly baseRef?: string;
  readonly body?: string;
}

interface ProcessResult {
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

function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function cleanEnv(variables: Variables = {}): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(
    Object.entries(env).filter(
      ([name]) => !name.startsWith('GIT_') && !GATE_VARIABLES.includes(name),
    ),
  );
  return {
    ...inherited,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    HOME: devNull,
    XDG_CONFIG_HOME: devNull,
    ...variables,
  };
}

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], {
    cwd,
    env: cleanEnv(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function identify(cwd: string): void {
  git(cwd, ['config', 'user.email', 't@example.invalid']);
  git(cwd, ['config', 'user.name', 't']);
}

function commit(cwd: string, message: string, files: Files = {}): string {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(cwd, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
    git(cwd, ['add', '--', relative]);
  }
  git(cwd, ['commit', '-q', '-m', message]);
  return git(cwd, ['rev-parse', 'HEAD']);
}

function makeRepo(options: RepoOptions = {}): Repo {
  const cwd = tempDir('pr-frozen-');
  git(cwd, ['init', '-q', '-b', 'main']);
  identify(cwd);
  const baseSha = commit(cwd, 'base', {
    [SOURCE]: 'export const a = 1;\n',
    [BASE_SPEC]: 'base x\n',
    ...options.base,
  });
  git(cwd, ['checkout', '-q', '-b', 'issue-1']);
  const redSha = commit(cwd, 'red', {
    [RED_SPEC]: 'red a\n',
    [SECOND_RED_SPEC]: 'red b\n',
    ...options.red,
  });
  return { cwd, baseSha, redSha };
}

function remove(cwd: string, message: string, paths: readonly string[]): string {
  git(cwd, ['rm', '-q', '--', ...paths]);
  git(cwd, ['commit', '-q', '-m', message]);
  return git(cwd, ['rev-parse', 'HEAD']);
}

function mergeMain(repo: Repo, files: Files, strategy: readonly string[] = []): string {
  git(repo.cwd, ['checkout', '-q', 'main']);
  const tip = commit(repo.cwd, 'main moves', files);
  git(repo.cwd, ['checkout', '-q', 'issue-1']);
  git(repo.cwd, ['merge', '-q', '--no-ff', '--no-edit', ...strategy, 'main']);
  return tip;
}

function stageMove(cwd: string, from: string, to: string): void {
  mkdirSync(path.dirname(path.join(cwd, to)), { recursive: true });
  git(cwd, ['mv', '--', from, to]);
}

function move(cwd: string, message: string, moves: readonly (readonly [string, string])[]): string {
  for (const [from, to] of moves) stageMove(cwd, from, to);
  return commit(cwd, message);
}

function mergeMainWith(repo: Repo, change: () => string): string {
  git(repo.cwd, ['checkout', '-q', 'main']);
  const tip = change();
  git(repo.cwd, ['checkout', '-q', 'issue-1']);
  git(repo.cwd, ['merge', '-q', '--no-ff', '--no-edit', 'main']);
  return tip;
}

function listedAfter(result: ProcessResult, heading: string): readonly string[] {
  const lines = linesOf(result.stdout).filter((line) => line !== '');
  return lines.slice(lines.findIndex((line) => line.startsWith(heading)) + 1);
}

function runProcess(
  command: string,
  args: readonly string[],
  cwd: string,
  variables: Variables,
): ProcessResult {
  const result = spawnSync(command, [...args], {
    cwd,
    env: cleanEnv(variables),
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout,
    output: `${result.stdout}${result.stderr}`,
  };
}

function runGate(cwd: string, variables: Variables): ProcessResult {
  return runProcess(execPath, [...NODE_ARGS, GATE_SCRIPT], cwd, variables);
}

function ready(body: string, baseSha: string): Variables {
  return { PR_BODY: body, PR_DRAFT: 'false', BASE_SHA: baseSha };
}

function baseline(sha: string): string {
  return `${PLAIN_BODY}\n\nRED-SHA: ${sha}\n`;
}

function changedSince(sha: string): string {
  return `frozen paths changed since ${sha.slice(0, SHORT_SHA_LENGTH)}`;
}

function unchangedSince(sha: string): string {
  return `frozen paths unchanged since ${sha.slice(0, SHORT_SHA_LENGTH)}`;
}

function refusedBaseline(sha: string): string {
  return `RED-SHA ${sha} is in the history of the base branch; it must name the RED commit of this pull request`;
}

function linesOf(text: string): readonly string[] {
  return text.split(/\r?\n/u);
}

function expectEnding(result: ProcessResult, status: number, message: string): void {
  expect(result.output).toContain(message);
  expect(result.status).toBe(status);
}

function expectDiagnosis(result: ProcessResult, subject: string, wrong: RegExp): void {
  const naming = linesOf(result.output).filter((line) => line.includes(subject));
  expect(naming.some((line) => wrong.test(line))).toBe(true);
  expect(result.status).toBe(2);
}

function expectListed(result: ProcessResult, paths: readonly string[]): void {
  containsAll(linesOf(result.output), paths);
}

interface MergedMain {
  readonly repo: Repo;
  readonly tip: string;
}

function mergedMainRepo(): MergedMain {
  const repo = makeRepo({
    base: { [MERGE_SPEC]: MERGE_BASE_TEXT },
    red: { [MERGE_SPEC]: MERGE_RED_TEXT },
  });
  const tip = mergeMain(repo, { [MERGE_SPEC]: MERGE_STRIPPED_TEXT });
  return { repo, tip };
}

describe('check-pr-frozen without a baseline', () => {
  it('[PF-00] the gate script exists (valid)', () => {
    expect(existsSync(GATE_SCRIPT)).toBe(true);
  });

  it('[PF-01] a draft pull request without a baseline passes (valid)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, {
      PR_BODY: PLAIN_BODY,
      PR_DRAFT: 'true',
      BASE_SHA: repo.baseSha,
    });
    expectEnding(result, 0, DRAFT_NOTICE);
  });

  it('[PF-02] a ready pull request that changes no frozen path needs no baseline (valid)', () => {
    const repo = makeRepo();
    git(repo.cwd, ['checkout', '-q', '-b', 'docs-only', repo.baseSha]);
    commit(repo.cwd, 'source only', { [SOURCE]: 'export const a = 2;\n' });
    const result = runGate(repo.cwd, ready(PLAIN_BODY, repo.baseSha));
    expectEnding(result, 0, NOT_NEEDED_NOTICE);
  });

  it('[PF-03] a ready pull request with frozen changes and no baseline line fails (invalid)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, ready(PLAIN_BODY, repo.baseSha));
    expectEnding(result, 1, NEEDS_BASELINE);
    expectListed(result, [RED_SPEC, SECOND_RED_SPEC]);
  });

  it('[PF-04] a malformed baseline line counts as no baseline (invalid)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, ready(`${PLAIN_BODY}\n\nRED-SHA: tbd\n`, repo.baseSha));
    expectEnding(result, 1, NEEDS_BASELINE);
    expectListed(result, [RED_SPEC, SECOND_RED_SPEC]);
  });
});

describe('check-pr-frozen with a baseline', () => {
  it('[PF-05] only other files changed after the RED commit (valid)', () => {
    const repo = makeRepo();
    commit(repo.cwd, 'green', { [SOURCE]: 'export const a = 2;\n' });
    const body = `${PLAIN_BODY}\r\n\r\nRED-SHA: ${repo.redSha}\r\n`;
    expectEnding(runGate(repo.cwd, ready(body, repo.baseSha)), 0, unchangedSince(repo.redSha));
  });

  it('[PF-06] a spec, a fixture or a snapshot changed after the RED commit fails (invalid)', () => {
    const repo = makeRepo();
    const changed: Files = {
      [RED_SPEC]: 'weakened\n',
      'pkg/fixtures/f.json': '{}\n',
      'pkg/__snapshots__/s.snap': 'snapshot\n',
    };
    commit(repo.cwd, 'green', changed);
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, Object.keys(changed));
  });

  it('[PF-18] a change to feature files under ai-plans/bdd needs no baseline (valid)', () => {
    const first = 'ai-plans/bdd/core/op.feature.md';
    const second = 'ai-plans/bdd/test/clock.feature.md';
    const repo = makeRepo({ base: { [first]: 'Feature: op\n', [second]: 'Feature: clock\n' } });
    git(repo.cwd, ['checkout', '-q', '-b', 'cleanup', repo.baseSha]);
    commit(repo.cwd, 'edit one feature file', { [first]: 'Feature: op changed\n' });
    remove(repo.cwd, 'delete the other', [second]);
    const changed = git(repo.cwd, ['diff', '--name-only', repo.baseSha, 'HEAD']).split('\n');
    expect(changed.sort()).toStrictEqual([first, second]);
    const result = runGate(repo.cwd, ready(PLAIN_BODY, repo.baseSha));
    expectEnding(result, 0, NOT_NEEDED_NOTICE);
  });

  it('[PF-07] a frozen change inherited unchanged from main is exempt (valid)', () => {
    const repo = makeRepo();
    const tip = mergeMain(repo, { [BASE_SPEC]: 'main x\n' });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 0, unchangedSince(repo.redSha));
  });

  it('[PF-12] a RED test deleted after the RED commit fails (invalid)', () => {
    const repo = makeRepo();
    git(repo.cwd, ['rm', '-q', SECOND_RED_SPEC]);
    commit(repo.cwd, 'green drops a test');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [SECOND_RED_SPEC]);
  });

  it('[PF-13] a merge of main never hides a later change of a RED spec (invalid)', () => {
    const repo = makeRepo();
    const tip = mergeMain(repo, { [BASE_SPEC]: 'main x\n' });
    commit(repo.cwd, 'green', { [RED_SPEC]: 'weakened\n' });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [RED_SPEC]);
    expect(linesOf(result.output)).not.toContain(BASE_SPEC);
  });

  it('[PF-14] a path that RED and main changed in the same lines is not exempt (invalid)', () => {
    const repo = makeRepo({ red: { [BASE_SPEC]: 'red x\n' } });
    const tip = mergeMain(repo, { [BASE_SPEC]: 'main x\n' }, ['-X', 'theirs']);
    expect(git(repo.cwd, ['show', `HEAD:${BASE_SPEC}`])).toBe('main x');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [BASE_SPEC]);
  });

  it('[PF-15] a mode change of an inherited file fails (invalid)', () => {
    const repo = makeRepo();
    const tip = mergeMain(repo, { [BASE_SPEC]: 'main x\n' });
    git(repo.cwd, ['update-index', '--chmod=+x', BASE_SPEC]);
    commit(repo.cwd, 'green changes a mode');
    expect(git(repo.cwd, ['ls-tree', 'HEAD', '--', BASE_SPEC])).toContain('100755 blob');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [BASE_SPEC]);
  });

  it('[PF-19] a path that RED and main changed and that holds their clean merge is exempt (valid)', () => {
    const { repo, tip } = mergedMainRepo();
    expect(git(repo.cwd, ['show', `HEAD:${MERGE_SPEC}`])).toBe('body\ntail\nred case');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 0, unchangedSince(repo.redSha));
  });

  it('[PF-20] [regression] a line that GREEN adds to a merged RED spec fails (invalid)', () => {
    const { repo, tip } = mergedMainRepo();
    commit(repo.cwd, 'green adds a line', { [MERGE_SPEC]: `${MERGE_RED_TEXT}green line\n` });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [MERGE_SPEC]);
  });

  it('[PF-21] [regression] a RED line that GREEN deletes after the merge fails (invalid)', () => {
    const { repo, tip } = mergedMainRepo();
    commit(repo.cwd, 'green drops the red case', { [MERGE_SPEC]: MERGE_STRIPPED_TEXT });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [MERGE_SPEC]);
  });

  it('[PF-22] two merges of main that do not overlap RED stay exempt (valid)', () => {
    const repo = makeRepo({
      base: { [MERGE_SPEC]: SPREAD_BASE_TEXT },
      red: { [MERGE_SPEC]: SPREAD_RED_TEXT },
    });
    mergeMain(repo, { [MERGE_SPEC]: SPREAD_STRIPPED_MAIN_TEXT });
    const tip = mergeMain(repo, { [MERGE_SPEC]: SPREAD_TAIL_MAIN_TEXT });
    expect(git(repo.cwd, ['show', `HEAD:${MERGE_SPEC}`])).toBe(
      SPREAD_STRIPPED_TEXT.replace('tail\n', 'tail moved').trim(),
    );
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 0, unchangedSince(repo.redSha));
  });

  it('[PF-23] [regression] a mode change of a merged RED spec fails (invalid)', () => {
    const { repo, tip } = mergedMainRepo();
    git(repo.cwd, ['update-index', '--chmod=+x', MERGE_SPEC]);
    commit(repo.cwd, 'green changes a mode');
    expect(git(repo.cwd, ['ls-tree', 'HEAD', '--', MERGE_SPEC])).toContain('100755 blob');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [MERGE_SPEC]);
  });

  it('[PF-24] [regression] a spec that main deleted and the branch deleted is not exempt (exceptional)', () => {
    const repo = makeRepo({
      base: { [MERGE_SPEC]: MERGE_BASE_TEXT },
      red: { [MERGE_SPEC]: MERGE_RED_TEXT },
    });
    git(repo.cwd, ['checkout', '-q', 'main']);
    const tip = remove(repo.cwd, 'main deletes the spec', [MERGE_SPEC]);
    git(repo.cwd, ['checkout', '-q', 'issue-1']);
    const merge = spawnSync('git', ['merge', '--no-ff', '--no-edit', 'main'], {
      cwd: repo.cwd,
      env: cleanEnv(),
      encoding: 'utf8',
    });
    expect(merge.status).toBe(1);
    remove(repo.cwd, 'merge main, delete the spec', [MERGE_SPEC]);
    expect(existsSync(path.join(repo.cwd, MERGE_SPEC))).toBe(false);
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [MERGE_SPEC]);
  });

  it('[PF-25] [regression] a conflict between RED and main that the branch resolved is not exempt (exceptional)', () => {
    const repo = makeRepo({
      base: { [MERGE_SPEC]: MERGE_BASE_TEXT },
      red: { [MERGE_SPEC]: 'header\nred body\ntail\n' },
    });
    const tip = mergeMain(repo, { [MERGE_SPEC]: 'header\nmain body\ntail\n' }, ['-X', 'theirs']);
    expect(git(repo.cwd, ['show', `HEAD:${MERGE_SPEC}`])).toBe('header\nmain body\ntail');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [MERGE_SPEC]);
  });

  it('[PF-26] the check leaves no temporary file and no change in the repository (exceptional)', () => {
    const { repo, tip } = mergedMainRepo();
    const scratch = tempDir('pr-frozen-scratch-');
    const variables = { ...ready(baseline(repo.redSha), tip), TMPDIR: scratch };
    expectEnding(runGate(repo.cwd, variables), 0, unchangedSince(repo.redSha));
    expect(readdirSync(scratch)).toStrictEqual([]);
    expect(git(repo.cwd, ['status', '--porcelain'])).toBe('');
    commit(repo.cwd, 'green adds a line', { [MERGE_SPEC]: `${MERGE_RED_TEXT}green line\n` });
    expectEnding(runGate(repo.cwd, variables), 1, changedSince(repo.redSha));
    expect(readdirSync(scratch)).toStrictEqual([]);
    expect(git(repo.cwd, ['status', '--porcelain'])).toBe('');
  });
});

function expectStoredName(result: ProcessResult, stored: string): void {
  expect(linesOf(result.stdout)).toContain(stored);
  expect(result.stdout).not.toContain('\\303');
  expect(result.stdout).not.toContain('"');
  expect(result.status).toBe(1);
}

describe('check-pr-frozen paths and baselines', () => {
  it('[PF-08] a baseline outside the history of the head fails (invalid)', () => {
    const repo = makeRepo();
    git(repo.cwd, ['checkout', '-q', '-b', 'unrelated', repo.baseSha]);
    const unrelated = commit(repo.cwd, 'unrelated', { [SOURCE]: 'export const a = 3;\n' });
    git(repo.cwd, ['checkout', '-q', 'issue-1']);
    const result = runGate(repo.cwd, ready(baseline(unrelated.toUpperCase()), repo.baseSha));
    expectEnding(result, 1, `RED-SHA ${unrelated} is not in the history of the pull request head`);
  });

  it('[PF-09] a baseline the repository does not know is an error (exceptional)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, ready(baseline(UNKNOWN_SHA), repo.baseSha));
    expectEnding(result, 2, `unknown commit ${UNKNOWN_SHA}`);
  });

  it('[PF-10] two different baseline lines are an error (exceptional)', () => {
    const repo = makeRepo();
    const body = `${baseline(repo.redSha)}RED-SHA: ${repo.baseSha}\n`;
    expectDiagnosis(runGate(repo.cwd, ready(body, repo.baseSha)), 'RED-SHA', CONFLICTING_LINES);
  });

  it('[PF-11] a missing base sha is an error (exceptional)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, { PR_BODY: baseline(repo.redSha), PR_DRAFT: 'false' });
    expectDiagnosis(result, 'BASE_SHA', SAID_MISSING);
  });

  it('[PF-16] paths with non-ASCII names are read, matched and reported as stored (valid, invalid)', () => {
    const unlocked = makeRepo({ red: { [ACCENT_FIXTURE]: '{}\n' } });
    expectStoredName(runGate(unlocked.cwd, ready(PLAIN_BODY, unlocked.baseSha)), ACCENT_FIXTURE);

    const edited = makeRepo({ red: { [ACCENT_SPEC]: 'red\n' } });
    commit(edited.cwd, 'green', { [ACCENT_SPEC]: 'weakened\n' });
    const changed = runGate(edited.cwd, ready(baseline(edited.redSha), edited.baseSha));
    expectStoredName(changed, ACCENT_SPEC);

    const merged = makeRepo({ base: { [ACCENT_BASE_SPEC]: 'base\n' } });
    const tip = mergeMain(merged, { [ACCENT_BASE_SPEC]: 'main\n' });
    const inherited = runGate(merged.cwd, ready(baseline(merged.redSha), tip));
    expectEnding(inherited, 0, unchangedSince(merged.redSha));
  });

  it('[PF-17] a baseline from the history of the base branch fails (invalid)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, ready(baseline(repo.baseSha), repo.baseSha));
    expectEnding(result, 1, refusedBaseline(repo.baseSha));
  });

  it('[PF-27] a ready pull request whose only frozen change is a move with the same bytes needs no baseline (valid)', () => {
    const repo = makeRepo();
    git(repo.cwd, ['checkout', '-q', '-b', 'move-only', repo.baseSha]);
    move(repo.cwd, 'move a spec', [[BASE_SPEC, MOVED_BASE_SPEC]]);
    expectEnding(runGate(repo.cwd, ready(PLAIN_BODY, repo.baseSha)), 0, NOT_NEEDED_NOTICE);
  });

  it('[PF-27] [regression] a moved spec with one changed line still needs a baseline (invalid)', () => {
    const repo = makeRepo();
    git(repo.cwd, ['checkout', '-q', '-b', 'move-only', repo.baseSha]);
    stageMove(repo.cwd, BASE_SPEC, MOVED_BASE_SPEC);
    commit(repo.cwd, 'move and edit a spec', { [MOVED_BASE_SPEC]: EDITED_TEXT });
    const result = runGate(repo.cwd, ready(PLAIN_BODY, repo.baseSha));
    expectEnding(result, 1, NEEDS_BASELINE);
    expect(listedAfter(result, NEEDS_BASELINE)).toStrictEqual([BASE_SPEC, MOVED_BASE_SPEC]);
  });

  it('[PF-28] a RED spec moved with the same bytes after the RED commit counts as unchanged (valid)', () => {
    const repo = makeRepo();
    move(repo.cwd, 'move the RED spec', [[RED_SPEC, MOVED_RED_SPEC]]);
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 0, unchangedSince(repo.redSha));
  });

  it('[PF-28] [regression] a moved RED spec with one changed line reports both paths (invalid)', () => {
    const repo = makeRepo();
    stageMove(repo.cwd, RED_SPEC, MOVED_RED_SPEC);
    commit(repo.cwd, 'move and edit the RED spec', { [MOVED_RED_SPEC]: EDITED_TEXT });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 1, changedSince(repo.redSha));
    expect(listedAfter(result, changedSince(repo.redSha))).toStrictEqual([
      RED_SPEC,
      MOVED_RED_SPEC,
    ]);
  });

  it('[PF-29] [regression] a move across the frozen boundary or with a mode change is reported (invalid)', () => {
    const inward = makeRepo();
    move(inward.cwd, 'move a source file into a test folder', [[SOURCE, SOURCE_INTO_TEST]]);
    const intoTest = runGate(inward.cwd, ready(baseline(inward.redSha), inward.baseSha));
    expectEnding(intoTest, 1, changedSince(inward.redSha));
    expect(listedAfter(intoTest, changedSince(inward.redSha))).toStrictEqual([SOURCE_INTO_TEST]);

    const outward = makeRepo();
    move(outward.cwd, 'move the RED spec into the source folder', [[RED_SPEC, SPEC_INTO_SOURCE]]);
    const outOfTest = runGate(outward.cwd, ready(baseline(outward.redSha), outward.baseSha));
    expectEnding(outOfTest, 1, changedSince(outward.redSha));
    expect(listedAfter(outOfTest, changedSince(outward.redSha))).toStrictEqual([RED_SPEC]);

    const executable = makeRepo();
    stageMove(executable.cwd, RED_SPEC, MOVED_RED_SPEC);
    git(executable.cwd, ['update-index', '--chmod=+x', '--', MOVED_RED_SPEC]);
    commit(executable.cwd, 'move and chmod the RED spec');
    expect(git(executable.cwd, ['ls-tree', 'HEAD', '--', MOVED_RED_SPEC])).toContain('100755 blob');
    const result = runGate(executable.cwd, ready(baseline(executable.redSha), executable.baseSha));
    expectEnding(result, 1, changedSince(executable.redSha));
    expect(listedAfter(result, changedSince(executable.redSha))).toStrictEqual([
      RED_SPEC,
      MOVED_RED_SPEC,
    ]);
  });

  it('[PF-30] identical frozen files pair one to one and an unrelated move of the same bytes does not split a move (valid, invalid)', () => {
    const twins = makeRepo({ red: { [RED_SPEC]: SHARED_TEXT, [SECOND_RED_SPEC]: SHARED_TEXT } });
    move(twins.cwd, 'move both RED specs', [
      [RED_SPEC, MOVED_RED_SPEC],
      [SECOND_RED_SPEC, FIRST_COPY],
    ]);
    const moved = runGate(twins.cwd, ready(baseline(twins.redSha), twins.baseSha));
    expectEnding(moved, 0, unchangedSince(twins.redSha));

    const copied = makeRepo();
    git(copied.cwd, ['rm', '-q', '--', RED_SPEC]);
    commit(copied.cwd, 'one RED spec becomes two copies', {
      [FIRST_COPY]: RED_TEXT,
      [SECOND_COPY]: RED_TEXT,
    });
    const extra = runGate(copied.cwd, ready(baseline(copied.redSha), copied.baseSha));
    expectEnding(extra, 1, changedSince(copied.redSha));
    const listed = listedAfter(extra, changedSince(copied.redSha));
    expect(listed).toHaveLength(1);
    expect([FIRST_COPY, SECOND_COPY]).toContain(listed[0]);

    const crossed = makeRepo({
      red: { [FIRST_FROZEN]: SHARED_TEXT, [SECOND_SOURCE]: SHARED_TEXT },
    });
    move(crossed.cwd, 'two moves of the same bytes', [
      [FIRST_FROZEN, FIRST_FROZEN_MOVED],
      [SECOND_SOURCE, SECOND_SOURCE_MOVED],
    ]);
    const split = runGate(crossed.cwd, ready(baseline(crossed.redSha), crossed.baseSha));
    expectEnding(split, 0, unchangedSince(crossed.redSha));
  });

  it('[PF-31] a spec with a non-ASCII name and a space moved with the same bytes counts as unchanged (valid)', () => {
    const repo = makeRepo({ red: { [ACCENT_SPACED_SPEC]: RED_TEXT } });
    move(repo.cwd, 'move the accented spec', [[ACCENT_SPACED_SPEC, MOVED_ACCENT_SPEC]]);
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 0, unchangedSince(repo.redSha));
  });

  it('[PF-31] [regression] an edited moved non-ASCII spec is reported as stored (invalid)', () => {
    const repo = makeRepo({ red: { [ACCENT_SPACED_SPEC]: RED_TEXT } });
    move(repo.cwd, 'move the accented spec', [[ACCENT_SPACED_SPEC, MOVED_ACCENT_SPEC]]);
    commit(repo.cwd, 'edit the moved accented spec', { [MOVED_ACCENT_SPEC]: EDITED_TEXT });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectStoredName(result, MOVED_ACCENT_SPEC);
  });

  it('[PF-32] [regression] a base sha the repository does not know is an error (exceptional)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, ready(PLAIN_BODY, UNKNOWN_SHA));
    expectEnding(result, 2, UNKNOWN_SHA);
  });

  it('[PF-33] [regression] a frozen file that main deleted, added or moved never pairs with an own change (valid, invalid)', () => {
    const deleted = makeRepo();
    const deletedTip = mergeMainWith(deleted, () =>
      remove(deleted.cwd, 'main deletes a spec', [BASE_SPEC]),
    );
    commit(deleted.cwd, 'own copy of the spec main deleted', { [OWN_COPY]: BASE_TEXT });
    const ownAddition = runGate(deleted.cwd, ready(baseline(deleted.redSha), deletedTip));
    expectEnding(ownAddition, 1, changedSince(deleted.redSha));
    expect(listedAfter(ownAddition, changedSince(deleted.redSha))).toStrictEqual([OWN_COPY]);

    const added = makeRepo();
    const addedTip = mergeMain(added, { [MERGE_SPEC]: RED_TEXT });
    remove(added.cwd, 'own RED spec deleted', [RED_SPEC]);
    const ownDeletion = runGate(added.cwd, ready(baseline(added.redSha), addedTip));
    expectEnding(ownDeletion, 1, changedSince(added.redSha));
    expect(listedAfter(ownDeletion, changedSince(added.redSha))).toStrictEqual([RED_SPEC]);

    const moved = makeRepo();
    const movedTip = mergeMainWith(moved, () =>
      move(moved.cwd, 'main moves a spec', [[BASE_SPEC, MAIN_MOVED_SPEC]]),
    );
    const inherited = runGate(moved.cwd, ready(baseline(moved.redSha), movedTip));
    expectEnding(inherited, 0, unchangedSince(moved.redSha));
  });
});

function workflowText(): string {
  return readFileSync(WORKFLOW_FILE, 'utf8');
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function isContent(line: string): boolean {
  return line.trim() !== '' && !line.trimStart().startsWith('#');
}

function deeperThan(lines: readonly string[], limit: number): readonly string[] {
  const end = lines.findIndex((line) => isContent(line) && indentOf(line) <= limit);
  return end < 0 ? lines : lines.slice(0, end);
}

function keyColumn(line: string): number {
  return indentOf(line) + (line.trimStart().startsWith('- ') ? 2 : 0);
}

function entryOf(lines: readonly string[], key: RegExp): readonly [string, ...string[]] {
  const at = lines.findIndex((line) => key.test(line));
  const head = lines[at];
  return head === undefined
    ? unreachable(`the workflow has no line that matches ${key.source}`)
    : [head, ...deeperThan(lines.slice(at + 1), keyColumn(head))];
}

function stepHolding(lines: readonly string[], marker: RegExp): readonly string[] {
  const at = lines.findIndex((line) => marker.test(line));
  const start = lines.slice(0, at + 1).findLastIndex((line) => line.trimStart().startsWith('- '));
  const first = lines[start];
  return at < 0 || first === undefined
    ? unreachable(`the workflow has no step with a line that matches ${marker.source}`)
    : [first, ...deeperThan(lines.slice(start + 1), indentOf(first))];
}

function gateStepLines(text?: string): readonly string[] {
  return stepHolding(frozenTestsJob(text), /^\s*(?:- )?id:\s*frozen-gate\s*$/u);
}

function gateStepScript(text?: string): string {
  const step = gateStepLines(text);
  const run = step.findIndex((line) => /^\s*(?:- )?run:\s*\|[-+]?\s*$/u.test(line));
  const key = step[run] ?? unreachable('the gate step has no "run: |" block');
  const body = deeperThan(step.slice(run + 1), key.indexOf('run:'));
  const common = Math.min(...body.filter((line) => line.trim() !== '').map(indentOf));
  return `${body
    .map((line) => line.slice(common))
    .join('\n')
    .trimEnd()}\n`;
}

function expandGateFolder(script: string): string {
  return script.includes(`gate="${RUNNER_GATE_DIR}"`)
    ? script.replaceAll(/\$\{gate\}|\$gate\b/gu, () => RUNNER_GATE_DIR)
    : script;
}

function listOf(lines: readonly string[], key: string): readonly string[] {
  const [head, ...nested] = entryOf(lines, new RegExp(`^\\s*${key}:`, 'u'));
  const inline = /\[(?<list>[^\]]*)\]/u.exec(head)?.groups?.['list'];
  const entries =
    inline === undefined
      ? nested.filter(isContent).map((line) => line.replace(/^\s*-/u, ''))
      : inline.split(',');
  return entries.map((entry) => entry.trim().replaceAll(/["']/gu, '')).filter(Boolean);
}

function frozenTestsJob(text: string = workflowText()): readonly string[] {
  const jobs = entryOf(linesOf(text), /^jobs:\s*$/u);
  return entryOf(jobs, /^ {2}frozen-tests:\s*$/u);
}

function keysAt(lines: readonly string[], column: number): readonly string[] {
  return lines
    .filter((line) => isContent(line) && keyColumn(line) === column)
    .map((line) => YAML_KEY.exec(line)?.groups?.['key'] ?? '');
}

function gateWeaknesses(text: string): readonly string[] {
  const job = keysAt(frozenTestsJob(text), JOB_KEY_COLUMN);
  const step = keysAt(gateStepLines(text), STEP_KEY_COLUMN);
  const script = gateStepScript(text);
  return [
    ...job.filter((key) => JOB_ESCAPES.includes(key)).map((key) => `job key ${key}`),
    ...step.filter((key) => STEP_ESCAPES.includes(key)).map((key) => `step key ${key}`),
    ...(ERREXIT_OFF.test(script) ? ['errexit off'] : []),
    ...(TRAP.test(script) ? ['trap'] : []),
    ...(GATE_RUN_LAST.test(script) ? [] : ['the gate run does not end the script']),
  ];
}

function weakenedWorkflows(text: string): readonly (readonly [string, string])[] {
  const onJob = (line: string): string =>
    text.replace(JOB_NAME_LINE, (name) => `${name}\n    ${line}`);
  const onStep = (line: string): string =>
    text.replace(STEP_ID_LINE, (id) => `${id}\n        ${line}`);
  const onRun = (change: (indent: string, run: string) => string): string =>
    text.replace(GATE_RUN_LINE, (_line: string, indent: string, run: string) =>
      change(indent, run),
    );
  const unfinished = 'the gate run does not end the script';
  return [
    [onJob('if: false'), 'job key if'],
    [onJob('needs: other'), 'job key needs'],
    [onJob('continue-on-error: true'), 'job key continue-on-error'],
    [onStep('if: github.event.pull_request.draft == false'), 'step key if'],
    [onStep('shell: bash {0}'), 'step key shell'],
    [onStep('continue-on-error: true'), 'step key continue-on-error'],
    [onRun((indent, run) => `${indent}${run} || true`), unfinished],
    [onRun((indent, run) => `${indent}${run}\n${indent}true`), unfinished],
    [onRun((indent, run) => `${indent}set +e\n${indent}${run}`), 'errexit off'],
    [onRun((indent, run) => `${indent}trap 'exit 0' EXIT\n${indent}${run}`), 'trap'],
  ];
}

function makeClone(): Clone {
  const root = tempDir('pr-frozen-step-');
  const origin = path.join(root, 'origin.git');
  const cwd = path.join(root, 'clone');
  const runnerTemp = path.join(root, 'runner');
  git(root, ['init', '-q', '--bare', '-b', 'main', origin]);
  git(root, ['clone', '-q', origin, cwd]);
  identify(cwd);
  mkdirSync(runnerTemp);
  return { cwd, runnerTemp };
}

function pushMain(clone: Clone, files: Files): string {
  if (git(clone.cwd, ['branch', '--list', 'main']) !== '') {
    git(clone.cwd, ['checkout', '-q', 'main']);
  }
  const sha = commit(clone.cwd, 'main', files);
  git(clone.cwd, ['push', '-q', 'origin', 'HEAD:main']);
  return sha;
}

function branchOff(clone: Clone, start: string, files: Files): string {
  git(clone.cwd, ['checkout', '-q', '-b', 'issue-1', start]);
  return commit(clone.cwd, 'pull request', files);
}

function mergeBaseBranch(clone: Clone): void {
  git(clone.cwd, ['checkout', '-q', 'issue-1']);
  git(clone.cwd, ['merge', '-q', '--no-ff', '--no-edit', 'origin/main']);
}

function fakeGate(text: string, code: number): string {
  return `process.stdout.write('${text}'); process.exitCode = ${String(code)};\n`;
}

function gateFiles(text: string, code: number): Files {
  return { [BUNDLE_PATH]: fakeGate(text, code) };
}

function realGate(): Files {
  return { [BUNDLE_PATH]: readFileSync(BUNDLE_FILE, 'utf8') };
}

function runStep(clone: Clone, eventSha: string, options: StepOptions = {}): ProcessResult {
  const { baseRef = 'main', body = PLAIN_BODY } = options;
  const script = path.join(clone.runnerTemp, 'step.sh');
  writeFileSync(script, gateStepScript());
  return runProcess('bash', ['-e', script], clone.cwd, {
    BASE_SHA: eventSha,
    BASE_REF: baseRef,
    PR_BODY: body,
    PR_DRAFT: 'false',
    RUNNER_TEMP: clone.runnerTemp,
  });
}

function expectOnlyTipGate(result: ProcessResult, status: number): void {
  expectEnding(result, status, 'tip gate');
  expect(result.output).not.toContain('base gate');
  expect(result.output).not.toContain('head gate');
}

function noGateOnBranch(files: Files): void {
  const clone = makeClone();
  const base = pushMain(clone, { 'README.md': 'base\n' });
  branchOff(clone, base, files);
  const result = runStep(clone, base);
  expectEnding(result, 1, NO_GATE_ERROR);
  expect(result.output).not.toContain('head gate');
  expect(result.output).not.toMatch(STALE_ADVICE);
}

describe('frozen-tests workflow', () => {
  it('[WF-01] the check runs on every event that can change its answer (valid)', () => {
    const events = entryOf(linesOf(workflowText()), /^on:\s*$/u);
    const pullRequest = entryOf(events, /^\s+pull_request:\s*$/u);
    expect(listOf(pullRequest, 'branches')).toStrictEqual(['main']);
    containsAll(listOf(pullRequest, 'types'), EVENT_TYPES);
  });

  it('[WF-02] pull request data reaches the gate step only through its environment (valid)', () => {
    const lines = linesOf(workflowText());
    const environment = entryOf(gateStepLines(), /^\s*(?:- )?env:\s*$/u).map((line) => line.trim());
    for (const [expression, variable] of ENVIRONMENT_ONLY) {
      const assignment = `${variable}: \${{ ${expression} }}`;
      const using = lines.filter((line) => line.includes(expression)).map((line) => line.trim());
      expect(environment).toContain(assignment);
      expect(using).toStrictEqual([assignment]);
    }
    expect(lines.filter((line) => line.includes(EVENT_BASE_SHA))).toStrictEqual([]);
    expect(gateStepScript()).not.toContain('${' + '{');
  });

  it('[WF-03] the gate and its base come from the tip of the base branch (valid)', () => {
    const script = expandGateFolder(gateStepScript()).replaceAll(/[ \t]*>[ \t]*/gu, ' > ');
    const resolved = script.search(TIP_ASSIGNMENT);
    const run = script.indexOf(
      `BASE_SHA="$base_tip" node "${RUNNER_GATE_DIR}/check-pr-frozen.mjs"`,
    );
    expect(resolved).toBeGreaterThan(-1);
    expect(run).toBeGreaterThan(resolved);
    const copy = script.indexOf(
      `git show "$base_tip:${BUNDLE_PATH}" > "${RUNNER_GATE_DIR}/${path.posix.basename(BUNDLE_PATH)}"`,
    );
    expect(copy).toBeGreaterThan(resolved);
    expect(copy).toBeLessThan(run);
  });

  it('[WF-05] the workflow is locked down and has the required check name (valid)', () => {
    const text = workflowText();
    expect(text).toMatch(/^permissions:\n +contents: read$/mu);
    expect(text).not.toMatch(/:\s*write\b/u);
    const actions = linesOf(text).filter((line) => line.includes('uses:'));
    expect(actions.length).toBeGreaterThan(0);
    for (const line of actions) {
      expect(line).toMatch(/uses:\s*\S+@[0-9a-f]{40}\s+#\s*v\d/u);
    }
    const job = frozenTestsJob();
    expect(job.map((line) => line.trimEnd())).toContain('    name: frozen-tests');
    const checkout = stepHolding(job, /uses:\s*actions\/checkout@/u);
    const inputs = entryOf(checkout, /^\s*(?:- )?with:\s*$/u);
    expect(inputs.some((line) => HEAD_REF.test(line))).toBe(true);
    expect(inputs.some((line) => FULL_HISTORY.test(line))).toBe(true);
    expect(gateStepScript()).toContain('check-pr-frozen.mjs');
  });

  it('[WF-07] [regression] the gate cannot be skipped and its failure fails the required check (valid, invalid)', () => {
    const text = workflowText();
    expect(gateWeaknesses(text)).toStrictEqual([]);
    for (const [weakened, report] of weakenedWorkflows(text)) {
      expect(weakened).not.toBe(text);
      expect(gateWeaknesses(weakened)).toStrictEqual([report]);
    }
  });
});

describe('frozen-tests gate step', () => {
  it('[WF-04a] an event base that predates the gate runs the gate of the base branch tip (valid)', () => {
    const clone = makeClone();
    const event = pushMain(clone, { 'README.md': 'base\n' });
    pushMain(clone, gateFiles('tip gate', 3));
    branchOff(clone, event, { [SOURCE]: 'export const a = 1;\n' });
    expectEnding(runStep(clone, event), 3, 'tip gate');
  });

  it('[WF-04b] the gate receives the tip of the base branch as BASE_SHA (valid)', () => {
    const clone = makeClone();
    const event = pushMain(clone, { [BUNDLE_PATH]: PRINT_BASE_SHA });
    const tip = pushMain(clone, { 'README.md': 'next\n' });
    branchOff(clone, event, { [SOURCE]: 'export const a = 1;\n' });
    const result = runStep(clone, event);
    expectEnding(result, 0, tip);
    expect(result.output).not.toContain(event);
  });

  it('[WF-04c] a base branch without the gate fails, also for a pull request that adds it (invalid)', () => {
    noGateOnBranch({ [SOURCE]: 'export const a = 1;\n' });
    noGateOnBranch({
      [BUNDLE_PATH]: fakeGate('head gate', 0),
      [WORKFLOW_PATH]: 'name: frozen-tests\n',
    });
  });

  it('[WF-04d] neither the head copy nor the copy at the event base replaces the tip copy (valid)', () => {
    const clone = makeClone();
    const event = pushMain(clone, gateFiles('base gate', 3));
    pushMain(clone, gateFiles('tip gate', 4));
    branchOff(clone, event, gateFiles('head gate', 0));
    expectOnlyTipGate(runStep(clone, event), 4);
  });

  it('[WF-04e] a base branch that cannot be resolved fails (exceptional)', () => {
    const clone = makeClone();
    const event = pushMain(clone, gateFiles('base gate', 0));
    branchOff(clone, event, gateFiles('head gate', 0));
    const result = runStep(clone, event, { baseRef: 'gone' });
    expectEnding(
      result,
      1,
      '::error::base branch gone is not available in the checkout; the checkout step needs the full history (fetch-depth: 0)',
    );
    expect(result.output).not.toContain('base gate');
    expect(result.output).not.toContain('head gate');
  });

  it('[WF-04f] a tag named like the remote branch does not replace the base branch tip (exceptional)', () => {
    const clone = makeClone();
    const event = pushMain(clone, gateFiles('base gate', 2));
    pushMain(clone, gateFiles('tip gate', 3));
    branchOff(clone, event, gateFiles('head gate', 0));
    git(clone.cwd, ['tag', 'origin/main', 'HEAD']);
    expectOnlyTipGate(runStep(clone, event), 3);
  });

  it('[WF-06a] a RED-SHA that reached the base branch after the fork is refused (invalid)', () => {
    const clone = makeClone();
    const event = pushMain(clone, realGate());
    const onBase = pushMain(clone, { 'README.md': 'next\n' });
    branchOff(clone, event, { [SOURCE]: 'export const a = 1;\n' });
    mergeBaseBranch(clone);
    const result = runStep(clone, event, { body: baseline(onBase) });
    expectEnding(result, 1, refusedBaseline(onBase));
  });

  it('[WF-06b] frozen files that a merge of the base branch brought need no RED-SHA (valid)', () => {
    const clone = makeClone();
    const event = pushMain(clone, realGate());
    pushMain(clone, { [MAIN_SPEC]: 'main y\n' });
    branchOff(clone, event, { [SOURCE]: 'export const a = 1;\n' });
    mergeBaseBranch(clone);
    expectEnding(runStep(clone, event), 0, NOT_NEEDED_NOTICE);
  });

  it('[WF-06c] after a merge of the base branch only the own frozen change is reported (exceptional)', () => {
    const clone = makeClone();
    const event = pushMain(clone, realGate());
    const red = branchOff(clone, event, { [RED_SPEC]: 'red a\n' });
    pushMain(clone, { [MAIN_SPEC]: 'main y\n' });
    mergeBaseBranch(clone);
    commit(clone.cwd, 'green', { [RED_SPEC]: 'weakened\n' });
    const result = runStep(clone, event, { body: baseline(red) });
    expectEnding(result, 1, changedSince(red));
    expectListed(result, [RED_SPEC]);
    expect(linesOf(result.output)).not.toContain(MAIN_SPEC);
  });
});

interface Scene {
  readonly cwd: string;
  readonly variables: Variables;
}

function moveOnlyScene(edited: boolean): Scene {
  const repo = makeRepo();
  git(repo.cwd, ['checkout', '-q', '-b', 'move-only', repo.baseSha]);
  stageMove(repo.cwd, BASE_SPEC, MOVED_BASE_SPEC);
  commit(repo.cwd, 'move a spec', edited ? { [MOVED_BASE_SPEC]: EDITED_TEXT } : {});
  return { cwd: repo.cwd, variables: ready(PLAIN_BODY, repo.baseSha) };
}

function movedRedScene(edited: boolean): Scene {
  const repo = makeRepo();
  stageMove(repo.cwd, RED_SPEC, MOVED_RED_SPEC);
  commit(repo.cwd, 'move the RED spec', edited ? { [MOVED_RED_SPEC]: EDITED_TEXT } : {});
  return { cwd: repo.cwd, variables: ready(baseline(repo.redSha), repo.baseSha) };
}

function inheritedScene(ownCopy: boolean): Scene {
  const repo = makeRepo();
  const tip = mergeMainWith(repo, () =>
    ownCopy
      ? remove(repo.cwd, 'main deletes a spec', [BASE_SPEC])
      : move(repo.cwd, 'main moves a spec', [[BASE_SPEC, MAIN_MOVED_SPEC]]),
  );
  if (ownCopy) commit(repo.cwd, 'own copy of the spec main deleted', { [OWN_COPY]: BASE_TEXT });
  return { cwd: repo.cwd, variables: ready(baseline(repo.redSha), tip) };
}

function bundleCopy(): string {
  const file = path.join(realpathSync(tempDir('pr-frozen-bundle-')), path.basename(BUNDLE_FILE));
  copyFileSync(BUNDLE_FILE, file);
  return file;
}

describe('frozen-tests gate bundle', () => {
  it('[WF-08] the bundle alone in an empty folder answers like the source on the move scenes (valid, invalid)', () => {
    const scenes = [
      moveOnlyScene(false),
      moveOnlyScene(true),
      movedRedScene(false),
      movedRedScene(true),
      inheritedScene(true),
      inheritedScene(false),
    ];
    const bundle = bundleCopy();
    for (const { cwd, variables } of scenes) {
      const fromSource = runProcess(execPath, [...NODE_ARGS, GATE_SCRIPT], cwd, variables);
      const fromBundle = runProcess(execPath, [bundle], cwd, variables);
      expect(fromBundle).toStrictEqual(fromSource);
    }
  });

  it('[WF-09] the bundle runs the pull request gate once and prints no usage line of the local gate (invalid)', () => {
    const repo = makeRepo();
    const variables = { PR_BODY: PLAIN_BODY, PR_DRAFT: 'true', BASE_SHA: repo.baseSha };
    const result = runProcess(execPath, [bundleCopy()], repo.cwd, variables);
    expectEnding(result, 0, DRAFT_NOTICE);
    expect(result.output).not.toContain(USAGE_LINE);
  });
});
