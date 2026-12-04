/*
@tools @ci
Feature: frozen-tests check on pull requests
  Every pull request to main gets a check run named "frozen-tests". It proves that no frozen path
  changed since the RED commit that RED review recorded as a "RED-SHA:" line in the pull request body
  (set-up item S-2, AGENTS.md section 3). The gate is "node tools/scripts/check-pr-frozen.ts". It reads
  PR_BODY, PR_DRAFT and BASE_SHA from the environment and runs inside a checkout of the pull request head.
  Trust boundary: the workflow runs the copies of the two gate scripts taken from the tip of the base
  branch in its checkout, never the copies of the pull request under test, and gives the gate that tip
  as BASE_SHA. It does not use the base commit of the event, which can be older than the gate, than a
  later fix of it, or than base commits the head already holds.
  Below, "the tip" is the commit of "refs/remotes/origin/<base branch>" in the checkout, and "the event
  commit" is an older commit of that branch, from which the head forked.
  There is one exemption: a frozen path that RED never touched, that main changed after RED, and whose
  whole tree entry (mode, type and id, or its absence) at HEAD is the one inherited from main.
  The gate step of the workflow has these outcomes: the run of the copy from the base branch tip with
  its exit code and that tip as BASE_SHA [WF-04a] [WF-04b] [WF-04d] [WF-04f], an error for a base branch
  without the gate [WF-04c], and an error for a base branch that cannot be resolved [WF-04e]. With the
  real gate scripts it refuses a RED-SHA from the base branch [WF-06a] and judges only what the pull
  request changed itself [WF-06b] [WF-06c].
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
    Then the "env" block of the gate step in the job "frozen-tests" sets PR_BODY, PR_DRAFT and BASE_REF
    from the body, draft flag and base ref
    And those three expressions appear on no other line of the workflow
    And no line of the workflow holds "github.event.pull_request.base.sha"
    And the script of the gate step holds no workflow expression

  Scenario: [WF-03] the gate and its base come from the tip of the base branch (valid)
    Given the script of the gate step in the job "frozen-tests"
    Then it sets "base_tip" from "refs/remotes/origin/$BASE_REF^{commit}" with "git rev-parse --verify"
    And it then writes "tools/scripts/check-pr-frozen.ts" and "tools/scripts/check-tests-frozen.ts" of "$base_tip"
    into "$RUNNER_TEMP/gate" with "git show"
    And only then runs "node" on the copy of "check-pr-frozen.ts" in that folder with BASE_SHA set to "$base_tip"

  Scenario: [WF-04a] an event base that predates the gate runs the gate of the base branch tip (valid)
    Given an event commit without the gate script and a tip that holds a gate which prints "tip gate" and sets exit code 3
    When the script of the gate step runs with bash
    Then the output holds "tip gate" and the step exits 3

  Scenario: [WF-04b] the gate receives the tip of the base branch as BASE_SHA (valid)
    Given a base branch whose gate prints its BASE_SHA, one commit on that branch after the event commit,
    and an environment whose BASE_SHA names the event commit
    When the script of the gate step runs with bash
    Then the output holds the tip and not the event commit

  Scenario: [WF-04c] a base branch without the gate fails, also for a pull request that adds it (invalid)
    Given a base branch without the gate script
    And a head that adds neither file, or a head that adds the script and the workflow
    When the script of the gate step runs with bash
    Then it exits 1 and prints "::error::base branch main does not hold the frozen-tests gate; restore tools/scripts/check-pr-frozen.ts on that branch"
    And the copy of the head does not run
    And no line advises a push, an edit or a reopen

  Scenario: [WF-04d] neither the head copy nor the copy at the event base replaces the tip copy (valid)
    Given a gate at the event commit that prints "base gate" and sets exit code 3, a gate on the tip that
    prints "tip gate" and sets exit code 4, and a head whose gate prints "head gate"
    When the script of the gate step runs with bash
    Then the step exits 4 and the output holds "tip gate", not "base gate" and not "head gate"

  Scenario: [WF-04e] a base branch that cannot be resolved fails (exceptional)
    Given BASE_REF "gone", which origin does not have
    When the script of the gate step runs with bash
    Then it exits 1 and prints "::error::base branch gone is not available in the checkout; the checkout step needs the full history (fetch-depth: 0)"
    And no copy of the gate runs

  Scenario: [WF-04f] a tag named like the remote branch does not replace the base branch tip (exceptional)
    Given a gate at the event commit that sets exit code 2, a gate on the tip that prints "tip gate" and
    sets exit code 3, a head whose gate prints "head gate", and a tag "origin/main" on the head commit
    When the script of the gate step runs with bash
    Then the step exits 3 and the output holds "tip gate", not "base gate" and not "head gate"

  Scenario: [WF-05] the workflow is locked down and has the required check name (valid)
    Given the workflow ".github/workflows/frozen-tests.yml"
    Then its permissions are "contents: read" only
    And every action is pinned to a 40 character commit sha with a version comment
    And the checkout step of the job "frozen-tests" takes, under "with", the head sha of the pull request
    and "fetch-depth: 0"
    And that job is named "frozen-tests" and holds the gate step

  Scenario: [WF-07] [regression] the gate cannot be skipped and its failure fails the required check (valid, invalid)
    Given the workflow ".github/workflows/frozen-tests.yml"
    Then the job "frozen-tests" has no "if", "needs" or "continue-on-error" key
    And its gate step has no "if", "shell" or "continue-on-error" key
    And the script of the gate step does not switch "errexit" off, sets no "trap" and ends with the line
    that runs the gate copy, with nothing behind the command
    But a copy of the workflow with one of those keys on the job or the step, with "|| true" behind the
    run, with a command after the run, with "set +e" or with a "trap" is reported

  Scenario: [WF-06a] a RED-SHA that reached the base branch after the fork is refused (invalid)
    Given the two gate scripts of this repository on the base branch
    And a commit "R" that reaches that branch after the head forked, a head that merged it,
    and a ready body with "RED-SHA:" naming "R"
    When the script of the gate step runs with bash
    Then it exits 1 and prints "RED-SHA <R> is in the history of the base branch; it must name the RED commit of this pull request"

  Scenario: [WF-06b] frozen files that a merge of the base branch brought need no RED-SHA (valid)
    Given the two gate scripts of this repository on the base branch
    And a spec that reaches that branch after the head forked, and a head that merged it and changes
    no frozen path of its own, ready without a "RED-SHA:" line
    When the script of the gate step runs with bash
    Then it exits 0 and prints "no frozen path changed; no RED-SHA needed"

  Scenario: [WF-06c] after a merge of the base branch only the own frozen change is reported (exceptional)
    Given the two gate scripts of this repository on the base branch
    And a RED commit of the head that adds a spec, another spec that then reaches the base branch,
    a head that merged it and afterwards edited its own spec, and a body with "RED-SHA:" naming the RED commit
    When the script of the gate step runs with bash
    Then it exits 1, prints "frozen paths changed since" with the short sha and lists the own spec
    And it does not list the spec of the base branch

Unit tests are generated from this BDD description.
*/

