import { describe, expect, it } from '@rstest/core';
import { PR_SIZE_EXIT } from '../src/gate-findings.ts';
import { GOOD_PREFLIGHT, LINT_FILE, gate, whyOf } from './support/gate-bench.ts';
import {
  AFFECTED_FILE,
  GRAPH,
  GRAPH_FILE,
  failedTasksFooter,
  rerunRule,
  taskLog,
} from './support/gate-logs.ts';

const FAILED_AFFECTED = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
const RED = { state: 'red', expectedRedFailures: true } as const;
const RED_PLAIN = { state: 'red' } as const;
const NO_STUBS_NOTE = 'The group no-stubs is not checked at RED: its FAIL in the log is expected.';

describe('the findings of the preflight gate: unit tests generated from this BDD description: Given a preflight that fails in some groups, When the gate reads its logs, Then one follow-up names every failing group with its logs (GFD-04), a failed tools:pr-size names the exit that hands the item back to plan only when its log holds the limit verdict (GFD-01), and another pr-size line is a fault of the runner (GFD-05, GFD-06), a FAIL of no-stubs at RED is named as expected and does not count (GFD-02), and only owned targets that failed at RED give no finding (GFD-03)', () => {
  it('[GFD-01] a failed tools:pr-size whose log holds the limit verdict names the plan-gap exit and its full log (invalid)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('repository  3.0s  ok', 'repository  3.0s  FAIL');
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
      files: {
        [LINT_FILE]: '✖ nx run tools:pr-size\n  full log: /size.log',
        '/size.log':
          'pr-size: 1400 added lines is above the limit of 1000; split the PR (ai-sdlc/responsibilities/plan/split-a-large-issue.md)',
      },
    });
    expect(result).toMatchObject({
      kind: 'follow-up',
      gate: 'preflight',
      findings: [
        { what: 'the group repository failed' },
        { what: 'the task tools:pr-size failed', logs: ['/size.log'], exit: PR_SIZE_EXIT },
      ],
    });
  });

  it('[GFD-05] a failed tools:pr-size whose log holds another pr-size line (no merge base, a missing formatter, a refused fetch) is a fault of the runner and gives no plan-gap exit (exceptional)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('repository  3.0s  ok', 'repository  3.0s  FAIL');
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
      files: {
        [LINT_FILE]: '✖ nx run tools:pr-size\n  full log: /size.log',
        '/size.log': 'pr-size: no merge base with origin/main',
      },
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause:
        'gate-tool-fault: preflight: the task tools:pr-size failed: pr-size: no merge base with origin/main',
    });
  });

  it('[GFD-06] a failed tools:pr-size whose log cannot be read is a finding with no plan-gap exit (exceptional)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('repository  3.0s  ok', 'repository  3.0s  FAIL');
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
      files: { [LINT_FILE]: '✖ nx run tools:pr-size\n  full log: /size.log' },
    });
    expect(result).toMatchObject({
      kind: 'follow-up',
      findings: [
        { what: 'the group repository failed' },
        { what: 'the task tools:pr-size failed', logs: ['/size.log'], exit: undefined },
      ],
    });
  });

  it('[GFD-02] a FAIL of no-stubs at RED is not counted, and the follow-up of another failing group names it as expected (valid)', async () => {
    const onlyStubs = GOOD_PREFLIGHT.replace('no-stubs  4.0s  ok', 'no-stubs  4.0s  FAIL');
    const alone = await gate({
      input: RED_PLAIN,
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: onlyStubs } }],
    });
    expect(alone.result.kind).toBe('pass');
    const both = onlyStubs.replace('build-lint  1.0s  ok', 'build-lint  1.0s  FAIL');
    const { result } = await gate({
      input: RED_PLAIN,
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: both } }],
    });
    expect(whyOf(result)).toBe(`the group build-lint failed; ${NO_STUBS_NOTE}`);
  });

  it('[GFD-03] only owned targets that failed at RED give no finding, and the same failure at GREEN fails the gate (valid, invalid)', async () => {
    const log = taskLog('tools:lint', 'boom') + failedTasksFooter(['tools:lint']);
    const files = { [GRAPH_FILE]: GRAPH, [AFFECTED_FILE]: log };
    const rules = [{ match: ['pnpm', 'preflight'], output: { stdout: FAILED_AFFECTED } }];
    const proof = rerunRule(['test/a.spec.ts'], 'fail');
    const red = await gate({
      input: RED,
      rules: [...rules, proof],
      files,
      git: { diff: 'tools/test/a.spec.ts\n' },
    });
    expect(red.result.kind).toBe('pass');
    const green = await gate({ rules, files });
    expect(green.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GFD-04] two failing groups give one follow-up with a finding for each, in the order of the log (invalid)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('build-lint  1.0s  ok', 'build-lint  1.0s  FAIL').replace(
      'no-stubs  4.0s  ok',
      'no-stubs  4.0s  FAIL',
    );
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
    });
    expect(whyOf(result)).toBe('the group build-lint failed; the group no-stubs failed');
  });
});
