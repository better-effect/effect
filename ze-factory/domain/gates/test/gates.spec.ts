import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import {
  DEFAULT_FROZEN_PATHS,
  DEFAULT_PLAN_BASE,
  DEFAULT_PREFLIGHT,
  TrackerError,
} from '@better-effect/zf-model';
import { runGates, sessionPushCheck } from '../src/gates.ts';
import {
  FAKE_SHA,
  FAKE_TREE,
  fakeGit,
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN_DIR,
} from '@better-effect/zf-testkit';
import {
  CLEAN_ROOM,
  GOOD_PREFLIGHT,
  LINT_FILE,
  WORKTREE,
  gate,
  logsOf,
  movedBy,
  setup,
  whyOf,
} from './support/gate-bench.ts';
import {
  AFFECTED_FILE,
  ROOT,
  RSTEST_BIN,
  assertion,
  rerunRule,
  failedTasksFooter,
  reportOf,
  slowLog,
  taskLog,
  timeout,
} from './support/gate-logs.ts';
import { rstestFixture } from './support/rstest-fixtures.ts';
import type { ExecRule } from '@better-effect/zf-testkit';

const AFFECTED_FAIL = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');

function affectedLog(folder: string, specs: readonly string[]): string {
  const task = `${folder.split('/').pop() ?? folder}:test`;
  const report = reportOf(
    specs.map((spec) => assertion(spec)),
    { cwd: `${ROOT}/${folder}` },
  );
  return taskLog(task, report) + failedTasksFooter([task]);
}

function failedRepository(): string {
  return [
    GOOD_PREFLIGHT.replace('repository  3.0s  ok', 'repository  3.0s  FAIL'),
    '--- repository (.nx/preflight-logs/repository.log) ---',
    'tail',
  ].join('\n');
}

