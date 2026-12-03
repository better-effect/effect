/*
@tools @ci
Feature: frozen-tests check on pull requests
  Every pull request to main gets a check run named "frozen-tests". It proves that no frozen path
  changed since the RED commit that RED review recorded as a "RED-SHA:" line in the pull request body
  (set-up item S-2, AGENTS.md section 3). The gate is "node tools/scripts/check-pr-frozen.ts". It reads
  PR_BODY, PR_DRAFT and BASE_SHA from the environment and runs inside a checkout of the pull request head.
  Trust boundary: the workflow runs the copies of the two gate scripts taken from the base commit,
  never the copies of the pull request under test.
  There is one exemption: a frozen path that RED never touched, that main changed after RED, and whose
  whole tree entry (mode, type and id, or its absence) at HEAD is the one inherited from main.
  The bootstrap step of the workflow has four outcomes: a notice while the gate is not on main yet
  [WF-04a], an error for an unavailable base [WF-04b], an error for a base that predates the gate [WF-04c],
  and otherwise the run of the base copy with its exit code [WF-04d].
  The gate step is the step with the id "frozen-gate" of the job "frozen-tests", the required check; a
  step of any other job does not count as the gate step.
  The gate cases run its command line in throwaway git repositories. The workflow cases read the file
  as text or run its gate step with bash. This is repository tooling with no upstream behaviour
  (ST-46), so no scenario has a @B- or @upstream tag.

  Background:
    Given a repository whose "main" holds the commit "base" with "src/a.ts" and "other/test/x.spec.ts"
    And a branch "issue-1" with a RED commit that adds "pkg/test/a.spec.ts" and "pkg/test/b.spec.ts"

  Scenario: [PF-00] the gate script exists (valid)
    Given the repository
    Then "tools/scripts/check-pr-frozen.ts" exists

  Scenario: [PF-01] a draft pull request without a baseline passes (valid)
    Given a draft pull request whose body has no "RED-SHA:" line
    When the gate runs
    Then it exits 0 and prints "draft pull request without RED-SHA: frozen paths are not locked yet"

  Scenario: [PF-02] a ready pull request that changes no frozen path needs no baseline (valid)
    Given a ready pull request without a "RED-SHA:" line whose branch changes only "src/a.ts" against its base
    When the gate runs
    Then it exits 0 and prints "no frozen path changed; no RED-SHA needed"

  Scenario: [PF-03] a ready pull request with frozen changes and no baseline line fails (invalid)
    Given a ready pull request without a "RED-SHA:" line that adds frozen paths against its base
    When the gate runs
    Then it exits 1, lists the paths and prints "a ready pull request that changes frozen paths needs a RED-SHA line from RED review"

  Scenario: [PF-04] a malformed baseline line counts as no baseline (invalid)
    Given a ready pull request whose body says "RED-SHA: tbd" and that adds frozen paths against its base
    When the gate runs
    Then it exits 1, lists the paths and prints "a ready pull request that changes frozen paths needs a RED-SHA line from RED review"

  Scenario: [PF-05] only other files changed after the RED commit (valid)
    Given a body with Windows line ends whose "RED-SHA:" line names the RED commit, and a later commit
    that changes only "src/a.ts"
    When the gate runs
    Then it exits 0 and prints "frozen paths unchanged since" with the short sha

  Scenario: [PF-06] a spec, a fixture or a feature file changed after the RED commit fails (invalid)
    Given a "RED-SHA:" line that names the RED commit
    And a later commit that changes "pkg/test/a.spec.ts" and adds "pkg/fixtures/f.json" and "ai-plans/bdd/x/a.feature.md"
    When the gate runs
    Then it exits 1, prints "frozen paths changed since" with the short sha and lists the three files

  Scenario: [PF-07] a frozen change inherited unchanged from main is exempt (valid)
    Given main changed "other/test/x.spec.ts" after the RED commit and the branch merged main
    When the gate runs with the new tip of main as the base
    Then it exits 0 and prints "frozen paths unchanged since" with the short sha

  Scenario: [PF-08] a baseline outside the history of the head fails (invalid)
    Given a "RED-SHA:" line, written in upper case, that names a commit of an unrelated branch
    When the gate runs
    Then it exits 1 and prints "RED-SHA <sha> is not in the history of the pull request head" with the sha in lower case

  Scenario: [PF-09] a baseline the repository does not know is an error (exceptional)
    Given a "RED-SHA:" line that names "ffffffffffffffffffffffffffffffffffffffff"
    When the gate runs
    Then it exits 2 and prints "unknown commit ffffffffffffffffffffffffffffffffffffffff"

  Scenario: [PF-10] two different baseline lines are an error (exceptional)
    Given a body with two "RED-SHA:" lines that name different commits
    When the gate runs
    Then it exits 2 and one line of the message names "RED-SHA" and says that the lines conflict
    ("two", "different", "conflicting", "multiple" or "more than one")

  Scenario: [PF-11] a missing base sha is an error (exceptional)
    Given no BASE_SHA in the environment
    When the gate runs
    Then it exits 2 and one line of the message names "BASE_SHA" and says that it is missing
    ("missing", "not set", "unset" or "required")

  Scenario: [PF-12] a RED test deleted after the RED commit fails (invalid)
    Given a "RED-SHA:" line that names the RED commit, and a later commit that deletes "pkg/test/b.spec.ts"
    When the gate runs
    Then it exits 1, prints "frozen paths changed since" with the short sha and lists "pkg/test/b.spec.ts"

  Scenario: [PF-13] a merge of main never hides a later change of a RED spec (invalid)
    Given the branch merged main as in PF-07 and a later commit changes "pkg/test/a.spec.ts"
    When the gate runs
    Then it exits 1, lists "pkg/test/a.spec.ts" and does not list "other/test/x.spec.ts"

  Scenario: [PF-14] a path that the RED commit touched is never exempt (invalid)
    Given the RED commit changed "other/test/x.spec.ts", main changed it differently and the merge kept the version of main
    When the gate runs
    Then it exits 1, prints "frozen paths changed since" with the short sha and lists "other/test/x.spec.ts"

  Scenario: [PF-15] a mode change of an inherited file fails (invalid)
    Given the branch merged main as in PF-07 and a later commit only makes "other/test/x.spec.ts" executable
    When the gate runs
    Then it exits 1, prints "frozen paths changed since" with the short sha and lists "other/test/x.spec.ts"

  Scenario: [PF-16] paths with non-ASCII names are read, matched and reported as stored (valid, invalid)
    Given a ready pull request without a baseline whose RED commit also adds "ai-plans/bdd/x/é.feature.md"
    When the gate runs
    Then it exits 1 and standard output has that path as a line of its own, with no quote and no octal escape
    Given a baseline on a RED commit that also adds "pkg/é.spec.ts", and a later commit that changes it
    When the gate runs
    Then it exits 1 and standard output has that path as a line of its own, with no quote and no octal escape
    Given "base" also holds "other/test/ü.spec.ts", main changed it after the RED commit and the branch merged main
    When the gate runs with the baseline
    Then it exits 0

  Scenario: [PF-17] a baseline from the history of the base branch fails (invalid)
    Given a "RED-SHA:" line that names the commit "base", which the head contains
    When the gate runs
    Then it exits 1 and prints "RED-SHA <sha> is in the history of the base branch; it must name the RED commit of this pull request"

  Scenario: [WF-01] the check runs on every event that can change its answer (valid)
    Given the workflow ".github/workflows/frozen-tests.yml"
    Then its "on.pull_request" block limits it to the branch "main"
    And the same block lists the types for opened, pushed, reopened, edited, marked ready and converted to draft

  Scenario: [WF-02] pull request data reaches the gate step only through its environment (valid)
    Given the workflow ".github/workflows/frozen-tests.yml"
    Then the "env" block of the gate step in the job "frozen-tests" sets PR_BODY, PR_DRAFT, BASE_SHA and BASE_REF
    from the body, draft flag, base sha and base ref
    And those four expressions appear on no other line of the workflow
    And the script of the gate step holds no workflow expression

  Scenario: [WF-03] the gate runs the copies from the base commit (valid)
    Given the script of the gate step in the job "frozen-tests"
    Then it writes "tools/scripts/check-pr-frozen.ts" and "tools/scripts/check-tests-frozen.ts" of "$BASE_SHA" into "$RUNNER_TEMP/gate" with "git show"
    And only then runs "node" on the copy of "check-pr-frozen.ts" in that folder

  Scenario: [WF-04a] bootstrap passes with a notice while the gate is not on main (valid)
    Given a verified base without the gate script, an "origin/main" without it, and a head that adds the script and the workflow
    When the script of the gate step runs with bash
    Then it exits 0 and prints "::notice::frozen-tests gate is not on the base branch yet (bootstrap)"

  Scenario: [WF-04b] an unavailable base is an error, never a bootstrap (exceptional)
    Given BASE_SHA "ffffffffffffffffffffffffffffffffffffffff", which neither the clone nor origin has
    When the script of the gate step runs with bash
    Then it exits 1 and prints "::error::base commit <sha> is not available after fetch"

  Scenario: [WF-04c] a base that predates the gate is an error on any other pull request (invalid)
    Given a verified base without the gate script
    And a head that adds neither file, a head that adds only the script, or an "origin/main" that already has the gate
    When the script of the gate step runs with bash
    Then it exits 1 and prints "::error::base commit <sha> predates the frozen-tests gate and this pull request does not add it"
    And it says "push a commit, or edit or reopen the pull request, so the check gets the current base"

  Scenario: [WF-04d] the copy from the base commit runs and its exit code is passed on (valid)
    Given a base whose gate script prints "base gate" and sets exit code 3, and a head whose script prints "head gate"
    When the script of the gate step runs with bash
    Then the output holds "base gate" and not "head gate", and the step exits 3

  Scenario: [WF-05] the workflow is locked down and has the required check name (valid)
    Given the workflow ".github/workflows/frozen-tests.yml"
    Then its permissions are "contents: read" only
    And every action is pinned to a 40 character commit sha with a version comment
    And the checkout step of the job "frozen-tests" takes, under "with", the head sha of the pull request
    and "fetch-depth: 0"
    And that job is named "frozen-tests" and holds the gate step

Unit tests are generated from this BDD description.
*/

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env, execPath } from 'node:process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';

