import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const AGENTS = 'AGENTS.md';
const PROCESS = 'docs/process.md';
const WORKFLOW = '.github/workflows/ci.yml';
const RUNBOOKS = 'docs/agent-guide/runbooks';
const RED = `${RUNBOOKS}/red.md`;
const REPOSITORY_GATES = ['format-check', 'boundaries', 'clean-room', 'changed-lint', 'pr-size'];
const STUB_CALL = 'return notImplemented();';
const AMBIENT_LIMIT = 'does not import the kernel yet';
const VERIFIED_LINE = 'VERIFIED sha=<main sha> files=<n> command="<cmd>" findings=0';

const textOf = (file: string): string => readFileSync(path.join(REPOSITORY, file), 'utf8');

const linesOf = (file: string): readonly string[] => textOf(file).split('\n');

function lineStarting(file: string, start: string): string {
  const line = linesOf(file).find((candidate) => candidate.startsWith(start));
  assert(line !== undefined, `${file} has no line that starts with ${start}`);
  return line;
}

function states(file: string, start: string, ...parts: readonly (string | number)[]): void {
  const line = lineStarting(file, start);
  const wanted = parts.map((part) =>
    typeof part === 'number' ? `/issues/${String(part)})` : part,
  );
  expect(wanted.filter((part) => !line.includes(part))).toEqual([]);
}

function gatesSection(): readonly string[] {
  const lines = linesOf(PROCESS);
  const from = lines.indexOf('## Gates');
  const to = lines.findIndex((line, index) => index > from && line.startsWith('## '));
  return lines.slice(from + 1, to);
}

const bare = (line: string): string =>
  line
    .replace(/\s+#\s.*$/, '')
    .replace(/\s--skip-nx-cache/, '')
    .replace(/\s--output-style=\S+/, '')
    .trim();

const workflowCommands = (): readonly string[] =>
  linesOf(WORKFLOW)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('run: '))
    .map((line) => line.slice('run: '.length));

const targetsOf = (command: string): readonly string[] =>
  / -t (\S+)/.exec(command)?.[1]?.split(',') ?? [];

const gateTargets = (commands: readonly string[], target: string): readonly string[] =>
  commands.map(targetsOf).find((targets) => targets.includes(target)) ?? [];

const localCommands = (): readonly string[] =>
  gatesSection().filter((line) => line.startsWith('pnpm nx '));

describe('process documents state the queued decisions', () => {
  it('[PD-01] the local affected command is the one of the pull request workflow', () => {
    const local = localCommands().find((line) => line.startsWith('pnpm nx affected -t'));
    const workflow = workflowCommands().find((line) => line.startsWith('pnpm nx affected -t'));

    expect(local).toBeDefined();
    expect(bare(local ?? '')).toBe(bare(workflow ?? ''));
    expect(
      localCommands().filter((line) => line.startsWith('pnpm nx run-many -t typecheck')),
    ).toEqual([]);
  });

  it('[PD-02] the local repository gates are the five of DL-314 and the workflow runs each', () => {
    const local = gateTargets(localCommands(), 'changed-lint');
    const workflow = gateTargets(workflowCommands(), 'changed-lint');

    expect(local).toEqual(REPOSITORY_GATES);
    expect(REPOSITORY_GATES.filter((gate) => !workflow.includes(gate))).toEqual([]);
  });

  it('[PD-03] the rule before every push names the affected projects and DL-314', () => {
    states(AGENTS, '- **Before every push:**', 'affected projects', 2057);
  });

  it('[PD-04] one bullet bans as assertions and keeps as const and satisfies', () => {
    states(AGENTS, '- **No `as` type assertions', '`as const`', '`satisfies`', 2009, 'tests', 2017);
  });

  it('[PD-05] the clean-room bullet gives the DL-287 allow reason', () => {
    states(AGENTS, '- **Clean room', 'generic TS idiom; DL-287; #<issue>', 1737);
  });

  it('[PD-06] the three RED scope texts say a stub calls the kernel notImplemented', () => {
    states(AGENTS, '- **RED scope', STUB_CALL, 1698, AMBIENT_LIMIT, '#1722');
    states(PROCESS, '**RED scope', STUB_CALL, 1698, AMBIENT_LIMIT, '#1722');
    states(RED, '3. **Failing spec**', STUB_CALL);
  });

  it('[PD-07] the GREEN scope bullet lets the file list grow by a conversion file', () => {
    states(AGENTS, '- **GREEN scope', 1698, 1738, 'row I38');
  });

  it('[PD-08] a paragraph states the one-line additions of DL-288', () => {
    states(
      PROCESS,
      '**One-line additions',
      'RED or GREEN',
      1738,
      'without a new plan round',
      'names the line and the convention',
      'reviewer checks it',
      'still needs the planner',
    );
  });

  it('[PD-09] the issue table has the rows I38 and I39', () => {
    states(PROCESS, '| I38 ', 'PLAN GAP (DL-276): <files>', 1698);
    states(
      PROCESS,
      '| I39 ',
      'PLAN FILES ADDED (DL-276): <files>',
      'No plan-review round',
      '2000 added lines',
      'merges first',
    );
  });

  it('[PD-10] a verify-only or delivered issue closes without a pull request', () => {
    states(AGENTS, '- One issue is one concern', 'verify-only', 1700, 2104);
    states(PROCESS, '| I40 ', VERIFIED_LINE, 'delivered-by=#<PR>', 2104);
    states(
      PROCESS,
      '| I41 ',
      'VERDICT: APPROVED',
      'another vendor',
      'The supervisor pass closes the issue',
    );
    states(`${RUNBOOKS}/planning.md`, '   - **Verify-only', 'row I40');
    states(`${RUNBOOKS}/plan-review.md`, '- **Verify-only', 'row I41');
  });

  it('[PD-11] GREEN carries RED commits and a fresh RED reviewer writes the new RED-SHA', () => {
    states(
      PROCESS,
      '**GREEN carries RED commits',
      'RED-SHA',
      1729,
      'fresh RED reviewer from another vendor',
      'frozen paths',
      'before code review',
    );
    states(PROCESS, '| I42 ', 'RED CARRIED sha=<sha>');
    states(`${RUNBOOKS}/red-review.md`, '   - **Carried RED', 'RED CARRIED', 'frozen paths', 'P02');
  });

  it('[PD-12] a pause on new work stops only claims on issues without an open pull request', () => {
    states(
      PROCESS,
      '**A pause on new work',
      'open PR',
      'P0 issues the owner names',
      'Filing',
      1735,
    );
  });

  it('[PD-13] every naming decision gets its vocabulary row issue in the same pass', () => {
    states(
      `${RUNBOOKS}/owner-desk.md`,
      '5. **Enforcement**',
      'tools/scripts/vocabulary.json',
      'in the same pass',
      2024,
    );
  });

  it('[PD-14] Effect code held as test input strings is data under the wildcard rule', () => {
    states(AGENTS, '- **No wildcard module syntax', 'test input strings', 2107);
  });

  it('[PD-15] a cleanup repair is one commit with the same spec names and passing count', () => {
    states(
      PROCESS,
      '**Cleanup repair',
      'one commit',
      'no new test',
      'what the cleanup removes',
      'same spec names',
      'passing count',
      'bug in a frozen path still needs a failing commit',
      2108,
    );
    states(RED, '8. **Test repair', 'cleanup repair', 'one commit', 'PR body');
  });
});
