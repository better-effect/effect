import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_GATE_EXECUTOR,
  DEFAULT_REQUEST_EXECUTOR,
  REQUEST_BRANCH_PREFIX,
} from '@better-effect/zf-model';
import { FAKE_SHA, SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import {
  changesWorkflows,
  covers,
  gateBranchOf,
  holdsStep,
  onlyOwnStep,
  reusedRunOf,
  sectionOf,
  startedRunOf,
} from '../src/ci-trust.ts';
import {
  LINT_TYPES_AFFECTED_COMMAND,
  LINT_TYPES_REPOSITORY_COMMAND,
  RED_LINT_TYPES_COMMAND,
  VOCABULARY_COMMAND,
} from '../src/gate-parse.ts';
import { runRow } from './support/ci-bench.ts';

const AFFECTED =
  'Affected projects (pnpm nx affected -t lint,typecheck,build,size,dist-scan,api-report --base=origin/main)';
const REPOSITORY =
  'Repository gates (pnpm nx run-many -t format-check,boundaries,changed-lint -p tools)';

describe('the trust rules of a CI result: unit tests generated from this BDD description: Given the name of a CI step and the command of a gate, When the step runs at least the targets of the gate with the same flags, Then the step covers the gate (CIT-01), and a step with fewer targets, other flags or no nx command does not (CIT-02); Given a list of changed files, Then only a path under .github counts as a workflow change, also when git writes it in quotes (CIT-03); Given an item, Then the gate branch names the stage and the issue, so a newer head of the item uses the same branch (CIT-04); Given a log, Then the part of a gate ends at the next mark and a missing mark gives nothing (CIT-05), and the folder of the CI machine is written as the worktree (CIT-06); Given a finished run of the workflow of the session tests on the head of a gate, Then it is no run of a gate, and none of its steps answers a gate (CIT-07); Given the text of a workflow and a command, Then a step is held only by the full line of its name, and only a command with no nx target needs its own step (CIT-08)', () => {
  it('[CIT-01] a step with the same or more targets covers the command (valid)', () => {
    expect(covers(AFFECTED, LINT_TYPES_AFFECTED_COMMAND)).toBe(true);
    expect(covers(AFFECTED, RED_LINT_TYPES_COMMAND)).toBe(true);
    expect(covers(REPOSITORY, LINT_TYPES_REPOSITORY_COMMAND)).toBe(true);
  });

  it('[CIT-02] a step with fewer targets, another verb, other flags or no nx command covers nothing (invalid)', () => {
    expect(covers(REPOSITORY, VOCABULARY_COMMAND)).toBe(false);
    expect(covers(REPOSITORY, LINT_TYPES_AFFECTED_COMMAND)).toBe(false);
    const excluded =
      'Affected (pnpm nx affected -t lint,typecheck --exclude=cli --base=origin/main)';
    expect(covers(excluded, LINT_TYPES_AFFECTED_COMMAND)).toBe(false);
    expect(covers('Set up job', LINT_TYPES_AFFECTED_COMMAND)).toBe(false);
    expect(covers(AFFECTED, ['node', 'check.ts'])).toBe(false);
  });

  it('[CIT-03] only a path under .github is a workflow change (valid, invalid)', () => {
    expect(changesWorkflows(['.github/workflows/ci.yml'])).toBe(true);
    expect(changesWorkflows([String.raw`".github/workflows/a\"b.yml"`])).toBe(true);
    expect(changesWorkflows(['docs/.github/x.yml', '"docs/.github/x.yml"', 'a.ts', ''])).toBe(
      false,
    );
  });

  it('[CIT-04] the gate branch names the stage and the issue and no sha (valid)', () => {
    expect(gateBranchOf({ stage: 'red', issue: 12 })).toBe('zf-gates/red/issue-12');
  });

  it('[CIT-05] the part of a gate ends at the next mark, and a log with no mark gives an empty text (exceptional)', () => {
    const log = "echo 'runner-gate: a'\nrunner-gate: a\none\nrunner-gate: b\ntwo";
    expect(sectionOf(log, 'a', '/wt')).toBe('one');
    expect(sectionOf(log, 'b', '/wt')).toBe('two');
    expect(sectionOf(log, 'c', '/wt')).toBe('');
  });

  it('[CIT-06] the folder of the CI machine becomes the worktree, and a root that is no folder changes nothing (valid, invalid)', () => {
    const log = (root: string): string =>
      `runner-gate: a\nrunner-gate-root: ${root}\n/home/runner/effect/a.ts\n/other/b.ts`;
    expect(sectionOf(log('/home/runner/effect'), 'a', '/w$&t')).toBe('/w$&t/a.ts\n/other/b.ts');
    expect(sectionOf(log('/'), 'a', '/wt')).toBe('/home/runner/effect/a.ts\n/other/b.ts');
  });

  it('[CIT-08] a workflow holds a step only by the full line of its name, and only a command with no nx target needs its own step (valid, invalid)', () => {
    const text = 'steps:\r\n      - name: Runner gate clean-room\r\n        run: x\n';
    expect(holdsStep(text, 'clean-room')).toBe(true);
    expect(holdsStep(text, 'clean')).toBe(false);
    expect(holdsStep('# - name: Runner gate clean-room', 'clean-room')).toBe(false);
    expect(holdsStep('', 'clean-room')).toBe(false);
    expect(onlyOwnStep(['node', 'clean-room.ts'])).toBe(true);
    expect(onlyOwnStep(VOCABULARY_COMMAND)).toBe(false);
  });

  it('[CIT-07] a run of the session tests is never the run of a gate (invalid)', () => {
    const { workflow } = DEFAULT_REQUEST_EXECUTOR;
    const branch = gateBranchOf({ stage: 'red', issue: 12 });
    const sha = FAKE_SHA;
    const config = DEFAULT_GATE_EXECUTOR;
    const trust = { sha, branch, repository: SAMPLE_REPOSITORY, config };
    const tests = runRow({
      path: workflow,
      headBranch: `${REQUEST_BRANCH_PREFIX}a/b/c/1/issue-12`,
    });
    const onGateBranch = { ...tests, headBranch: branch };
    const gate = { ...onGateBranch, path: config.workflow };
    expect(startedRunOf([gate], trust)).toBe(gate);
    expect(startedRunOf([tests, onGateBranch], trust)).toBeUndefined();
    const reuse = { ...trust, config: { workflow, reuseWorkflows: [workflow] } };
    expect(reusedRunOf([tests, onGateBranch], trust)).toBeUndefined();
    expect(reusedRunOf([tests, onGateBranch], reuse)).toBeUndefined();
  });
});
