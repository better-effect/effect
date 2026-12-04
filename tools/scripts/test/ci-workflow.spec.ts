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
    And each of these commands is the whole script of a separate named step, followed by at most an
      "--output-style" flag, in a step and a job without "if:" or "continue-on-error:":
      "pnpm nx sync:check"
      "pnpm nx run-many -t build -p lint"
      "pnpm nx affected -t lint,typecheck,test,build,size,dist-scan --base=origin/main"
      "pnpm nx run-many -t format-check,test,boundaries,clean-room,jscpd,behaviour-coverage,banned-words -p tools"

  Scenario: [CI-03] a gate dropped from the workflow is reported (invalid)
    Given a copy of .github/workflows/ci.yml without the "banned-words" target
    When the copy is compared with the targets of scripts.check
    Then exactly "banned-words" is reported missing
    But a step that only prints the tools command, in quotes or in a here-document, runs none of its targets
    And neither does a step that ignores the command's failure with "|| true"
    And neither does a step or a job with "if:" or "continue-on-error:"

  Scenario: [CI-04] pnpm check runs banned-words and leaves frozen-tests out (valid)
    Given scripts.check in package.json
    When its targets are read
    Then they include "banned-words"
    And the script does not name "frozen-tests", which cannot run without a RED sha

  Scenario: [CI-05] the clean-room reference is fetched at the pinned commit before the gate (valid and invalid)
    Given the workflow .github/workflows/ci.yml and docs/process.md
    When the commit after "git -C ai-plans/upstream/effect-src checkout" is read from each
    Then both name the same commit of 40 hex characters
    And the commands run in this order: clone into ai-plans/upstream/effect-src, checkout of that
      commit, then the step that runs the clean-room target
    And clone and checkout may share one step, joined by "&&", when that step runs nothing else
    But a step that checks out before it clones is out of order
    And a fetch that comes after the clean-room step is out of order
    And a clone and checkout that are only printed do not count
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
    Then the name of a step that runs a gate command of CI-02 contains that whole command, where the
      CI-only "--output-style" flag may be left out
    And the name of every other such step contains the first two words of its script, such as "pnpm install"
    But a name that holds only a tool name, such as "pnpm checks" or "pnpm", is reported

Unit tests are generated from this BDD description.
*/

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const WORKFLOW_FILE = '.github/workflows/ci.yml';
const PROCESS_FILE = 'docs/process.md';
const SYNC_COMMAND = 'pnpm nx sync:check';
const TOOLS_COMMAND =
  'pnpm nx run-many -t format-check,test,boundaries,clean-room,jscpd,behaviour-coverage,banned-words -p tools';
const GATE_COMMANDS: readonly string[] = [
  SYNC_COMMAND,
  'pnpm nx run-many -t build -p lint',
  'pnpm nx affected -t lint,typecheck,test,build,size,dist-scan --base=origin/main',
  TOOLS_COMMAND,
];
/** The `-t` list of a whole affected command, or of a whole run-many command on the tools project. */
const GATE_TARGETS =
  /^pnpm nx (?:affected -t ([\w,:-]+) --base=origin\/main|run-many -t ([\w,:-]+) -p tools)$/;
const CI_ONLY_FLAGS = /(?: --output-style=[\w-]+)+$/;
const CONDITIONS: readonly string[] = ['if', 'continue-on-error'];
const CHECK_TARGETS = /\bnx run-many -t ([\w,:-]+)/;
const CLONE = /^git clone [^;|]* ai-plans\/upstream\/effect-src$/;
const CHECKOUT = /^git -C ai-plans\/upstream\/effect-src checkout ([0-9a-f]{40})$/;
const FETCH_ORDER: readonly string[] = ['clone', 'checkout', 'clean-room'];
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
  /** Neither the step nor its job can be skipped or have its failure ignored. */
  readonly enforced: boolean;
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

function isUnconditional(lines: readonly string[]): boolean {
  return ownKeys(lines).every((key) => !CONDITIONS.includes(key));
}