import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env, execPath } from 'node:process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';

const GATE_SCRIPT = fileURLToPath(new URL('../check-pr-frozen.ts', import.meta.url));
const HELPER_SCRIPT = fileURLToPath(new URL('../check-tests-frozen.ts', import.meta.url));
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
const MAIN_SPEC = 'other/test/y.spec.ts';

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
  '::error::base branch main does not hold the frozen-tests gate; restore tools/scripts/check-pr-frozen.ts on that branch';
const STALE_ADVICE = /\b(?:push a commit|edit or reopen)\b/iu;
const PRINT_BASE_SHA = "process.stdout.write(process.env['BASE_SHA'] ?? 'unset');\n";
/** The columns of the own keys of the job "frozen-tests" and of its gate step. */
const JOB_KEY_COLUMN = 4;
const STEP_KEY_COLUMN = 8;
/** Keys that can skip the job or the step, or let its failure pass. */
const JOB_ESCAPES: readonly string[] = ['if', 'needs', 'continue-on-error'];
const STEP_ESCAPES: readonly string[] = ['if', 'shell', 'continue-on-error'];
const YAML_KEY = /^\s*(?:- )?["']?(?<key>[\w-]+)["']?\s*:/u;
const ERREXIT_OFF = /\bset\s+\+(?:[a-z]*e|o\s+errexit)/u;
const TRAP = /(?:^|[;&|]\s*)\s*trap\s/mu;
const GATE_RUN_LAST = /(?:^|\n)(?:BASE_SHA="\$base_tip" )?node "[^"\n]*\/check-pr-frozen\.ts"\n$/u;
const JOB_NAME_LINE = /^ {4}name: frozen-tests$/mu;
const STEP_ID_LINE = /^ {8}id: frozen-gate$/mu;
const GATE_RUN_LINE =
  /^(?<indent> +)(?<run>(?:BASE_SHA="\$base_tip" )?node "[^"\n]*check-pr-frozen\.ts")$/mu;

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
    expectEnding(result, 1, refusedBaseline(repo.baseSha));
  });

  it('[PF-18] [regression] the gate decides when it is started through a linked folder', () => {
    const repo = makeRepo();
    const folder = tempDir('pr-frozen-gate-');
    const copies = path.join(folder, 'gate');
    const linked = path.join(folder, 'linked');
    mkdirSync(copies);
    copyFileSync(GATE_SCRIPT, path.join(copies, path.basename(GATE_PATH)));
    copyFileSync(HELPER_SCRIPT, path.join(copies, path.basename(HELPER_PATH)));
    symlinkSync(copies, linked);
    const result = runProcess(
      execPath,
      [path.join(linked, path.basename(GATE_PATH))],
      repo.cwd,
      ready(baseline(UNKNOWN_SHA), repo.baseSha),
    );
    expectEnding(result, 2, UNKNOWN_SHA);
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
function gateStepLines(text?: string): readonly string[] {
  return stepHolding(frozenTestsJob(text), /^\s*(?:- )?id:\s*frozen-gate\s*$/u);
}

/** The `run: |` block of the gate step, with its common indent removed. */
function gateStepScript(text?: string): string {
  const step = gateStepLines(text);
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

function frozenTestsJob(text: string = workflowText()): readonly string[] {
  const jobs = entryOf(linesOf(text), /^jobs:\s*$/u);
  return entryOf(jobs, /^ {2}frozen-tests:\s*$/u);
}

function keysAt(lines: readonly string[], column: number): readonly string[] {
  return lines
    .filter((line) => isContent(line) && keyColumn(line) === column)
    .map((line) => YAML_KEY.exec(line)?.groups?.['key'] ?? '');
}

/** What would let the required check pass although the gate did not run or did not succeed. */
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

/** Copies of the workflow, each weakened in one way, with the report each one must get. */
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

/** Commits on `main` and pushes it, so that every pull request branch forks from a pushed commit. */
function pushMain(clone: Clone, files: Files): string {
  if (git(clone.cwd, ['branch', '--list', 'main']) !== '') {
    git(clone.cwd, ['checkout', '-q', 'main']);
  }
  const sha = commit(clone.cwd, 'main', files);
  git(clone.cwd, ['push', '-q', 'origin', 'HEAD:main']);
  return sha;
}

/** Starts the pull request branch at `start` with one commit and returns that commit. */
function branchOff(clone: Clone, start: string, files: Files): string {
  git(clone.cwd, ['checkout', '-q', '-b', 'issue-1', start]);
  return commit(clone.cwd, 'pull request', files);
}

/** Merges the pushed base branch into the pull request branch. */
function mergeBaseBranch(clone: Clone): void {
  git(clone.cwd, ['checkout', '-q', 'issue-1']);
  git(clone.cwd, ['merge', '-q', '--no-ff', '--no-edit', 'origin/main']);
}

function fakeGate(text: string, code: number): string {
  return `process.stdout.write('${text}'); process.exitCode = ${String(code)};\n`;
}

/** The files of a gate that prints `text` and ends with `code`, with the helper script beside it. */
function gateFiles(text: string, code: number): Files {
  return { [GATE_PATH]: fakeGate(text, code), [HELPER_PATH]: 'export {};\n' };
}

/** The two gate scripts of this repository, as the base branch of a fixture holds them. */
function realGate(): Files {
  return {
    [GATE_PATH]: readFileSync(GATE_SCRIPT, 'utf8'),
    [HELPER_PATH]: readFileSync(HELPER_SCRIPT, 'utf8'),
  };
}

/** Runs the gate step. BASE_SHA carries the commit of the event, which the step must not use. */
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

/** A base branch without the gate fails for this head, whatever the head adds. */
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
    expect(lines.filter((line) => line.includes(EVENT_BASE_SHA))).toEqual([]);
    expect(gateStepScript()).not.toContain('${' + '{');
  });

  it('[WF-03] the gate and its base come from the tip of the base branch (valid)', () => {
    const script = expandGateFolder(gateStepScript()).replaceAll(/[ \t]*>[ \t]*/gu, ' > ');
    const resolved = script.search(TIP_ASSIGNMENT);
    const run = script.indexOf(`BASE_SHA="$base_tip" node "${RUNNER_GATE_DIR}/check-pr-frozen.ts"`);
    expect(resolved).toBeGreaterThan(-1);
    expect(run).toBeGreaterThan(resolved);
    for (const file of [GATE_PATH, HELPER_PATH]) {
      const copy = script.indexOf(
        `git show "$base_tip:${file}" > "${RUNNER_GATE_DIR}/${path.posix.basename(file)}"`,
      );
      expect(copy).toBeGreaterThan(resolved);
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

  it('[WF-07] [regression] the gate cannot be skipped and its failure fails the required check (valid, invalid)', () => {
    const text = workflowText();
    expect(gateWeaknesses(text)).toEqual([]);
    for (const [weakened, report] of weakenedWorkflows(text)) {
      expect(weakened).not.toBe(text);
      expect(gateWeaknesses(weakened)).toEqual([report]);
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
    const event = pushMain(clone, { ...gateFiles('', 0), [GATE_PATH]: PRINT_BASE_SHA });
    const tip = pushMain(clone, { 'README.md': 'next\n' });
    branchOff(clone, event, { [SOURCE]: 'export const a = 1;\n' });
    const result = runStep(clone, event);
    expectEnding(result, 0, tip);
    expect(result.output).not.toContain(event);
  });

  it('[WF-04c] a base branch without the gate fails, also for a pull request that adds it (invalid)', () => {
    noGateOnBranch({ [SOURCE]: 'export const a = 1;\n' });
    noGateOnBranch({
      [GATE_PATH]: fakeGate('head gate', 0),
      [WORKFLOW_PATH]: 'name: frozen-tests\n',
    });
  });

  it('[WF-04d] neither the head copy nor the copy at the event base replaces the tip copy (valid)', () => {
    const clone = makeClone();
    const event = pushMain(clone, gateFiles('base gate', 3));
    pushMain(clone, gateFiles('tip gate', 4));
    branchOff(clone, event, { [GATE_PATH]: fakeGate('head gate', 0) });
    expectOnlyTipGate(runStep(clone, event), 4);
  });

  it('[WF-04e] a base branch that cannot be resolved fails (exceptional)', () => {
    const clone = makeClone();
    const event = pushMain(clone, gateFiles('base gate', 0));
    branchOff(clone, event, { [GATE_PATH]: fakeGate('head gate', 0) });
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
    branchOff(clone, event, { [GATE_PATH]: fakeGate('head gate', 0) });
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
