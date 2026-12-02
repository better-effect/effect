/*
@tools @ci
Feature: CI workflow runs the pnpm check gates
  Every pull request to main gets one GitHub Actions job named CI that runs the gates of pnpm check.
  The per-project targets run on the projects affected against origin/main. The repository-wide
  targets of the tools project run on every pull request, because affected alone would skip them.
  The gate list has one home, scripts.check in package.json, and the workflow may not drift from it.
  The cases read .github/workflows/ci.yml, package.json and docs/process.md as text. This is
  repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  Scenario: [CI-01] the workflow token can only read (valid)
    Given the workflow .github/workflows/ci.yml
    When its token permissions are read
    Then "permissions:" grants "contents: read"
    And no line grants a "write" scope

  Scenario: [CI-02] the workflow runs the same gate targets as pnpm check (valid)
    Given the workflow .github/workflows/ci.yml and scripts.check in package.json
    When the "-t" lists of its "pnpm nx affected" and "pnpm nx run-many ... -p tools" commands are joined
    Then they hold exactly the targets of the "-t" list of scripts.check
    And each of these commands runs in a separate named step:
      "pnpm nx sync:check"
      "pnpm nx run-many -t build -p lint"
      "pnpm nx affected -t lint,typecheck,test,build,size --base=origin/main"
      "pnpm nx run-many -t format-check,test,boundaries,clean-room,jscpd,behaviour-coverage,banned-words -p tools"

  Scenario: [CI-03] a gate dropped from the workflow is reported (invalid)
    Given a copy of .github/workflows/ci.yml without the "banned-words" target
    When the copy is compared with the targets of scripts.check
    Then exactly "banned-words" is reported missing

  Scenario: [CI-04] pnpm check runs banned-words and leaves frozen-tests out (valid)
    Given scripts.check in package.json
    When its targets are read
    Then they include "banned-words"
    And the script does not name "frozen-tests", which cannot run without a RED sha

  Scenario: [CI-05] the clean-room reference is fetched at the pinned commit before the gate (valid and invalid)
    Given the workflow .github/workflows/ci.yml and docs/process.md
    When the commit after "git -C ai-plans/upstream/effect-src checkout" is read from each
    Then both name the same commit of 40 hex characters
    And the reference is cloned into ai-plans/upstream/effect-src and checked out before the step that runs the clean-room target
    But a copy of the workflow that checks out another commit does not match the pin of docs/process.md
    And a command text without that checkout has no pin

  Scenario: [CI-06] every action is pinned to a commit and names its version (valid and invalid)
    Given the workflow .github/workflows/ci.yml
    When its "uses:" lines are checked
    Then each names a commit of 40 hex characters followed by "# v<version>"
    But "uses: actions/checkout@v7" is reported unpinned
    And a commit without the version comment is reported unpinned

  Scenario: [CI-07] every pull request to main is checked with the full history (valid)
    Given the workflow .github/workflows/ci.yml
    When its triggers and its checkout step are read
    Then "on:" has only "pull_request:", and that has only "branches: [main]"
    And so there is no "types:", "paths:" or "paths-ignore:" filter
    And the actions/checkout step sets "fetch-depth: 0"

  Scenario: [CI-08] the one job has the name of the required check (valid)
    Given the workflow .github/workflows/ci.yml
    When its jobs are read
    Then there is exactly one job
    And its name is exactly "CI"

  Scenario: [CI-09] the name of a failing step says how to reproduce it (valid)
    Given the workflow .github/workflows/ci.yml
    When the steps that have "run:" are read
    Then each of them has a "name:" that contains "pnpm", "git" or "npm"

Unit tests are generated from this BDD description.
*/

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const WORKFLOW_FILE = '.github/workflows/ci.yml';
const PROCESS_FILE = 'docs/process.md';
const GATE_COMMANDS: readonly string[] = [
  'pnpm nx sync:check',
  'pnpm nx run-many -t build -p lint',
  'pnpm nx affected -t lint,typecheck,test,build,size --base=origin/main',
  'pnpm nx run-many -t format-check,test,boundaries,clean-room,jscpd,behaviour-coverage,banned-words -p tools',
];
/** The `-t` list of an affected command, or of a run-many command on the tools project. */
const GATE_TARGETS = /pnpm nx (?:affected -t ([\w,:-]+)|run-many -t ([\w,:-]+) -p tools\b)/g;
const CHECK_TARGETS = /\bnx run-many -t ([\w,:-]+)/;
const CLONE = /git clone [^\n]*ai-plans\/upstream\/effect-src\b/;
const PIN = /git -C ai-plans\/upstream\/effect-src checkout\s+([0-9a-f]{40})\b/;
const USES = /^\s*(?:-\s+)?uses:\s*(.+)$/;
const PINNED = /^[\w./-]+@[0-9a-f]{40} # v\d/;
const FULL_SHA = /^[0-9a-f]{40}$/;
const OTHER_SHA = '0'.repeat(40);