describe('gates: unit tests generated from this BDD description: Given a worktree on an issue branch When the gates run Then each gate gives its result, the branch of a gate is the recorded one (GAT-18B, GAT-26B), the red scope gives the model only a plan fact and ends any other unread reason as a fault of the runner (GAT-20, GAT-20D to GAT-20F), and a rerun of a timed-out spec reads one md report for each spec (GAT-10, GAT-10C, GAT-10D)', () => {
  it('[GAT-01] passes with the head sha when every green gate is clean', async () => {
    const { result, s } = await gate();
    expect(result).toStrictEqual({ kind: 'pass', head: FAKE_SHA, notes: [] });
    expect(s.exec.calls.map((call) => call.command)).toContain('pnpm');
  });

  it('[GAT-01C] the clean-room command leaves out a scan folder that the worktree does not hold and keeps one that it holds (valid)', async () => {
    const { result, s } = await gate({
      present: [`${WORKTREE}/tools`],
      input: {
        commands: {
          redScope: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
          cleanRoom: ['node', 'clean-room', '{mainClone}', '{present}tools', '{present}ze-factory'],
          cacheFolder: '.nx/cache',
          preflight: DEFAULT_PREFLIGHT,
          planBase: DEFAULT_PLAN_BASE,
          frozenPaths: DEFAULT_FROZEN_PATHS,
        },
      },
    });
    expect(result).toStrictEqual({ kind: 'pass', head: FAKE_SHA, notes: [] });
    expect(s.exec.calls.map((call) => call.args)).toContainEqual([
      'clean-room',
      SAMPLE_MAIN_CLONE,
      'tools',
    ]);
  });

  it('[GAT-01B] the group lines are read from the log file when the exec keeps the output only there (exceptional)', async () => {
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: GOOD_PREFLIGHT } }],
    });
    expect(result).toStrictEqual({ kind: 'pass', head: FAKE_SHA, notes: [] });
  });

  it('[GAT-02] returns a follow-up for clean-tree when files are uncommitted', async () => {
    const { result } = await gate({ git: { status: ['M a.ts', '?? b.ts'] } });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'clean-tree' });
  });

  it('[GAT-03] returns nothing-to-push when there are no commits and no remote branch', async () => {
    const { result } = await gate({ git: { commits: 0 } });
    expect(result).toStrictEqual({ kind: 'nothing-to-push' });
  });

  it('[GAT-04] goes on when the branch has no new commits but the remote head differs', async () => {
    const { result } = await gate({
      git: {
        commits: 0,
        remote: { 'issue-3570': 'c'.repeat(40), 'origin/issue-3570': 'c'.repeat(40) },
      },
    });
    expect(result.kind).toBe('pass');
  });

  it('[GAT-05] commits of other people on the remote are named in the follow-up, and the run does not end (valid)', async () => {
    const { result } = await gate({
      git: {
        ...movedBy(2),
        commitLists: {
          [`${SAMPLE_MAIN_CLONE}|origin/issue-3570|${FAKE_SHA},origin/main|true`]: [
            'deadbee'.padEnd(40, '0'),
          ],
        },
      },
    });
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'remote-moved',
      findings: [
        {
          what: `The branch issue-3570 moved on the remote by 2 commits since your head ${FAKE_SHA.slice(0, 7)}. 1 of them are commits of other people: deadbee. Keep their work. The agent-director merged origin/issue-3570 into your worktree and did not commit it. You run no git command. Write the result again with \`change\`, the base ${FAKE_SHA} and no \`patch\`: the agent-director then concludes the merge commit.`,
          logs: [],
          exit: undefined,
        },
      ],
    });
  });

  it('[GAT-06] a remote that moved and conflicts is a follow-up that names the files: the director starts the merge in the worktree, with no commit and no abort call (invalid)', async () => {
    const { result, s } = await gate({
      git: {
        ...movedBy(1),
        mergeChecks: {
          [`${FAKE_SHA}|origin/issue-3570`]: {
            kind: 'conflict',
            tree: FAKE_TREE,
            files: ['a.ts', 'b.ts'],
          },
        },
      },
    });
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'remote-moved',
      findings: [
        {
          what: `The branch issue-3570 moved on the remote by 1 commit since your head ${FAKE_SHA.slice(0, 7)}. The merge conflicts in: a.ts, b.ts. The agent-director started the merge of origin/issue-3570 in your worktree and left each conflict as markers in these files. You run no git command. Resolve each file by editing it, and remove every marker line. Write the result again with \`change\`, the base ${FAKE_SHA} and no \`patch\`: the agent-director then concludes the merge commit.`,
          logs: [],
          exit: undefined,
        },
      ],
    });
    const methods = s.git.calls.map((call) => call.method);
    expect(s.git.calls.filter((call) => call.method === 'merge')).toStrictEqual([
      { method: 'merge', args: [WORKTREE, 'origin/issue-3570', 'no-commit-no-ff'] },
    ]);
    expect(methods).not.toContain('commitStaged');
    expect(methods).not.toContain('abortMerge');
  });

  it('[GAT-07] a remote that moved with a clean merge is a follow-up that tells the model no git command: the director merges in the worktree and makes no commit (valid)', async () => {
    const { result, s } = await gate({ git: movedBy(1) });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'remote-moved' });
    expect(whyOf(result)).not.toContain('git -C');
    const methods = s.git.calls.map((call) => call.method);
    expect(methods).toContain('merge');
    expect(methods).not.toContain('commitStaged');
    expect(methods).not.toContain('abortMerge');
    expect(methods).toContain('mergeCheck');
  });

  it('[GAT-08] returns a follow-up with the group log file when a preflight group fails', async () => {
    const stdout = [
      'build-lint  1.0s  FAIL',
      'affected  2.0s  ok',
      'repository  3.0s  ok',
      'no-stubs  4.0s  ok',
      '--- build-lint (.nx/preflight-logs/build-lint.log) ---',
      'boom',
    ].join('\n');
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(logsOf(result)).toContain('.nx/preflight-logs/build-lint.log');
  });

  it('[GAT-09] a preflight that prints no group line ends the gates with gate-tool-fault (exceptional)', async () => {
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: 'nothing useful' } }],
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: preflight: printed no group line',
    });
  });

  it('[GAT-10] counts a timed-out group as passed when its specs pass alone, and reruns them in the folder of their package with the path of their report', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { result, s } = await gate({
      rules: [
        rerunRule(['test/slow.spec.ts']),
        { match: ['pnpm', 'preflight'], output: { stdout } },
      ],
      files: { [AFFECTED_FILE]: slowLog() },
    });
    expect(result.kind).toBe('pass');
    const rerun = s.exec.calls.find((call) => call.args.includes('test/slow.spec.ts'));
    expect(rerun).toMatchObject({
      command: 'node',
      args: [RSTEST_BIN, 'run', '--reporter=md', '--passWithNoTests=false', 'test/slow.spec.ts'],
      cwd: `${WORKTREE}/tools`,
    });
  });

  it('[GAT-10C] two timed-out specs of one package are first rerun in one command, and when its report holds one passing file only, they are rerun one per command and the real report of one passing file passes each, whatever the Passed list holds (valid)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const log =
      taskLog(
        'tools:test',
        reportOf([timeout('test/slow.spec.ts'), timeout('test/slow2.spec.ts')]),
      ) + failedTasksFooter(['tools:test']);
    const lone = (path: string): ExecRule => ({
      match: ['node', RSTEST_BIN, 'run', '--reporter=md', '--passWithNoTests=false', path],
      output: { code: 0, stdout: rstestFixture('one-file-pass.md') },
    });
    const { result, s } = await gate({
      rules: [
        lone('test/slow.spec.ts'),
        lone('test/slow2.spec.ts'),
        { match: ['pnpm', 'preflight'], output: { stdout } },
      ],
      files: { [AFFECTED_FILE]: log },
    });
    expect(result.kind).toBe('pass');
    const reruns = s.exec.calls.filter((call) => call.args[0] === RSTEST_BIN);
    expect(reruns.map((call) => call.args.slice(4))).toStrictEqual([
      ['test/slow.spec.ts', 'test/slow2.spec.ts'],
      ['test/slow.spec.ts'],
      ['test/slow2.spec.ts'],
    ]);
  });

  it('[GAT-10D] a rerun that prints the plain reporter is a fault of the runner and not a pass (exceptional)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { result } = await gate({
      rules: [
        {
          match: ['node', RSTEST_BIN],
          output: { code: 0, stdout: rstestFixture('plain-reporter-pass') },
        },
        { match: ['pnpm', 'preflight'], output: { stdout } },
      ],
      files: { [AFFECTED_FILE]: slowLog() },
    });
    expect(result.kind).toBe('failed');
    expect(result.kind === 'failed' ? result.cause : '').toContain('gate-tool-fault: preflight:');
  });

  it('[GAT-10B] a failed repository, build-lint or no-stubs group is never counted as passed by a rerun: a changed-lint finding line that holds the word ETIMEDOUT names a spec that passes alone, and the preflight still fails and runs no rerun (invalid, exceptional)', async () => {
    const line =
      "pkg/test/net.spec.ts:3:7 @typescript-eslint/no-unused-vars 'ETIMEDOUT' is assigned a value but never used.";
    for (const group of ['repository', 'build-lint', 'no-stubs']) {
      const stdout = [
        GOOD_PREFLIGHT.replace(
          new RegExp(`${group}( +)(\\d\\.\\ds)  ok`, 'u'),
          `${group}$1$2  FAIL`,
        ),
        `--- ${group} (.nx/preflight-logs/${group}.log) ---`,
        line,
      ].join('\n');
      const { result, s } = await gate({
        rules: [
          rerunRule(['test/slow.spec.ts']),
          { match: ['pnpm', 'preflight'], output: { stdout } },
        ],
        files: { [LINT_FILE]: `${line}\n✖ nx run tools:changed-lint\n  full log: /full.txt` },
      });
      expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
      expect(s.exec.calls.some((call) => call.args.includes('pkg/test/net.spec.ts'))).toBe(false);
      expect(s.exec.calls.some((call) => call.args.some((arg) => arg.includes('/@rstest/')))).toBe(
        false,
      );
    }
  });

  it('[GAT-11] keeps the failure when the timed-out spec fails again', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { result } = await gate({
      rules: [
        rerunRule(['test/slow.spec.ts'], 'fail'),
        { match: ['pnpm', 'preflight'], output: { stdout } },
      ],
      files: { [AFFECTED_FILE]: slowLog() },
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GAT-12] accepts a failing affected group in a red run that expects red failures', async () => {
    const { result } = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: AFFECTED_FAIL } }],
      files: { [AFFECTED_FILE]: affectedLog('tools', ['test/x.spec.ts']) },
      git: { diff: 'tools/test/x.spec.ts\n' },
    });
    expect(result.kind).toBe('pass');
  });

  it('[GAT-12b] m5: a failing affected group in a spec that the RED commits changed is accepted', async () => {
    const { result } = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: AFFECTED_FAIL } }],
      files: { [AFFECTED_FILE]: affectedLog('packages/x', ['test/x.spec.ts']) },
      git: { diff: 'packages/x/test/x.spec.ts\npackages/x/src/x.ts\n' },
    });
    expect(result.kind).toBe('pass');
  });

  it('[GAT-12c] m5: a failing affected group in a spec that no RED commit changed is a follow-up that names the spec', async () => {
    const { result } = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [
        rerunRule(['test/old.spec.ts'], 'fail'),
        { match: ['pnpm', 'preflight'], output: { stdout: AFFECTED_FAIL } },
      ],
      files: {
        [AFFECTED_FILE]:
          affectedLog('packages/old', ['test/old.spec.ts']) +
          affectedLog('packages/x', ['test/x.spec.ts']),
      },
      git: { diff: 'packages/x/test/x.spec.ts\n' },
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toContain('packages/old/test/old.spec.ts');
    expect(whyOf(result)).not.toContain('packages/x/test/x.spec.ts');
  });

  it('[GAT-12e] a failing spec with the same short path in another package is not the changed spec: the report folder gives the exact path (exceptional)', async () => {
    const own = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: AFFECTED_FAIL } }],
      files: { [AFFECTED_FILE]: affectedLog('packages/x', ['test/x.spec.ts']) },
      git: { diff: 'packages/x/test/x.spec.ts\n' },
    });
    expect(own.result.kind).toBe('pass');
    const other = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [
        rerunRule(['test/x.spec.ts'], 'fail'),
        { match: ['pnpm', 'preflight'], output: { stdout: AFFECTED_FAIL } },
      ],
      files: { [AFFECTED_FILE]: affectedLog('packages/other', ['test/x.spec.ts']) },
      git: { diff: 'packages/x/test/x.spec.ts\n' },
    });
    expect(other.result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GAT-12d] m5: a failing spec with an empty diff of the RED commits is unverified and refused', async () => {
    const { result } = await gate({
      input: { state: 'red', expectedRedFailures: true },
      rules: [
        rerunRule(['test/b.spec.ts'], 'fail'),
        { match: ['pnpm', 'preflight'], output: { stdout: AFFECTED_FAIL } },
      ],
      files: { [AFFECTED_FILE]: affectedLog('tools', ['test/b.spec.ts']) },
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GAT-13] rejects a failing affected group in a red run that did not expect it', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { result } = await gate({
      input: { state: 'red' },
      rules: [
        rerunRule(['test/b.spec.ts'], 'fail'),
        { match: ['pnpm', 'preflight'], output: { stdout } },
      ],
      files: { [AFFECTED_FILE]: affectedLog('tools', ['test/b.spec.ts']) },
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
  });

  it('[GAT-14] the runner never runs changed-lint itself, and a repository group that exits with 0 passes when its log holds the line of the passed changed-lint task, with colors or as a count (valid)', async () => {
    const logs = [
      '✔  nx run tools:changed-lint',
      '\u001b[32m✔\u001b[39m  nx run tools:changed-lint',
      'changed-lint: 3 files, 0 findings',
      'changed-lint: 0 files',
    ];
    for (const log of logs) {
      const made = await gate({ files: { [LINT_FILE]: log } });
      expect(made.result).toStrictEqual({ kind: 'pass', head: FAKE_SHA, notes: [] });
      expect(
        made.s.exec.calls.filter((call) => call.args.some((arg) => arg.includes('changed-lint'))),
      ).toStrictEqual([]);
    }
  });

  it('[GAT-14B] a repository group that exits with 0 but whose log has no line of a passed changed-lint task, or has no log, fails the preflight: changed-lint did not run in the repository group (invalid, exceptional)', async () => {
    const logs = [
      '',
      '✔  nx run tools:pr-size',
      '✔  nx run tools:changed-lint-other',
      'changed-lint',
    ];
    for (const log of logs) {
      const { result } = await gate({ files: { [LINT_FILE]: log } });
      expect(result).toStrictEqual({
        kind: 'follow-up',
        gate: 'preflight',
        findings: [
          {
            what: 'changed-lint did not run in the repository group',
            logs: [`${SAMPLE_RUN_DIR}/logs/gate-1-preflight.log`],
            exit: undefined,
          },
        ],
      });
    }
    const missing = await gate({ missing: [LINT_FILE] });
    expect(missing.result).toMatchObject({
      kind: 'follow-up',
      findings: [{ what: 'changed-lint did not run in the repository group' }],
    });
  });

  it('[GAT-14E] the repository group fails and its log names the failed changed-lint task, with colors or in the list of failed tasks, or as a count: the follow-up says that changed-lint did not report 0 findings and attaches the preflight log, the repository log and the full log of the task (invalid)', async () => {
    const stdout = failedRepository();
    const marks: readonly (readonly [string, readonly string[]])[] = [
      [
        '\u001b[31m✖\u001b[39m \u001b[2mnx run\u001b[22m tools:changed-lint\n  full log: /x',
        ['/x'],
      ],
      [' NX   Running targets failed\n\nFailed tasks:\n\n- tools:changed-lint\n', []],
      ['changed-lint: 4 files, 3 findings', []],
    ];
    for (const [log, extra] of marks) {
      const { result } = await gate({
        rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
        files: { [LINT_FILE]: log },
      });
      expect(result).toStrictEqual({
        kind: 'follow-up',
        gate: 'preflight',
        findings: [
          {
            what: 'changed-lint did not report 0 findings',
            logs: [
              `${SAMPLE_RUN_DIR}/logs/gate-1-preflight.log`,
              '.nx/preflight-logs/repository.log',
              ...extra,
            ],
            exit: undefined,
          },
        ],
      });
    }
  });

  it('[GAT-14G] a changed-lint setup failure (nothing was linted) says that changed-lint could not run, and the full log of the task tells it (invalid, exceptional)', async () => {
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: failedRepository() } }],
      files: {
        [LINT_FILE]: '✖ nx run tools:changed-lint\n  full log: /full.txt',
        '/full.txt': 'changed-lint: eslint.config.ts did not load; nothing was linted',
      },
    });
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'preflight',
      findings: [
        {
          what: 'changed-lint could not run',
          logs: [
            `${SAMPLE_RUN_DIR}/logs/gate-1-preflight.log`,
            '.nx/preflight-logs/repository.log',
            '/full.txt',
          ],
          exit: undefined,
        },
      ],
    });
  });

  it('[GAT-14H] changed-lint and other tasks fail together: the follow-up names both and counts the other tasks, in the colored list, in the list of failed tasks, with one or more (invalid)', async () => {
    const size = 'the task tools:pr-size failed';
    const cases: readonly (readonly [string, string])[] = [
      [
        '✖ nx run tools:changed-lint\n  full log: /a\n✖ nx run tools:pr-size\n  full log: /b',
        `changed-lint and 1 other task failed; ${size}`,
      ],
      [
        'Failed tasks:\n\n- tools:docs-samples\n- tools:changed-lint\n- tools:pr-size\n',
        `changed-lint and 2 other tasks failed; ${size}`,
      ],
    ];
    for (const [log, why] of cases) {
      const { result } = await gate({
        rules: [{ match: ['pnpm', 'preflight'], output: { stdout: failedRepository() } }],
        files: { [LINT_FILE]: log, '/a': 'lint output', '/b': 'size output' },
      });
      expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
      expect(whyOf(result)).toBe(why);
    }
  });

  it('[GAT-14I] the full log of the failed changed-lint task holds finding lines: the follow-up names the first lines of the task output after the text, also with other failed tasks and with colors (valid)', async () => {
    const finding =
      "packages/test/src/fake-random.ts:7:28 @typescript-eslint/no-unused-vars '_options' is defined but never used.";
    const full = [
      '> nx run tools:changed-lint',
      '',
      '> node --conditions=@better-effect/source packages/tools/changed-lint/src/main.ts --base origin/main',
      '',
      finding,
      'changed-lint: 6 files, 1 findings',
      'Warning: command "node ..." exited with non-zero status code',
    ].join('\n');
    const shown = `${finding} | changed-lint: 6 files, 1 findings`;
    const size = 'the task tools:pr-size failed';
    const cases: readonly (readonly [string, string])[] = [
      [
        '✖ nx run tools:changed-lint\n  full log: /full.txt',
        `changed-lint did not report 0 findings: ${shown}`,
      ],
      [
        '\u001b[31m✖\u001b[39m \u001b[2mnx run\u001b[22m tools:changed-lint\n  full log: /full.txt\n✖ nx run tools:pr-size\n  full log: /b',
        `changed-lint and 1 other task failed: ${shown}; ${size}`,
      ],
    ];
    for (const [log, why] of cases) {
      const { result } = await gate({
        rules: [{ match: ['pnpm', 'preflight'], output: { stdout: failedRepository() } }],
        files: { [LINT_FILE]: log, '/full.txt': full, '/b': 'size output' },
      });
      expect(whyOf(result)).toBe(why);
    }
  });

  it('[GAT-14J] the repository log holds the task output but the task has no full log: the lines come from the repository log, and a log with no line of the task keeps the plain text (invalid)', async () => {
    const inline = '> nx run tools:changed-lint\n\na.ts:1:1 no-var Unexpected var.\nNX   Failed';
    const plain = [
      '✖ nx run tools:changed-lint\n  full log: /full.txt',
      'Failed tasks:\n\n- tools:changed-lint\n',
      'changed-lint: 4 files, 3 findings',
    ];
    const withInline = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: failedRepository() } }],
      files: { [LINT_FILE]: `${inline}\nFailed tasks:\n\n- tools:changed-lint\n` },
    });
    expect(whyOf(withInline.result)).toBe(
      'changed-lint did not report 0 findings: a.ts:1:1 no-var Unexpected var.',
    );
    for (const log of plain) {
      const { result } = await gate({
        rules: [{ match: ['pnpm', 'preflight'], output: { stdout: failedRepository() } }],
        files: { [LINT_FILE]: log, '/full.txt': '> nx run tools:changed-lint\n\nWarning: only' },
      });
      expect(whyOf(result)).toBe('changed-lint did not report 0 findings');
    }
  });

  it('[GAT-14K] the full log of the changed-lint task cannot be read: the follow-up keeps the plain text and the path of the log (exceptional)', async () => {
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: failedRepository() } }],
      files: { [LINT_FILE]: '✖ nx run tools:changed-lint\n  full log: /gone.txt' },
      missing: ['/gone.txt'],
    });
    expect(whyOf(result)).toBe('changed-lint did not report 0 findings');
    expect(logsOf(result)).toContain('/gone.txt');
  });

  it('[GAT-14F] the repository group fails for another reason, or its log is missing, or changed-lint is only in the list of the passed tasks or printed "0 files": the follow-up names the group, not changed-lint (invalid, exceptional)', async () => {
    const stdout = failedRepository();
    const cases: readonly (readonly [string, string])[] = [
      ['✖ nx run tools:docs-samples\n✔ nx run tools:changed-lint', 'the group repository failed'],
      [
        'changed-lint: 0 files\n✖ nx run tools:pr-size',
        'the group repository failed; the task tools:pr-size failed',
      ],
      ['', 'the group repository failed'],
    ];
    for (const [log, why] of cases) {
      const { result } = await gate({
        rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
        files: { [LINT_FILE]: log },
      });
      expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
      expect(whyOf(result)).toBe(why);
    }
    const missing = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
      missing: [LINT_FILE],
    });
    expect(whyOf(missing.result)).toBe('the group repository failed');
  });

  it('[GAT-16] returns a follow-up when the clean room does not print 0 shared lines', async () => {
    const { result } = await gate({
      rules: [{ match: ['node', 'clean-room'], output: { stdout: 'clean-room: 12 shared lines' } }],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'clean-room' });
  });

  it('[GAT-17] a clean room that skipped its check is a runner fault: the upstream of the main clone is missing (exceptional)', async () => {
    const { result } = await gate({
      rules: [
        {
          match: ['node', 'clean-room'],
          output: { stdout: `${CLEAN_ROOM}\nclean-room check skipped` },
        },
      ],
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause:
        'gate-tool-fault: clean-room: the check was skipped: the upstream folder of the main clone is missing',
    });
  });

  it('[GAT-18] runs the red-scope command of the config with the head last, the token and the repository environment (valid)', async () => {
    const { result, s } = await gate({
      input: {
        state: 'red',
        pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' },
      },
    });
    expect(result.kind).toBe('pass');
    const call = s.exec.calls.find((entry) => entry.args.includes('red-scope.ts'));
    expect(call?.args).toStrictEqual([
      '--conditions=@better-effect/source',
      'red-scope.ts',
      FAKE_SHA,
    ]);
    expect(call?.cwd).toBe(SAMPLE_MAIN_CLONE);
    expect(call?.env).toMatchObject({
      GITHUB_TOKEN: 'tok',
      GITHUB_REPOSITORY: SAMPLE_REPOSITORY,
      GITHUB_HEAD_REF: 'issue-3570',
      PR_BODY: 'Closes #3570',
    });
  });

  it('[GAT-18B] the red-scope environment names the branch that the work order recorded, before the branch of the PR (valid)', async () => {
    const { result, s } = await gate({
      input: {
        state: 'red',
        branch: 'feature-x',
        pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' },
      },
    });
    expect(result.kind).toBe('pass');
    const call = s.exec.calls.find((entry) => entry.args.includes('red-scope.ts'));
    expect(call?.env).toMatchObject({ GITHUB_HEAD_REF: 'feature-x' });
  });

  it('[GAT-18A] a red-scope command that the config names with pnpm runs as pnpm with the head last and no inserted flag (valid)', async () => {
    const { result, s } = await gate({
      rules: [{ match: ['pnpm', '--silent', 'red-scope'] }],
      input: {
        state: 'red',
        pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' },
        commands: {
          redScope: ['pnpm', '--silent', 'red-scope'],
          cleanRoom: ['node', 'clean-room', '{mainClone}'],
          cacheFolder: '.nx/cache',
          preflight: DEFAULT_PREFLIGHT,
          planBase: DEFAULT_PLAN_BASE,
          frozenPaths: DEFAULT_FROZEN_PATHS,
        },
      },
    });
    expect(result.kind).toBe('pass');
    const call = s.exec.calls.find(
      (entry) => entry.command === 'pnpm' && entry.args.includes('red-scope'),
    );
    expect(call?.args).toStrictEqual(['--silent', 'red-scope', FAKE_SHA]);
    expect(call?.cwd).toBe(SAMPLE_MAIN_CLONE);
  });

  it('[GAT-19] fails with gate-token when the token cannot be read', async () => {
    const { result } = await gate({
      input: {
        state: 'red',
        pull: { number: 7, branch: 'issue-3570', body: '' },
        token: () => async () =>
          Promise.resolve(
            err(
              new TrackerError({
                message: 'no token',
                class: 'outage',
                status: undefined,
                write: false,
              }),
            ),
          ),
      },
    });
    expect(result.kind === 'failed' ? result.cause : '').toContain('gate-token');
  });

  it('[GAT-20] returns a follow-up when the red scope list was not read because the plan has no approved verdict', async () => {
    const { result } = await gate({
      input: { state: 'red' },
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source'],
          output: {
            stdout:
              'the approved red-files list was not read: no VERDICT: APPROVED for stage=plan-review from a MEMBER or OWNER',
          },
        },
      ],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-scope' });
  });

  it('[GAT-20A] the first RED push has no PR: the red scope gets the token, the repository, the issue branch and a body that links the issue (valid)', async () => {
    const { result, s } = await gate({ input: { state: 'red', pull: undefined } });
    expect(result).toStrictEqual({ kind: 'pass', head: FAKE_SHA, notes: [] });
    const call = s.exec.calls.find((entry) => entry.args.includes('red-scope.ts'));
    expect(call?.cwd).toBe(SAMPLE_MAIN_CLONE);
    expect(call?.env).toMatchObject({
      GITHUB_TOKEN: 'tok',
      GITHUB_REPOSITORY: SAMPLE_REPOSITORY,
      GITHUB_HEAD_REF: 'issue-3570',
      PR_BODY: 'Closes #3570',
    });
  });

  it('[GAT-20B] the first RED push with a file outside the approved list fails with the red scope log (invalid)', async () => {
    const { result } = await gate({
      input: { state: 'red', pull: undefined },
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source'],
          output: {
            code: 1,
            stdout:
              'RED scope (Q42, Q43): files outside RED scope since abcdef1:\ntools/config/x.json',
          },
        },
      ],
    });
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'red-scope',
      findings: [
        {
          what: 'the red scope check failed: RED scope (Q42, Q43): files outside RED scope since abcdef1: | tools/config/x.json',
          logs: [`${SAMPLE_RUN_DIR}/logs/gate-1-red-scope.log`],
          exit: undefined,
        },
      ],
    });
  });

  it('[GAT-20C] the first RED push fails with gate-token when the token cannot be read, with no PR to blame (exceptional)', async () => {
    const { result, s } = await gate({
      input: {
        state: 'red',
        pull: undefined,
        token: () => async () =>
          Promise.resolve(
            err(
              new TrackerError({
                message: 'no token',
                class: 'outage',
                status: undefined,
                write: false,
              }),
            ),
          ),
      },
    });
    expect(result).toStrictEqual({ kind: 'failed', cause: 'gate-token: no token' });
    expect(s.exec.calls.some((entry) => entry.args.includes('red-scope.ts'))).toBe(false);
  });

  it('[GAT-20D] a request failure while the red scope check reads the plan is tried again, and when it lasts it is an unreachable remote of the environment and no follow-up (exceptional)', async () => {
    const reason = 'GitHub answered 502 for the comments of #3570';
    const { result } = await gate({
      input: { state: 'red', pull: undefined },
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source'],
          output: {
            code: 1,
            stdout: `RED scope (DL-423): the approved red-files list was not read: ${reason}\nmore`,
          },
        },
      ],
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: `gate-remote-unreachable: red-scope: the approved red-files list was not read: ${reason}`,
    });
  });

  it('[GAT-20E] a missing token, an unreadable repository and each plan fact that the model can fix: only the plan facts are a follow-up with the reason (invalid, exceptional)', async () => {
    const facts = [
      'no VERDICT: APPROVED for stage=plan-review from a MEMBER or OWNER',
      'no PLAN READY comment from a MEMBER or OWNER before the approving verdict',
      'the newest plan-review verdict is CHANGES_REQUESTED (comment 9); no VERDICT: APPROVED for stage=plan-review from a MEMBER or OWNER',
      'plan comment 4 was edited at 2026-12-20T10:00:00Z, after the approving verdict at 2026-12-20T09:00:00Z',
      'the pull request body has no "Closes #<n>" line',
    ];
    for (const reason of facts) {
      const { result } = await gate({
        input: { state: 'red', pull: undefined },
        rules: [
          {
            match: ['node', '--conditions=@better-effect/source'],
            output: {
              code: 1,
              stdout: `RED scope (DL-423): the approved red-files list was not read: ${reason}`,
            },
          },
        ],
      });
      expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-scope' });
      expect(whyOf(result)).toBe(`the approved red-files list was not read: ${reason}`);
    }
    for (const reason of ['GITHUB_TOKEN is missing', 'GITHUB_REPOSITORY is missing or malformed']) {
      const { result } = await gate({
        input: { state: 'red', pull: undefined },
        rules: [
          {
            match: ['node', '--conditions=@better-effect/source'],
            output: {
              code: 1,
              stdout: `RED scope (DL-423): the approved red-files list was not read: ${reason}`,
            },
          },
        ],
      });
      expect(result.kind).toBe('failed');
    }
  });

  it('[GAT-20F] a tool fault of the red scope read is not kept in the failure memory: the next round runs the tool again (exceptional)', async () => {
    const made = setup({
      input: { state: 'red', pull: undefined },
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source'],
          output: {
            code: 1,
            stdout:
              'RED scope (DL-423): the approved red-files list was not read: GitHub answered 502',
          },
        },
      ],
    });
    await run(runGates(made.deps, made.input));
    await run(runGates(made.deps, made.input));
    expect(
      made.exec.calls.filter((entry) => entry.args.includes('--conditions=@better-effect/source'))
        .length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('[GAT-21] keeps the secrets out of the gate environment, pins the Nx cache and turns the Nx cloud off', async () => {
    const { s } = await gate();
    const call = s.exec.calls.find((entry) => entry.command === 'pnpm');
    expect(call?.env).toMatchObject({
      PATH: '/bin',
      NX_DAEMON: 'false',
      NX_NO_CLOUD: 'true',
      NX_CACHE_DIRECTORY: `${SAMPLE_MAIN_CLONE}/.nx/cache`,
    });
    expect(call?.env?.['GH_TOKEN']).toBeUndefined();
    expect(call?.env?.['GITHUB_TOKEN']).toBeUndefined();
  });

  it('[GAT-21b] every gate runs without the Nx root, the messaging variables and any gh login, and cannot push', async () => {
    const { s } = await gate({
      env: {
        NX_WORKSPACE_ROOT_PATH: '/main',
        CLAUDECODE: '1',
        CLAUDE_CODE_MESSAGING_SOCKET: '/tmp/s',
        CLAUDE_CODE_MESSAGING_TOKEN: 'tok',
        CLAUDE_CONFIG_DIR: '/cfg',
      },
    });
    expect(s.exec.calls.length).toBeGreaterThan(0);
    for (const call of s.exec.calls) {
      expect(call.env?.['NX_WORKSPACE_ROOT_PATH']).toBeUndefined();
      expect(call.env?.['CLAUDECODE']).toBeUndefined();
      expect(call.env?.['CLAUDE_CODE_MESSAGING_SOCKET']).toBeUndefined();
      expect(call.env?.['CLAUDE_CODE_MESSAGING_TOKEN']).toBeUndefined();
      expect(call.env?.['GH_TOKEN']).toBeUndefined();
      expect(call.env).toMatchObject({
        CLAUDE_CONFIG_DIR: '/cfg',
        GH_CONFIG_DIR: `${SAMPLE_MAIN_CLONE}/.nx/cache/gh-empty`,
        GIT_CONFIG_VALUE_0: 'no-push://agent-director',
      });
    }
  });

  it('[GAT-21c] the red scope is the only gate that gets the token, and it runs from the main clone', async () => {
    const { s } = await gate({
      input: { state: 'red', pull: { number: 7, branch: 'issue-3570', body: '' } },
    });
    const withToken = s.exec.calls.filter((call) => call.env?.['GITHUB_TOKEN'] !== undefined);
    expect(withToken.map((call) => call.cwd)).toStrictEqual([SAMPLE_MAIN_CLONE]);
    const others = s.exec.calls.filter((call) => call.env?.['GITHUB_TOKEN'] === undefined);
    expect(others.every((call) => call.cwd === WORKTREE)).toBe(true);
  });

  it('[GAT-22] a gate command that cannot start ends the gates with gate-tool-fault, not with a follow-up (exceptional)', async () => {
    const { result } = await gate({
      rules: [{ match: ['node', 'clean-room'], error: 'not-installed' }],
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: clean-room: the tool is missing: fake exec not-installed: node',
    });
  });

  it('[GAT-23] fails with stopped-by-a-person when the stop flag is set', async () => {
    const { result } = await gate({ input: { stopped: () => true } });
    expect(result).toStrictEqual({ kind: 'failed', cause: 'stopped-by-a-person' });
  });

  it('[GAT-24] fails when git cannot read the status', async () => {
    const made = setup();
    made.git.failNext('status', 'fatal');
    const outcome = await run(runGates(made.deps, made.input));
    expect(outcome).toMatchObject({ kind: 'ok', value: { kind: 'failed' } });
  });

  it('[GAT-25] writes each gate log under the run folder logs directory', async () => {
    const { s } = await gate({ input: { round: 2 } });
    const logs = s.exec.calls.flatMap((call) => (call.logFile === undefined ? [] : [call.logFile]));
    expect(logs).toContain(`${SAMPLE_RUN_DIR}/logs/gate-2-preflight.log`);
  });
});

