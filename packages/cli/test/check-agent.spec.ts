/*
Feature: check agent mode (one batch of findings per run)
  As an agent that fixes a migrated project round by round
  I want `check --format=agent` to print only the first few findings and say how many are left
  So that each round is small enough to fix, commit and review alone, and the next run shows the next batch

  Background:
    Given a project in a temp directory with real files
    And the batch size default is the named constant CHECK_DEFAULTS.agentBatchSize of @better-effect/lint
    And findings are ordered by severity, then file, then line (all findings of a run are errors, so file then line decides)

  @DL-49 @G3-CC-10 @CC-15
  Scenario: the default batch size is a named constant of 10
    When the package entry of @better-effect/lint is loaded
    Then CHECK_DEFAULTS.agentBatchSize is 10
    And CHECK_DEFAULTS cannot be changed at run time

  @DL-49 @G3-CC-10
  Scenario: 137 findings show the first 10 and the number left
    Given 137 findings
    When the batch of size 10 is taken
    Then 10 findings are shown, in file and line order
    And the last line is "10 of 137 findings shown, 127 left. Fix these, commit, run again."

  @DL-49
  Scenario: fewer findings than the batch size are all shown with 0 left
    Given 3 findings
    When the batch of size 10 is taken
    Then all 3 are shown
    And the last line is "3 of 3 findings shown, 0 left. Fix these, commit, run again."

  @DL-49
  Scenario: no findings give an empty batch
    Given no findings
    When the batch of size 10 is taken
    Then nothing is shown and the last line is "0 of 0 findings shown, 0 left. Fix these, commit, run again."

  @DL-49 @SP-agent-order
  Scenario: the order is by file, then line, and does not depend on discovery order
    Given findings found in the order b.ts:9, a.ts:20, a.ts:3, a package-level finding without a line in a.ts
    When the batch is taken
    Then the shown order is a.ts (no line), a.ts:3, a.ts:20, b.ts:9

  @DL-49
  Scenario: the same tree shown twice gives the same batch
    Given a project with 12 files that still import Effect
    When `check --format=agent` runs twice
    Then both runs exit 1 and print 11 lines
    And the two runs print identical lines

  @DL-49 @Q41
  Scenario: the command prints the batch of a real project
    Given a project with 12 files that still import Effect
    When `check --format=agent` runs
    Then 10 finding lines are printed, each in the usual "<file>:<line>: <rule>: <message>" format
    And the last line is "2 more findings remain; fix this batch, commit, then run `better-effect check --format=agent` again."
    And the files named are the first 10 in file order

  @DL-49 @Q41
  Scenario: warnings are not part of a batch
    Given a project with a transitive Effect package in the lockfile and no findings
    When `check --format=agent` runs without strict
    Then no warning line is printed, the only line is "No findings remain." and the exit code is 0

  @DL-49 @G3-CC-10 @Q41
  Scenario: --batch-size changes the batch
    Given a project with 12 files that still import Effect
    When `check --format=agent --batch-size 3` runs
    Then 3 finding lines are printed
    And the last line is "9 more findings remain; fix this batch, commit, then run `better-effect check --format=agent --batch-size 3` again."

  @DL-49
  Scenario: the exit code does not depend on the mode
    Given a project with findings, and a clean project
    When `check --format=agent` runs on each
    Then the first exits 1 and the second exits 0, the same as `check` without the option

  @DL-49 @Q39 @Q40
  Scenario: the arguments are read
    When the arguments are --format=agent
    Then agent is true, json is false and no batch size is given
    When the arguments are --format=agent and --batch-size 3
    Then agent is true and the batch size is 3

  @Q39 @Q40
  Scenario: --format=text reads as the text output
    When the arguments are --format=text
    Then strict and json are false and the options hold no agent and no batch size

  Scenario: [regression] no arguments read as the text output
    When there are no arguments
    Then strict and json are false and the options hold no agent and no batch size

  @DL-49 @Q41 @PC-042
  Scenario Outline: an invalid batch size is a usage error
    When the arguments are --format=agent --batch-size <value>
    Then the exit code is the usage exit code 2 and no check ran
    And the output contains "--batch-size needs a whole number from 1 to 9007199254740991"
    Examples:
      | value                  |
      | 0                      |
      | -1                     |
      | abc                    |
      | 2.5                    |
      | (missing)              |
      | 9007199254740992       |
      | 9007199254740993       |
      | 1000000000000000000000 |
      | 400 nines              |

  @Q41 @PC-042
  Scenario: the largest batch size prints a command that reads back
    Given a project with 12 files that still import Effect
    When `check --strict --format=agent --batch-size 9007199254740991` runs
    Then 12 finding lines are printed
    And the last line is "This batch holds the last 12 findings; fix them, commit, then run `better-effect check --strict --format=agent --batch-size 9007199254740991` again to confirm that none remain."
    When the arguments of the printed command are read
    Then they give the same options as the arguments of the run

  @Q40
  Scenario Outline: --batch-size needs --format=agent
    When the command runs with <arguments>
    Then the exit code is 2, the output contains "--batch-size needs --format=agent" and no check ran
    Examples:
      | arguments                    |
      | --batch-size 3               |
      | --format=text --batch-size 3 |
      | --format=json --batch-size 3 |

  @Q39 @Q40
  Scenario: a bare --agent names --format=agent
    When the command runs with --agent
    Then the exit code is 2, the output contains "--agent is now --format=agent" and no check ran

  @Q39
  Scenario: [regression] --agent=claude is still an unknown option
    When the command runs with --agent=claude
    Then the exit code is 2, the output contains "Unknown option: --agent=claude" and no check ran

  @Q40
  Scenario Outline: a bad --format value is a usage error
    When the command runs with <argument>
    Then the exit code is 2, the output contains "--format must be one of text, json, agent" and no check ran
    Examples:
      | argument     |
      | --format=xml |
      | --format=    |
      | --format     |

  @Q40
  Scenario Outline: --format given twice is a usage error
    When the command runs with <arguments>
    Then the exit code is 2, the output contains "--format is given twice" and no check ran
    Examples:
      | arguments                   |
      | --format=json --format=agent  |
      | --format=agent --format=agent |

  @Q41
  Scenario Outline: the last line says how many findings remain and the command to run
    Given a project with <count> files that still import Effect
    When the command runs with <arguments>
    Then the exit code is 1 and the last line is <line>
    Examples:
      | count | arguments                              | line |
      | 11    | --format=agent                         | "1 more finding remains; fix this batch, commit, then run `better-effect check --format=agent` again." |
      | 12    | --strict --format=agent                | "2 more findings remain; fix this batch, commit, then run `better-effect check --strict --format=agent` again." |
      | 12    | --batch-size 3 --format=agent --strict | "9 more findings remain; fix this batch, commit, then run `better-effect check --strict --format=agent --batch-size 3` again." |

  @Q41
  Scenario Outline: a batch that holds every remaining finding asks for a confirming run
    Given a project with <count> files that still import Effect
    When `check --format=agent` runs
    Then the exit code is 1, <count> finding lines are printed and the last line is <line>
    Examples:
      | count | line |
      | 1     | "This batch holds the last finding; fix it, commit, then run `better-effect check --format=agent` again to confirm that none remain." |
      | 3     | "This batch holds the last 3 findings; fix them, commit, then run `better-effect check --format=agent` again to confirm that none remain." |
      | 10    | "This batch holds the last 10 findings; fix them, commit, then run `better-effect check --format=agent` again to confirm that none remain." |

Unit tests are generated from this BDD description.
*/
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { afterAll, describe, expect, it } from '@rstest/core';
import { agentBatch, parseCheckArgs, runCheckCommand } from '../src/check.ts';
import type { Exec, ExecResult, Fs, Ports } from '../src/ports.ts';
import type { CheckFinding } from '../src/types.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';

