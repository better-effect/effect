import { describe, expect, it } from '@rstest/core';
import { changesWorkflows, covers, gateBranchOf, sectionOf } from '../src/ci-trust.ts';
import {
  LINT_TYPES_AFFECTED_COMMAND,
  LINT_TYPES_REPOSITORY_COMMAND,
  RED_LINT_TYPES_COMMAND,
  VOCABULARY_COMMAND,
} from '../src/gate-parse.ts';

const AFFECTED =
  'Affected projects (pnpm nx affected -t lint,typecheck,build,size,dist-scan,api-report --base=origin/main)';
const REPOSITORY =
  'Repository gates (pnpm nx run-many -t format-check,boundaries,changed-lint -p tools)';

describe('the trust rules of a CI result: unit tests generated from this BDD description: Given the name of a CI step and the command of a gate, When the step runs at least the targets of the gate with the same flags, Then the step covers the gate (CIT-01), and a step with fewer targets, other flags or no nx command does not (CIT-02); Given a list of changed files, Then only a path under .github counts as a workflow change (CIT-03); Given a head, Then the gate branch names the stage, the sha and the issue (CIT-04); Given a log, Then the part of a gate ends at the next mark and a missing mark gives nothing (CIT-05), and the folder of the CI machine is written as the worktree (CIT-06)', () => {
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
    expect(changesWorkflows(['docs/.github/x.yml', 'packages/a.ts', ''])).toBe(false);
  });

  it('[CIT-04] the gate branch names the stage, 12 characters of the sha and the issue (valid)', () => {
    expect(gateBranchOf({ stage: 'red', issue: 12 }, 'a'.repeat(40))).toBe(
      'zf-gates/red/aaaaaaaaaaaa/issue-12',
    );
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
});