function toStep(lines: readonly string[], jobEnforced: boolean): Step {
  return {
    lines,
    name: valueOf(lines, 'name'),
    uses: valueOf(lines, 'uses'),
    run: runOf(lines),
    enforced: jobEnforced && isUnconditional(lines),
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
  return ownKeys(jobs).flatMap((job) => {
    const body = under(jobs, job);
    const enforced = isUnconditional(body);
    return stepChunks(under(body, 'steps')).map((lines) => toStep(lines, enforced));
  });
}

/** The one command a step is sure to run as a gate: its whole script, without CI-only flags. */
function gateScript(step: Step): string {
  return step.enforced ? step.run.trim().replace(CI_ONLY_FLAGS, '') : '';
}

function targetsOfStep(step: Step): readonly string[] {
  const match = GATE_TARGETS.exec(gateScript(step));
  return (match?.[1] ?? match?.[2] ?? '').split(',').filter((target) => target !== '');
}

function targetsIn(text: string): readonly string[] {
  return [...new Set(stepsOf(text).flatMap(targetsOfStep))].sort();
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
  const covered = targetsIn(workflowText);
  return targets.filter((target) => !covered.includes(target));
}

function pinOf(text: string): string | undefined {
  return PIN.exec(text)?.[1];
}

function commandList(script: string): readonly string[] {
  return script
    .split(/\n|&&/)
    .map((command) => command.trim())
    .filter((command) => command !== '');
}

function fetchKind(command: string): string {
  if (CLONE.test(command)) return 'clone';
  return CHECKOUT.test(command) ? 'checkout' : '';
}

/** A fetch step counts only when every command in it is the clone or the checkout. */
function fetchEvents(step: Step): readonly string[] {
  if (targetsOfStep(step).includes('clean-room')) return ['clean-room'];
  const kinds = step.enforced ? commandList(step.run).map(fetchKind) : [];
  return kinds.includes('') ? [] : kinds;
}

/** The fetch commands and the clean-room gate, in the order the job runs them. */
function fetchTimeline(text: string): readonly string[] {
  return stepsOf(text).flatMap(fetchEvents);
}

/** The commits that the counted fetch steps check out. */
function fetchedPins(text: string): readonly string[] {
  return stepsOf(text)
    .filter((step) => fetchEvents(step).includes('checkout'))
    .flatMap((step) => commandList(step.run))
    .flatMap((command) => CHECKOUT.exec(command)?.[1] ?? []);
}

/** The text a step name must hold so that a developer can repeat the step locally. */
function reproductionOf(step: Step): string {
  const gate = gateScript(step);
  if (GATE_COMMANDS.includes(gate)) return gate;
  return (commandList(step.run)[0] ?? '').split(/\s+/).slice(0, 2).join(' ');
}

function unreproducible(text: string): readonly string[] {
  return stepsOf(text)
    .filter((step) => step.run !== '')
    .filter((step) => !/pnpm|git|npm/.test(step.name) || !step.name.includes(reproductionOf(step)))
    .map((step) => step.name);
}

/** A step of a sample workflow, with its script as a literal block. */
function sampleStep(
  name: string,
  script: readonly string[],
  keys: readonly string[] = [],
): readonly string[] {
  return [
    `      - name: ${name}`,
    ...keys.map((key) => `        ${key}`),
    '        run: |',
    ...script.map((line) => `          ${line}`),
  ];
}

function sampleJob(steps: readonly (readonly string[])[], keys: readonly string[] = []): string {
  return ['jobs:', '  ci:', ...keys.map((key) => `    ${key}`), '    steps:', ...steps.flat()].join(
    '\n',
  );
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
    expect(targetsIn(text)).toEqual([...checkTargets()].sort());
    const steps = stepsOf(text);
    const owners = GATE_COMMANDS.map((command) =>
      steps.findIndex((step) => gateScript(step) === command),
    );
    expect(owners).not.toContain(-1);
    expect(new Set(owners).size).toBe(GATE_COMMANDS.length);
    expect(owners.map((owner) => steps[owner]?.name ?? '')).not.toContain('');
  });

  it('[CI-03] a gate dropped from the workflow is reported', () => {
    const dropped = workflow().replaceAll('banned-words', '');
    expect(missingTargets(checkTargets(), dropped)).toEqual(['banned-words']);

    const toolsTargets = ['banned-words', 'clean-room'];
    const real = sampleJob([sampleStep('tools', [`${TOOLS_COMMAND} --output-style=static`])]);
    expect(missingTargets(toolsTargets, real)).toEqual([]);
    const idle = [
      sampleJob([sampleStep('quoted', [`echo "${TOOLS_COMMAND}"`])]),
      sampleJob([sampleStep('here-document', ['cat <<TEXT', TOOLS_COMMAND, 'TEXT'])]),
      sampleJob([sampleStep('ignored', [`${TOOLS_COMMAND} || true`])]),
      sampleJob([sampleStep('skipped', [TOOLS_COMMAND], ['if: false'])]),
      sampleJob([sampleStep('tolerated', [TOOLS_COMMAND], ['continue-on-error: true'])]),
      sampleJob([sampleStep('skipped job', [TOOLS_COMMAND])], ['if: false']),
    ];
    expect(idle.map(targetsIn)).toEqual(idle.map(() => []));
  });

  it('[CI-04] pnpm check runs banned-words and leaves frozen-tests out', () => {
    expect(checkTargets()).toContain('banned-words');
    expect(checkScript()).not.toContain('frozen-tests');
  });

  it('[CI-05] the clean-room reference is fetched at the pinned commit before the gate', () => {
    const text = workflow();
    const pin = pinOf(readRepoFile(PROCESS_FILE)) ?? '';
    expect(pin).toMatch(FULL_SHA);
    expect(fetchedPins(text)).toEqual([pin]);

    expect(fetchTimeline(text)).toEqual(FETCH_ORDER);

    const clone = 'git clone https://example.invalid/reference.git ai-plans/upstream/effect-src';
    const checkout = `git -C ai-plans/upstream/effect-src checkout ${OTHER_SHA}`;
    const gate = sampleStep('gate', [TOOLS_COMMAND]);
    const timelineOf = (...steps: readonly (readonly string[])[]): readonly string[] =>
      fetchTimeline(sampleJob(steps));
    expect(timelineOf(sampleStep('fetch', [`${clone} && ${checkout}`]), gate)).toEqual(FETCH_ORDER);
    expect(timelineOf(sampleStep('fetch', [`${checkout} && ${clone}`]), gate)).toEqual([
      'checkout',
      'clone',
      'clean-room',
    ]);
    expect(timelineOf(gate, sampleStep('fetch', [clone, checkout]))).toEqual([
      'clean-room',
      'clone',
      'checkout',
    ]);
    expect(timelineOf(sampleStep('print', [`echo "${clone} && ${checkout}"`]), gate)).toEqual([
      'clean-room',
    ]);

    const drifted = fetchedPins(text.replaceAll(pin, OTHER_SHA));
    expect(drifted).toEqual([OTHER_SHA]);
    expect(drifted).not.toContain(pin);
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
    const text = workflow();
    expect(stepsOf(text).filter((step) => step.run !== '').length).toBeGreaterThan(0);
    expect(unreproducible(text)).toEqual([]);

    const install = 'pnpm install --frozen-lockfile';
    const named = sampleJob([
      sampleStep(`Sync (${SYNC_COMMAND})`, [`${SYNC_COMMAND} --output-style=static`]),
      sampleStep(`Install (${install})`, [install]),
    ]);
    expect(unreproducible(named)).toEqual([]);
    const vague = sampleJob([
      sampleStep('pnpm checks', [SYNC_COMMAND]),
      sampleStep('pnpm', [install]),
    ]);
    expect(unreproducible(vague)).toEqual(['pnpm checks', 'pnpm']);
  });

  it('[CI-11] the release check is a root script outside pnpm check', () => {
    const manifest: unknown = JSON.parse(readRepoFile('package.json'));
    expect(manifest).toHaveProperty(['scripts', 'release:check'], 'nx run tools:tested-reuse');
    const project: unknown = JSON.parse(readRepoFile('tools/project.json'));
    expect(project).toHaveProperty(['targets', 'tested-reuse', 'cache'], false);
    expect(project).toHaveProperty(
      ['targets', 'tested-reuse', 'options', 'command'],
      'node tools/scripts/tested-reuse.ts',
    );
    expect(checkScript()).not.toContain('tested-reuse');
  });
});