const SUMMARY = 'Fix these, commit, run again.';

const CLEAN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const CLEAN_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const noop = op<{ errors: never }>('noop')(async () => 1);",
  '',
].join('\n');

/** Files src/f01.ts .. src/f<count>.ts that each still import Effect. */
function lateFiles(count: number): Record<string, string> {
  const files: Record<string, string> = { 'package.json': CLEAN_PACKAGE };
  for (let n = 1; n <= count; n += 1) {
    const name = `src/f${String(n).padStart(2, '0')}.ts`;
    files[name] = "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";
  }
  return files;
}

function manyFindings(count: number): CheckFinding[] {
  const found: CheckFinding[] = [];
  for (let n = 0; n < count; n += 1) {
    found.push({
      rule: 'CK-01',
      file: `src/f${String(n).padStart(3, '0')}.ts`,
      line: 1,
      message: 'm',
    });
  }
  return found;
}

/** The value one above `Number.MAX_SAFE_INTEGER`, one `Number` rounds, one it prints as `1e+21`, one it makes `Infinity`. */
const TOO_LARGE: readonly (readonly [string, string])[] = [
  ['9007199254740992', '9007199254740992'],
  ['9007199254740993', '9007199254740993'],
  ['1000000000000000000000', '1000000000000000000000'],
  ['400 nines', '9'.repeat(400)],
];