interface Entry {
  readonly value: string;
  readonly nested: readonly string[];
}

interface Step {
  readonly lines: readonly string[];
  readonly name: string;
  readonly uses: string;
  readonly run: string;
}

function readRepoFile(relative: string): string {
  return readFileSync(path.join(REPO_ROOT, relative), 'utf8');
}

const workflow = (): string => readRepoFile(WORKFLOW_FILE);

// The repository has no YAML parser (EA-01), so the workflow is read by indentation.
function yamlLines(text: string): readonly string[] {
  return text.split('\n').filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function shallowest(lines: readonly string[]): number {
  return Math.min(...lines.map(indentOf));
}

function ownKeys(lines: readonly string[]): readonly string[] {
  const depth = shallowest(lines);
  return lines
    .filter((line) => indentOf(line) === depth)
    .map((line) => line.trim().split(':')[0] ?? '');
}

function entry(lines: readonly string[], key: string): Entry | undefined {
  const depth = shallowest(lines);
  const start = lines.findIndex(
    (line) => indentOf(line) === depth && line.trim().startsWith(`${key}:`),
  );
  const head = lines[start];
  if (head === undefined) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => indentOf(line) <= depth);
  const raw = head
    .trim()
    .slice(key.length + 1)
    .trim();
  return {
    value: raw.replace(/^(['"])(.*)\1$/, '$2'),
    nested: end === -1 ? rest : rest.slice(0, end),
  };
}

function under(lines: readonly string[], key: string): readonly string[] {
  return entry(lines, key)?.nested ?? [];
}

function valueOf(lines: readonly string[], key: string): string {
  return entry(lines, key)?.value ?? '';
}

/** The script of a step: the inline value, or the lines of a literal or folded block. */
function runOf(lines: readonly string[]): string {
  const found = entry(lines, 'run');
  if (found === undefined) return '';
  if (!/^[|>]/.test(found.value)) return found.value;
  const separator = found.value.startsWith('>') ? ' ' : '\n';
  return found.nested
    .map((line) => line.trim())
    .join(separator)
    .replace(/\s*\\\n/g, ' ');
}

function toStep(lines: readonly string[]): Step {
  return {
    lines,
    name: valueOf(lines, 'name'),
    uses: valueOf(lines, 'uses'),
    run: runOf(lines),
  };
}

function stepChunks(lines: readonly string[]): readonly (readonly string[])[] {
  const depth = shallowest(lines);
  const chunks: string[][] = [];
  for (const line of lines) {
    if (indentOf(line) === depth && line.trim().startsWith('- ')) {
      chunks.push([line.replace('- ', '  ')]);
    } else {
      chunks.at(-1)?.push(line);
    }
  }
  return chunks;
}

function jobsOf(text: string): readonly string[] {
  return under(yamlLines(text), 'jobs');
}

function stepsOf(text: string): readonly Step[] {
  const jobs = jobsOf(text);
  return ownKeys(jobs).flatMap((job) => stepChunks(under(under(jobs, job), 'steps')).map(toStep));
}

/** Only what the steps execute: a command quoted in a step name or a comment does not count. */
function commandsOf(text: string): string {
  return stepsOf(text)
    .map((step) => step.run)
    .join('\n');
}

function targetsIn(commands: string): readonly string[] {
  const found = [...commands.matchAll(GATE_TARGETS)].flatMap((match) =>
    (match[1] ?? match[2] ?? '').split(','),
  );
  return [...new Set(found.filter((target) => target !== ''))].sort();
}

function checkScript(): string {
  const manifest: unknown = JSON.parse(readRepoFile('package.json'));
  if (typeof manifest !== 'object' || manifest === null || !('scripts' in manifest)) return '';
  const { scripts } = manifest;
  if (typeof scripts !== 'object' || scripts === null || !('check' in scripts)) return '';
  return typeof scripts.check === 'string' ? scripts.check : '';
}

function checkTargets(): readonly string[] {
  return CHECK_TARGETS.exec(checkScript())?.[1]?.split(',') ?? [];
}

function missingTargets(targets: readonly string[], workflowText: string): readonly string[] {
  const covered = targetsIn(commandsOf(workflowText));
  return targets.filter((target) => !covered.includes(target));
}

function pinOf(text: string): string | undefined {
  return PIN.exec(text)?.[1];
}

function usesOf(text: string): readonly string[] {
  return yamlLines(text).flatMap((line) => {
    const action = USES.exec(line)?.[1];
    return action === undefined ? [] : [action];
  });
}

function unpinnedActions(text: string): readonly string[] {
  return usesOf(text).filter((action) => !PINNED.test(action));
}

describe('[ci-workflow] CI workflow runs the pnpm check gates', () => {
  it('[CI-01] the workflow token can only read', () => {
    const text = workflow();
    expect(text).toMatch(/^\s*permissions:\s*\{?\s*contents:\s*read\b/m);
    expect(yamlLines(text).filter((line) => /:\s*write/.test(line))).toEqual([]);
  });

  it('[CI-02] the workflow runs the same gate targets as pnpm check', () => {
    const text = workflow();
    expect(targetsIn(commandsOf(text))).toEqual([...checkTargets()].sort());
    const steps = stepsOf(text);
    const owners = GATE_COMMANDS.map((command) =>
      steps.findIndex((step) => step.run.includes(command)),
    );
    expect(owners).not.toContain(-1);
    expect(new Set(owners).size).toBe(GATE_COMMANDS.length);
    expect(owners.map((owner) => steps[owner]?.name ?? '')).not.toContain('');
  });

  it('[CI-03] a gate dropped from the workflow is reported', () => {
    const dropped = workflow().replaceAll('banned-words', '');
    expect(missingTargets(checkTargets(), dropped)).toEqual(['banned-words']);
  });

  it('[CI-04] pnpm check runs banned-words and leaves frozen-tests out', () => {
    expect(checkTargets()).toContain('banned-words');
    expect(checkScript()).not.toContain('frozen-tests');
  });

  it('[CI-05] the clean-room reference is fetched at the pinned commit before the gate', () => {
    const text = workflow();
    const pin = pinOf(readRepoFile(PROCESS_FILE)) ?? '';
    expect(pin).toMatch(FULL_SHA);
    expect(pinOf(commandsOf(text))).toBe(pin);

    const steps = stepsOf(text);
    const clone = steps.findIndex((step) => CLONE.test(step.run));
    const checkout = steps.findIndex((step) => PIN.test(step.run));
    const gate = steps.findIndex((step) => targetsIn(step.run).includes('clean-room'));
    expect(clone).toBeGreaterThanOrEqual(0);
    expect(checkout).toBeGreaterThanOrEqual(clone);
    expect(gate).toBeGreaterThan(checkout);

    const drifted = commandsOf(text.replaceAll(pin, OTHER_SHA));
    expect(pinOf(drifted)).toBe(OTHER_SHA);
    expect(pinOf(drifted)).not.toBe(pin);
    expect(pinOf('git clone https://example.invalid/reference.git')).toBeUndefined();
  });

  it('[CI-06] every action is pinned to a commit and names its version', () => {
    const text = workflow();
    expect(usesOf(text).length).toBeGreaterThan(0);
    expect(unpinnedActions(text)).toEqual([]);
    expect(unpinnedActions('      - uses: actions/checkout@v7')).toEqual(['actions/checkout@v7']);
    expect(unpinnedActions(`      - uses: actions/checkout@${OTHER_SHA}`)).toEqual([
      `actions/checkout@${OTHER_SHA}`,
    ]);
  });

  it('[CI-07] every pull request to main is checked with the full history', () => {
    const text = workflow();
    const triggers = under(yamlLines(text), 'on');
    expect(ownKeys(triggers)).toEqual(['pull_request']);
    const filters = under(triggers, 'pull_request');
    expect(ownKeys(filters)).toEqual(['branches']);
    expect(valueOf(filters, 'branches')).toBe('[main]');
    const checkouts = stepsOf(text).filter((step) => step.uses.startsWith('actions/checkout@'));
    expect(checkouts.map((step) => valueOf(under(step.lines, 'with'), 'fetch-depth'))).toEqual([
      '0',
    ]);
  });

  it('[CI-08] the one job has the name of the required check', () => {
    const jobs = jobsOf(workflow());
    const ids = ownKeys(jobs);
    expect(ids).toHaveLength(1);
    expect(ids.map((id) => valueOf(under(jobs, id), 'name'))).toEqual(['CI']);
  });

  it('[CI-09] the name of a failing step says how to reproduce it', () => {
    const running = stepsOf(workflow()).filter((step) => step.run !== '');
    expect(running.length).toBeGreaterThan(0);
    const unnamed = running.filter((step) => !/pnpm|git|npm/.test(step.name));
    expect(unnamed.map((step) => step.run)).toEqual([]);
  });
});