describe('sessionPushCheck: unit tests generated from this BDD description: Given a branch and the run commits When the push is checked Then the pushed sha is returned or nothing', () => {
  const input = {
    issue: 3570,
    worktree: WORKTREE,
    baseSha: 'b'.repeat(40),
    directorHead: FAKE_SHA,
  };

  it('[GAT-26] returns the remote head when it is a run commit', async () => {
    const git = fakeGit({ remote: { 'issue-3570': 'c'.repeat(40) }, own: ['c'.repeat(40)] });
    expect(await run(sessionPushCheck(git, input))).toStrictEqual({
      kind: 'ok',
      value: 'c'.repeat(40),
    });
  });

  it('[GAT-26B] reads the recorded branch of an adopted PR and not issue-<n> (valid)', async () => {
    const git = fakeGit({ remote: { 'feature-x': 'c'.repeat(40) }, own: ['c'.repeat(40)] });
    expect(await run(sessionPushCheck(git, { ...input, branch: 'feature-x' }))).toStrictEqual({
      kind: 'ok',
      value: 'c'.repeat(40),
    });
    expect(await run(sessionPushCheck(git, input))).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[GAT-27] returns nothing when there is no remote branch', async () => {
    const git = fakeGit({ own: ['c'.repeat(40)] });
    expect(await run(sessionPushCheck(git, input))).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[GAT-28] returns nothing when git fails', async () => {
    const git = fakeGit({ remote: { 'issue-3570': 'c'.repeat(40) } });
    git.failNext('ownCommits', 'fatal');
    expect(await run(sessionPushCheck(git, input))).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[GAT-29] [regression] asks for a fresh remote head, so a push of the session is found when the kept head of a full fetch is older (valid)', async () => {
    const pushed = 'c'.repeat(40);
    const fake = fakeGit({ remote: { 'issue-3570': pushed }, own: [pushed] });
    const git: typeof fake = {
      ...fake,
      remoteHead: (branch, read) =>
        read === 'fresh' ? fake.remoteHead(branch) : async () => Promise.resolve(ok(FAKE_SHA)),
    };
    expect(await run(sessionPushCheck(git, input))).toStrictEqual({ kind: 'ok', value: pushed });
  });
});