const BATCH_SIZE_RANGE = '--batch-size needs a whole number from 1 to 9007199254740991';

const AGENT_RERUN = 'better-effect check --format=agent';

const idleExec: Exec = {
  run: (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
};
const ports: Ports = { ...realPorts, exec: idleExec };

const LOCKFILE = [
  "lockfileVersion: '9.0'",
  'importers:',
  '  .:',
  '    dependencies:',
  '      some-lib:',
  '        specifier: 1.0.0',
  '        version: 1.0.0',
  'packages:',
  '  some-lib@1.0.0:',
  '    resolution: {integrity: sha512-aaa}',
  "  '@effect/platform@0.1.0':",
  '    resolution: {integrity: sha512-bbb}',
  'snapshots:',
  '  some-lib@1.0.0:',
  '    dependencies:',
  "      '@effect/platform': 0.1.0",
  "  '@effect/platform@0.1.0': {}",
  '',
].join('\n');

/** Runs the command on a one-finding project through a file system port that records and refuses every call. */
async function runUnchecked(
  args: readonly string[],
): Promise<{ outcome: Awaited<ReturnType<typeof runCheckCommand>>; calls: string[] }> {
  const dir = await makeProject(lateFiles(1));
  const project = await projectInfo(dir);
  const calls: string[] = [];
  const refuse = (call: string) => (): Promise<never> => {
    calls.push(call);
    return Promise.reject(new Error(`a check ran: ${call}`));
  };
  const fsPort: Fs = {
    readText: refuse('readText'),
    writeText: refuse('writeText'),
    exists: refuse('exists'),
    list: refuse('list'),
    rename: refuse('rename'),
    remove: refuse('remove'),
  };
  const outcome = await runCheckCommand(args, project, { ...ports, fs: fsPort });
  return { outcome, calls };
}

/** Asserts a usage error that names `text`, before any check ran. */
async function expectUsageError(args: readonly string[], text: string): Promise<void> {
  expect(parseCheckArgs(args).ok).toBe(false);
  const { outcome, calls } = await runUnchecked(args);
  expect(outcome.exitCode).toBe(2);
  expect(outcome.lines.join('\n')).toContain(text);
  expect(calls).toEqual([]);
}

afterAll(cleanupProjects);

describe('check agent mode', () => {
  it('[DL-49] the default batch size is a named constant of 10', () => {
    expect(CHECK_DEFAULTS.agentBatchSize).toBe(10);
    expect(Object.isFrozen(CHECK_DEFAULTS)).toBe(true);
  });

  it('[DL-49] 137 findings show the first 10 and the number left', () => {
    const batch = agentBatch(manyFindings(137).reverse(), 10);
    expect(batch.shown).toHaveLength(10);
    expect(batch.shown.map((f) => f.file)).toEqual(manyFindings(10).map((f) => f.file));
    expect(batch.total).toBe(137);
    expect(batch.left).toBe(127);
    expect(batch.summary).toBe(`10 of 137 findings shown, 127 left. ${SUMMARY}`);
  });

  it('[DL-49] fewer findings than the batch size are all shown with 0 left', () => {
    const batch = agentBatch(manyFindings(3), 10);
    expect(batch.shown).toHaveLength(3);
    expect(batch.summary).toBe(`3 of 3 findings shown, 0 left. ${SUMMARY}`);
  });

  it('[DL-49] no findings give an empty batch', () => {
    const batch = agentBatch([], 10);
    expect(batch.shown).toEqual([]);
    expect(batch.summary).toBe(`0 of 0 findings shown, 0 left. ${SUMMARY}`);
  });

  it('[DL-49] the order is by file, then line, and does not depend on discovery order', () => {
    const batch = agentBatch(
      [
        { rule: 'R', file: 'b.ts', line: 9, message: 'm' },
        { rule: 'R', file: 'a.ts', line: 20, message: 'm' },
        { rule: 'R', file: 'a.ts', line: 3, message: 'm' },
        { rule: 'R', file: 'a.ts', message: 'm' },
      ],
      10,
    );
    expect(batch.shown.map((f) => `${f.file}:${String(f.line ?? '-')}`)).toEqual([
      'a.ts:-',
      'a.ts:3',
      'a.ts:20',
      'b.ts:9',
    ]);
  });

  it('[DL-49] the same tree shown twice gives the same batch', async () => {
    const dir = await makeProject(lateFiles(12));
    const first = await runCheckCommand(['--format=agent'], await projectInfo(dir), ports);
    const second = await runCheckCommand(['--format=agent'], await projectInfo(dir), ports);
    expect(first.exitCode).toBe(1);
    expect(first.lines).toHaveLength(11);
    expect(second.exitCode).toBe(1);
    expect(second.lines).toEqual(first.lines);
  });

  it('[DL-49] the command prints the batch of a real project', async () => {
    const dir = await makeProject(lateFiles(12));
    const outcome = await runCheckCommand(['--format=agent'], await projectInfo(dir), ports);
    expect(outcome.lines).toHaveLength(11);
    expect(outcome.lines[10]).toBe(
      `2 more findings remain; fix this batch, commit, then run \`${AGENT_RERUN}\` again.`,
    );
    const files = outcome.lines.slice(0, 10).map((line) => line.split(':')[0]);
    expect(files).toEqual(
      Array.from({ length: 10 }, (_, n) => `src/f${String(n + 1).padStart(2, '0')}.ts`),
    );
    for (const line of outcome.lines.slice(0, 10)) {
      expect(line).toMatch(/^src\/f\d\d\.ts:1: [^:]+: .+$/);
    }
  });

  it('[DL-49] warnings are not part of a batch', async () => {
    const dir = await makeProject({
      'src/a.ts': CLEAN_SOURCE,
      'package.json': CLEAN_PACKAGE,
      'pnpm-lock.yaml': LOCKFILE,
    });
    const outcome = await runCheckCommand(['--format=agent'], await projectInfo(dir), ports);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.lines).toEqual(['No findings remain.']);
  });

  it('[DL-49] --batch-size changes the batch', async () => {
    const dir = await makeProject(lateFiles(12));
    const outcome = await runCheckCommand(
      ['--format=agent', '--batch-size', '3'],
      await projectInfo(dir),
      ports,
    );
    expect(outcome.lines).toHaveLength(4);
    expect(outcome.lines[3]).toBe(
      `9 more findings remain; fix this batch, commit, then run \`${AGENT_RERUN} --batch-size 3\` again.`,
    );
  });

  it('[DL-49] the exit code does not depend on the mode', async () => {
    const dirty = await makeProject(lateFiles(2));
    const clean = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
    for (const [dir, exitCode] of [
      [dirty, 1],
      [clean, 0],
    ] as const) {
      const agent = await runCheckCommand(['--format=agent'], await projectInfo(dir), ports);
      const plain = await runCheckCommand([], await projectInfo(dir), ports);
      expect(agent.exitCode).toBe(exitCode);
      expect(plain.exitCode).toBe(exitCode);
    }
  });

  it('[DL-49] the arguments are read', () => {
    expect(parseCheckArgs(['--format=agent'])).toEqual({
      ok: true,
      options: { strict: false, json: false, agent: true },
    });
    expect(parseCheckArgs(['--format=agent', '--batch-size', '3'])).toEqual({
      ok: true,
      options: { strict: false, json: false, agent: true, batchSize: 3 },
    });
  });

  it('[FA-03] --format=text reads as the text output', () => {
    expect(parseCheckArgs(['--format=text'])).toEqual({
      ok: true,
      options: { strict: false, json: false },
    });
  });

  it('[FA-03] [regression] no arguments read as the text output', () => {
    expect(parseCheckArgs([])).toEqual({ ok: true, options: { strict: false, json: false } });
  });

  const invalidSizes: readonly (readonly [string, string | undefined])[] = [
    ['0', '0'],
    ['-1', '-1'],
    ['abc', 'abc'],
    ['2.5', '2.5'],
    ['missing', undefined],
    ...TOO_LARGE,
  ];
  for (const [title, value] of invalidSizes) {
    it(`[DL-49] an invalid batch size (${title}) is a usage error`, async () => {
      const args = ['--format=agent', '--batch-size', ...(value === undefined ? [] : [value])];
      await expectUsageError(args, BATCH_SIZE_RANGE);
    });
  }

  it('[FA-17] the largest batch size and its printed command read back', async () => {
    const dir = await makeProject(lateFiles(12));
    const args = ['--strict', '--format=agent', '--batch-size', '9007199254740991'];
    const outcome = await runCheckCommand(args, await projectInfo(dir), ports);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.lines).toHaveLength(13);
    const last = outcome.lines[12] ?? '';
    expect(last).toBe(
      'This batch holds the last 12 findings; fix them, commit, then run `better-effect check --strict --format=agent --batch-size 9007199254740991` again to confirm that none remain.',
    );
    const printed = /`better-effect check ([^`]+)`/.exec(last)?.[1] ?? '';
    const options = { strict: true, json: false, agent: true, batchSize: 9_007_199_254_740_991 };
    expect(parseCheckArgs(printed.split(' '))).toEqual({ ok: true, options });
    expect(parseCheckArgs(args)).toEqual({ ok: true, options });
  });

  for (const args of [
    ['--batch-size', '3'],
    ['--format=text', '--batch-size', '3'],
    ['--format=json', '--batch-size', '3'],
  ]) {
    it(`[FA-05] --batch-size needs --format=agent (${args.join(' ')})`, async () => {
      await expectUsageError(args, '--batch-size needs --format=agent');
    });
  }

  it('[FA-06] a bare --agent names --format=agent', async () => {
    await expectUsageError(['--agent'], '--agent is now --format=agent');
  });

  it('[FA-06] [regression] --agent=claude is still an unknown option', async () => {
    await expectUsageError(['--agent=claude'], 'Unknown option: --agent=claude');
  });

  for (const argument of ['--format=xml', '--format=', '--format']) {
    it(`[FA-08] a bad --format value (${argument}) is a usage error`, async () => {
      await expectUsageError([argument], '--format must be one of text, json, agent');
    });
  }

  for (const args of [
    ['--format=json', '--format=agent'],
    ['--format=agent', '--format=agent'],
  ]) {
    it(`[FA-09] --format given twice (${args.join(' ')}) is a usage error`, async () => {
      await expectUsageError(args, '--format is given twice');
    });
  }

  for (const [count, args, line] of [
    [
      11,
      ['--format=agent'],
      `1 more finding remains; fix this batch, commit, then run \`${AGENT_RERUN}\` again.`,
    ],
    [
      12,
      ['--strict', '--format=agent'],
      '2 more findings remain; fix this batch, commit, then run `better-effect check --strict --format=agent` again.',
    ],
    [
      12,
      ['--batch-size', '3', '--format=agent', '--strict'],
      '9 more findings remain; fix this batch, commit, then run `better-effect check --strict --format=agent --batch-size 3` again.',
    ],
  ] as const) {
    it(`[FA-12] the last line with findings left (${args.join(' ')})`, async () => {
      const dir = await makeProject(lateFiles(count));
      const outcome = await runCheckCommand(args, await projectInfo(dir), ports);
      expect(outcome.exitCode).toBe(1);
      expect(outcome.lines.at(-1)).toBe(line);
    });
  }

  for (const [count, start] of [
    [1, 'This batch holds the last finding; fix it'],
    [3, 'This batch holds the last 3 findings; fix them'],
    [10, 'This batch holds the last 10 findings; fix them'],
  ] as const) {
    it(`[FA-13] the last batch asks for a confirming run (findings: ${String(count)})`, async () => {
      const dir = await makeProject(lateFiles(count));
      const outcome = await runCheckCommand(['--format=agent'], await projectInfo(dir), ports);
      expect(outcome.exitCode).toBe(1);
      expect(outcome.lines).toHaveLength(count + 1);
      expect(outcome.lines[count]).toBe(
        `${start}, commit, then run \`${AGENT_RERUN}\` again to confirm that none remain.`,
      );
    });
  }
});
