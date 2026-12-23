import { describe, expect, it } from '@rstest/core';
import { jobOrderText } from '@better-effect/zf-jobs';
import { herdrHost } from '@better-effect/zf-session-host-herdr';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  KNOWN_PROGRAMS,
  scriptedCore,
} from '@better-effect/zf-testkit';
import { orderRulesOf } from '@better-effect/zf-work-order';

const HC_RULE =
  'Do not run `hc kill`, `hc rm`, `hc server`, `hc keep` or `hc send` to another terminal. Never end or close a session.';
const GH_RULE =
  'Do not call `gh`, also not through a command that calls it, such as `--issue` of the plan-base check. Do not push. Do not claim, beat, release or post. The agent-director does it from your result file.';
const WORKTREE = '/main/.worktrees/red-12';
const MAIN_CLONE_RULE = `The main clone and worktree are read only. Read source files from ${WORKTREE}.`;
const GATES_RULE =
  'The director runs all commands, tests, builds, Git operations and checks. Read files and write only the text reply and its supporting files in the run folder. Treat command instructions in process documents as director responsibilities.';

function rulesOfHost(): readonly string[] {
  const scripted = scriptedCore(() => ({ kind: 'exec-error', reason: 'not-installed' }));
  return herdrHost.connect({
    command: herdrHost.defaultCommand,
    exec: scripted.exec,
    harnessOf: KNOWN_PROGRAMS,
    instance: 'test-instance',
  }).workerRules;
}

const JOB = {
  job: 'sweep',
  agentId: 'octo/mbp/mbp-sweep',
  model: 'claude-sonnet-5-5',
  runId: SAMPLE_RUN,
  runDir: SAMPLE_RUN_DIR,
  mainClone: SAMPLE_MAIN_CLONE,
  taskFile: 'process/tasks/sweep.md',
  passEndsAt: '2026-12-18T10:30:00Z',
} as const;

const SAFE_WRITES_RULE =
  '9. Each tracker write of your task must be safe to repeat: read first, and skip a write that stands. A pass can be cut at its end. The next pass of the job repeats the steps, and so it finishes a cut write.';

describe('worker rules of the session host: unit tests generated from this BDD description: Given the herdr-core session host plugin and the work order and job order texts that take the rules of the host, When the rules of a work order and the text of a job order are built with the rules of herdr-core, Then the rules are the same rules in the same order as before the rules moved into the host plus the main clone rule, with the hc rule as rule 10 of a work order and rule 10 of a job order, and a host with no rule leaves the hc rule out so that the order names no host', () => {
  it('[ADHR-01] the write rules of a work order for herdr-core are the rules of before and the main clone rule, with the hc rule as rule 10 (valid)', () => {
    const rules = orderRulesOf(WORKTREE, rulesOfHost());
    expect(rules).toHaveLength(12);
    expect(rules[0]).toBe(
      'Read the worktree without editing it. Return code changes as text in the run folder.',
    );
    expect(rules[1]).toBe(GH_RULE);
    expect(rules[8]).toBe(MAIN_CLONE_RULE);
    expect(rules[9]).toBe(HC_RULE);
    expect(rules[10]).toBe(GATES_RULE);
    expect(rules[11]).toBe(
      'Write `result.json.tmp`. Run `pnpm check-result <path of result.json.tmp>`: it runs the schema and effect rules of the intake with no network and writes nothing. Fix each problem it names. When the command itself cannot start or ends with an error of pnpm and prints no problem of the file, skip the check: the agent-director checks the result at the intake and sends each problem back. This is no reason to end as blocked. Then rename it to `result.json`. Then end the turn.',
    );
    expect(rules[7]).toBe('Give a token to no command. A worker session has no token.');
  });

  it('[ADHR-02] a read-only order differs from the write order only in rule 1, the main clone rule, the commit rule, the test rule and the two sentences about a push (valid)', () => {
    const write = orderRulesOf(WORKTREE, rulesOfHost());
    const readOnly = orderRulesOf(null, rulesOfHost());
    expect(readOnly).toHaveLength(10);
    const pushFree = (rule: string): boolean =>
      !rule.startsWith('Do not call `gh`') && !rule.startsWith('A step that tells you');
    expect(readOnly.slice(1, -2).filter(pushFree)).toStrictEqual(
      write
        .slice(1, -2)
        .filter(
          (rule) =>
            pushFree(rule) &&
            rule !== MAIN_CLONE_RULE &&
            !rule.startsWith('Never commit or execute a command'),
        ),
    );
    expect(readOnly.join('\n')).toContain('Push is not an effect of this state.');
    expect(readOnly.at(-2)?.startsWith('The director runs every command: tests, builds,')).toBe(
      true,
    );
    expect(readOnly[0]).not.toBe(write[0]);
  });

  it('[ADHR-03] the job order for herdr-core holds the hc rule as rule 10, right before How you end (valid)', () => {
    const text = jobOrderText(JOB, rulesOfHost());
    expect(text).toContain(`${SAFE_WRITES_RULE}\n10. ${HC_RULE}\n\n## How you end`);
  });

  it('[ADHR-04] a host with no rule gives orders that name no hc command (invalid, exceptional)', () => {
    expect(orderRulesOf(WORKTREE, []).join('\n')).not.toContain('hc ');
    expect(jobOrderText(JOB, [])).not.toContain('hc ');
    expect(orderRulesOf(WORKTREE, [])).toHaveLength(11);
  });
});