const GATE_SCRIPT = fileURLToPath(new URL('../check-pr-frozen.ts', import.meta.url));
const WORKFLOW_FILE = fileURLToPath(
  new URL('../../../.github/workflows/frozen-tests.yml', import.meta.url),
);

const GATE_PATH = 'tools/scripts/check-pr-frozen.ts';
const HELPER_PATH = 'tools/scripts/check-tests-frozen.ts';
const WORKFLOW_PATH = '.github/workflows/frozen-tests.yml';
const RUNNER_GATE_DIR = '$RUNNER_TEMP/gate';

const SOURCE = 'src/a.ts';
const BASE_SPEC = 'other/test/x.spec.ts';
const RED_SPEC = 'pkg/test/a.spec.ts';
const SECOND_RED_SPEC = 'pkg/test/b.spec.ts';
const ACCENT_FEATURE = 'ai-plans/bdd/x/é.feature.md';
const ACCENT_SPEC = 'pkg/é.spec.ts';
const ACCENT_BASE_SPEC = 'other/test/ü.spec.ts';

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
const ENVIRONMENT_ONLY: readonly (readonly [string, string])[] = [
  ['github.event.pull_request.body', 'PR_BODY'],
  ['github.event.pull_request.draft', 'PR_DRAFT'],
  ['github.event.pull_request.base.sha', 'BASE_SHA'],
  ['github.event.pull_request.base.ref', 'BASE_REF'],
];

