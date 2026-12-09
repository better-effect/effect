import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { execPath } from 'node:process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  GATE_SCRIPT,
  BUNDLE_PATH,
  NODE_ARGS,
  SOURCE,
  BASE_SPEC,
  RED_SPEC,
  MOVED_BASE_SPEC,
  MOVED_RED_SPEC,
  BASE_TEXT,
  EDITED_TEXT,
  OWN_COPY,
  MAIN_MOVED_SPEC,
  PLAIN_BODY,
  DRAFT_NOTICE,
  NOT_NEEDED_NOTICE,
  tempDirs,
  tempDir,
  git,
  identify,
  commit,
  makeRepo,
  remove,
  stageMove,
  move,
  mergeMainWith,
  runProcess,
  ready,
  baseline,
  changedSince,
  refusedBaseline,
  linesOf,
  expectEnding,
  expectListed,
  gateStepScript,
} from './support/pr-frozen.ts';
import type { Files, Variables, ProcessResult } from './support/pr-frozen.ts';

const BUNDLE_FILE = fileURLToPath(new URL('../../gates/check-pr-frozen.mjs', import.meta.url));

const USAGE_LINE = 'usage: check-tests-frozen';

const WORKFLOW_PATH = '.github/workflows/frozen-tests.yml';

const MAIN_SPEC = 'other/test/y.spec.ts';

const NO_GATE_ERROR =
  '::error::base branch main does not hold the frozen-tests gate; restore tools/gates/check-pr-frozen.mjs on that branch';

const STALE_ADVICE = /\b(?:push a commit|edit or reopen)\b/iu;

const PRINT_BASE_SHA = "process.stdout.write(process.env['BASE_SHA'] ?? 'unset');\n";

interface Clone {
  readonly cwd: string;
  readonly runnerTemp: string;
}

interface StepOptions {
  readonly baseRef?: string;
  readonly body?: string;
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

function expectNoGateOnBranch(files: Files): void {
  const clone = makeClone();
  const base = pushMain(clone, { 'README.md': 'base\n' });
  branchOff(clone, base, files);
  const result = runStep(clone, base);
  expectEnding(result, 1, NO_GATE_ERROR);
  expect(result.output).not.toContain('head gate');
  expect(result.output).not.toMatch(STALE_ADVICE);
}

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

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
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
    expectNoGateOnBranch({ [SOURCE]: 'export const a = 1;\n' });
    expectNoGateOnBranch({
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