const DRAFT_NOTICE = 'draft pull request without RED-SHA: frozen paths are not locked yet';
const NOT_NEEDED_NOTICE = 'no frozen path changed; no RED-SHA needed';
const NEEDS_BASELINE =
  'a ready pull request that changes frozen paths needs a RED-SHA line from RED review';
const BOOTSTRAP_NOTICE = '::notice::frozen-tests gate is not on the base branch yet (bootstrap)';
const CONFLICTING_LINES = /\b(?:two|different|conflicting|multiple|more than one)\b/iu;
const SAID_MISSING = /\b(?:missing|not set|unset|required)\b/iu;
const HEAD_REF = /^\s*ref:\s*\$\{\{\s*github\.event\.pull_request\.head\.sha\s*\}\}\s*(?:#.*)?$/u;
const FULL_HISTORY = /^\s*fetch-depth:\s*0\s*(?:#.*)?$/u;
const STALE_BASE_TRIGGER =
  'push a commit, or edit or reopen the pull request, so the check gets the current base';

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

/**
 * The environment of every fixture process: no inherited `GIT_*` or gate variable, and no global or
 * system git config, so a developer's hooks, ignore file or CI variables cannot reach a case.
 */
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

/** Writes and stages the given files only, so a mode set in the index survives the commit. */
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

/** Commits on `main` and merges it into the issue branch; returns the new tip of `main`. */
function mergeMain(repo: Repo, files: Files, strategy: readonly string[] = []): string {
  git(repo.cwd, ['checkout', '-q', 'main']);
  const tip = commit(repo.cwd, 'main moves', files);
  git(repo.cwd, ['checkout', '-q', 'issue-1']);
  git(repo.cwd, ['merge', '-q', '--no-ff', '--no-edit', ...strategy, 'main']);
  return tip;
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
  return runProcess(execPath, [GATE_SCRIPT], cwd, variables);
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

function linesOf(text: string): readonly string[] {
  return text.split(/\r?\n/u);
}

function expectEnding(result: ProcessResult, status: number, message: string): void {
  expect(result.output).toContain(message);
  expect(result.status).toBe(status);
}

/** One line of the output names `subject` and also says what is wrong with it. */
function expectDiagnosis(result: ProcessResult, subject: string, wrong: RegExp): void {
  const naming = linesOf(result.output).filter((line) => line.includes(subject));
  expect(naming).toEqual(expect.arrayContaining([expect.stringMatching(wrong)]));
  expect(result.status).toBe(2);
}

function expectListed(result: ProcessResult, paths: readonly string[]): void {
  expect(linesOf(result.output)).toEqual(expect.arrayContaining([...paths]));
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

  it('[PF-06] a spec, a fixture or a feature file changed after the RED commit fails (invalid)', () => {
    const repo = makeRepo();
    const changed: Files = {
      [RED_SPEC]: 'weakened\n',
      'pkg/fixtures/f.json': '{}\n',
      'ai-plans/bdd/x/a.feature.md': 'Feature: x\n',
    };
    commit(repo.cwd, 'green', changed);
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, Object.keys(changed));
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

  it('[PF-14] a path that the RED commit touched is never exempt (invalid)', () => {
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
    const unlocked = makeRepo({ red: { [ACCENT_FEATURE]: 'Feature: accent\n' } });
    expectStoredName(runGate(unlocked.cwd, ready(PLAIN_BODY, unlocked.baseSha)), ACCENT_FEATURE);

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
    expectEnding(
      result,
      1,
      `RED-SHA ${repo.baseSha} is in the history of the base branch; it must name the RED commit of this pull request`,
    );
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

/** The lines up to the first YAML content line that is indented no deeper than `limit`. */
function deeperThan(lines: readonly string[], limit: number): readonly string[] {
  const end = lines.findIndex((line) => isContent(line) && indentOf(line) <= limit);
  return end < 0 ? lines : lines.slice(0, end);
}

/** The column where the key of a line starts, behind a list dash if there is one. */
function keyColumn(line: string): number {
  return indentOf(line) + (line.trimStart().startsWith('- ') ? 2 : 0);
}

/** The first line that matches `key` and the lines nested under it. */
function entryOf(lines: readonly string[], key: RegExp): readonly [string, ...string[]] {
  const at = lines.findIndex((line) => key.test(line));
  const head = lines[at];
  if (head === undefined) {
    throw new Error(`the workflow has no line that matches ${key.source}`);
  }
  return [head, ...deeperThan(lines.slice(at + 1), keyColumn(head))];
}

/** The list step that holds the first line matching `marker`. */
function stepHolding(lines: readonly string[], marker: RegExp): readonly string[] {
  const at = lines.findIndex((line) => marker.test(line));
  const start = lines.slice(0, at + 1).findLastIndex((line) => line.trimStart().startsWith('- '));
  const first = lines[start];
  if (at < 0 || first === undefined) {
    throw new Error(`the workflow has no step with a line that matches ${marker.source}`);
  }
  return [first, ...deeperThan(lines.slice(start + 1), indentOf(first))];
}

/** The gate step, looked for only in the job whose result is the required check. */
function gateStepLines(): readonly string[] {
  return stepHolding(frozenTestsJob(), /^\s*(?:- )?id:\s*frozen-gate\s*$/u);
}

/** The `run: |` block of the gate step, with its common indent removed. */
function gateStepScript(): string {
  const step = gateStepLines();
  const run = step.findIndex((line) => /^\s*(?:- )?run:\s*\|[-+]?\s*$/u.test(line));
  const key = step[run];
  if (key === undefined) {
    throw new Error('the gate step has no "run: |" block');
  }
  const body = deeperThan(step.slice(run + 1), key.indexOf('run:'));
  const common = Math.min(...body.filter((line) => line.trim() !== '').map(indentOf));
  return `${body
    .map((line) => line.slice(common))
    .join('\n')
    .trimEnd()}\n`;
}

/** Replaces a `$gate` shell variable by the folder it is set to, when the script sets it. */
function expandGateFolder(script: string): string {
  return script.includes(`gate="${RUNNER_GATE_DIR}"`)
    ? script.replaceAll(/\$\{gate\}|\$gate\b/gu, () => RUNNER_GATE_DIR)
    : script;
}

/** The entries of the list under `key`, written inline or one per line. */
function listOf(lines: readonly string[], key: string): readonly string[] {
  const [head, ...nested] = entryOf(lines, new RegExp(`^\\s*${key}:`, 'u'));
  const inline = /\[(?<list>[^\]]*)\]/u.exec(head)?.groups?.['list'];
  const entries =
    inline === undefined
      ? nested.filter(isContent).map((line) => line.replace(/^\s*-/u, ''))
      : inline.split(',');
  return entries.map((entry) => entry.trim().replaceAll(/["']/gu, '')).filter(Boolean);
}

function frozenTestsJob(): readonly string[] {
  const jobs = entryOf(linesOf(workflowText()), /^jobs:\s*$/u);
  return entryOf(jobs, /^ {2}frozen-tests:\s*$/u);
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
  const sha = commit(clone.cwd, 'main', files);
  git(clone.cwd, ['push', '-q', 'origin', 'HEAD:main']);
  return sha;
}

function branchOff(clone: Clone, start: string, files: Files): void {
  git(clone.cwd, ['checkout', '-q', '-b', 'issue-1', start]);
  commit(clone.cwd, 'pull request', files);
}

function fakeGate(text: string, code: number): string {
  return `process.stdout.write('${text}'); process.exitCode = ${String(code)};\n`;
}

function runStep(clone: Clone, baseSha: string): ProcessResult {
  const script = path.join(clone.runnerTemp, 'step.sh');
  writeFileSync(script, gateStepScript());
  return runProcess('bash', ['-e', script], clone.cwd, {
    BASE_SHA: baseSha,
    BASE_REF: 'main',
    RUNNER_TEMP: clone.runnerTemp,
  });
}

function staleBase(files: Files, mainGainsGate: boolean): void {
  const clone = makeClone();
  const base = pushMain(clone, { 'README.md': 'base\n' });
  if (mainGainsGate) {
    pushMain(clone, { [GATE_PATH]: fakeGate('main gate', 0) });
  }
  branchOff(clone, base, files);
  const result = runStep(clone, base);
  expectEnding(
    result,
    1,
    `::error::base commit ${base} predates the frozen-tests gate and this pull request does not add it`,
  );
  expect(result.output).toContain(STALE_BASE_TRIGGER);
  expect(result.output).not.toContain(BOOTSTRAP_NOTICE);
}

describe('frozen-tests workflow', () => {
  it('[WF-01] the check runs on every event that can change its answer (valid)', () => {
    const events = entryOf(linesOf(workflowText()), /^on:\s*$/u);
    const pullRequest = entryOf(events, /^\s+pull_request:\s*$/u);
    expect(listOf(pullRequest, 'branches')).toEqual(['main']);
    expect(listOf(pullRequest, 'types')).toEqual(expect.arrayContaining([...EVENT_TYPES]));
  });

  it('[WF-02] pull request data reaches the gate step only through its environment (valid)', () => {
    const lines = linesOf(workflowText());
    const environment = entryOf(gateStepLines(), /^\s*(?:- )?env:\s*$/u).map((line) => line.trim());
    for (const [expression, variable] of ENVIRONMENT_ONLY) {
      const assignment = `${variable}: \${{ ${expression} }}`;
      const using = lines.filter((line) => line.includes(expression)).map((line) => line.trim());
      expect(environment).toContain(assignment);
      expect(using).toEqual([assignment]);
    }
    expect(gateStepScript()).not.toContain('${' + '{');
  });

  it('[WF-03] the gate runs the copies from the base commit (valid)', () => {
    const script = expandGateFolder(gateStepScript()).replaceAll(/[ \t]*>[ \t]*/gu, ' > ');
    const run = script.indexOf(`node "${RUNNER_GATE_DIR}/check-pr-frozen.ts"`);
    expect(run).toBeGreaterThan(-1);
    for (const file of [GATE_PATH, HELPER_PATH]) {
      const copy = script.indexOf(
        `git show "$BASE_SHA:${file}" > "${RUNNER_GATE_DIR}/${path.posix.basename(file)}"`,
      );
      expect(copy).toBeGreaterThan(-1);
      expect(copy).toBeLessThan(run);
    }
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
    expect(inputs).toEqual(expect.arrayContaining([expect.stringMatching(HEAD_REF)]));
    expect(inputs).toEqual(expect.arrayContaining([expect.stringMatching(FULL_HISTORY)]));
    expect(gateStepScript()).toContain('check-pr-frozen.ts');
  });
});

describe('frozen-tests bootstrap step', () => {
  it('[WF-04a] bootstrap passes with a notice while the gate is not on main (valid)', () => {
    const clone = makeClone();
    const base = pushMain(clone, { 'README.md': 'base\n' });
    branchOff(clone, base, {
      [GATE_PATH]: fakeGate('head gate', 1),
      [WORKFLOW_PATH]: 'name: frozen-tests\n',
    });
    const result = runStep(clone, base);
    expectEnding(result, 0, BOOTSTRAP_NOTICE);
    expect(result.output).not.toContain('head gate');
  });

  it('[WF-04b] an unavailable base is an error, never a bootstrap (exceptional)', () => {
    const clone = makeClone();
    const base = pushMain(clone, { 'README.md': 'base\n' });
    branchOff(clone, base, {
      [GATE_PATH]: fakeGate('head gate', 0),
      [WORKFLOW_PATH]: 'name: frozen-tests\n',
    });
    const result = runStep(clone, UNKNOWN_SHA);
    expectEnding(result, 1, `::error::base commit ${UNKNOWN_SHA} is not available after fetch`);
    expect(result.output).not.toContain(BOOTSTRAP_NOTICE);
  });

  it('[WF-04c] a base that predates the gate is an error on any other pull request (invalid)', () => {
    const both: Files = {
      [GATE_PATH]: fakeGate('head gate', 0),
      [WORKFLOW_PATH]: 'name: frozen-tests\n',
    };
    staleBase({ [SOURCE]: 'export const a = 1;\n' }, false);
    staleBase({ [GATE_PATH]: fakeGate('head gate', 0) }, false);
    staleBase(both, true);
  });

  it('[WF-04d] the copy from the base commit runs and its exit code is passed on (valid)', () => {
    const clone = makeClone();
    const base = pushMain(clone, {
      [GATE_PATH]: fakeGate('base gate', 3),
      [HELPER_PATH]: 'export {};\n',
    });
    branchOff(clone, base, { [GATE_PATH]: fakeGate('head gate', 0) });
    const result = runStep(clone, base);
    expectEnding(result, 3, 'base gate');
    expect(result.output).not.toContain('head gate');
  });
});
