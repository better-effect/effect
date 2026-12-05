import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const WORKFLOW_FILE = '.github/workflows/ci.yml';
const PROCESS_FILE = 'docs/process.md';
const PROJECT_FILE = 'tools/project.json';
const CHANGED_LINT = 'changed-lint';
const CHANGED_LINT_COMMAND = 'node tools/scripts/changed-lint.ts --base origin/main';
const SYNC_COMMAND = 'pnpm nx sync:check';
const TOOLS_COMMAND =
  'pnpm nx run-many -t format-check,boundaries,clean-room,jscpd,behaviour-coverage,banned-words,changed-lint,api-changeset,pr-size,built-globals -p tools';
const GATE_COMMANDS: readonly string[] = [
  SYNC_COMMAND,
  'pnpm nx run-many -t build -p lint',
  'pnpm nx affected -t lint,typecheck,test,build,size,dist-scan,api-report --base=origin/main',
  TOOLS_COMMAND,
];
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
  readonly enforced: boolean;
}

function readRepoFile(relative: string): string {
  return readFileSync(path.join(REPO_ROOT, relative), 'utf8');
}

const workflow = (): string => readRepoFile(WORKFLOW_FILE);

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

function toolTarget(name: string): unknown {
  const project: unknown = JSON.parse(readRepoFile(PROJECT_FILE));
  return Reflect.get(Object(Reflect.get(Object(project), 'targets')), name);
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

function fetchEvents(step: Step): readonly string[] {
  if (targetsOfStep(step).includes('clean-room')) return ['clean-room'];
  const kinds = step.enforced ? commandList(step.run).map(fetchKind) : [];
  return kinds.includes('') ? [] : kinds;
}

function fetchTimeline(text: string): readonly string[] {
  return stepsOf(text).flatMap(fetchEvents);
}

function fetchedPins(text: string): readonly string[] {
  return stepsOf(text)
    .filter((step) => fetchEvents(step).includes('checkout'))
    .flatMap((step) => commandList(step.run))
    .flatMap((command) => CHECKOUT.exec(command)?.[1] ?? []);
}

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
    expect(yamlLines(text).filter((line) => /:\s*write/.test(line))).toStrictEqual([]);
  });

  it('[CI-02] the workflow runs the same gate targets as pnpm check', () => {
    const text = workflow();
    expect(targetsIn(text)).toStrictEqual([...checkTargets()].sort());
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
    expect(missingTargets(checkTargets(), dropped)).toStrictEqual(['banned-words']);

    const toolsTargets = ['banned-words', 'clean-room'];
    const real = sampleJob([sampleStep('tools', [`${TOOLS_COMMAND} --output-style=static`])]);
    expect(missingTargets(toolsTargets, real)).toStrictEqual([]);
    const idle = [
      sampleJob([sampleStep('quoted', [`echo "${TOOLS_COMMAND}"`])]),
      sampleJob([sampleStep('here-document', ['cat <<TEXT', TOOLS_COMMAND, 'TEXT'])]),
      sampleJob([sampleStep('ignored', [`${TOOLS_COMMAND} || true`])]),
      sampleJob([sampleStep('skipped', [TOOLS_COMMAND], ['if: false'])]),
      sampleJob([sampleStep('tolerated', [TOOLS_COMMAND], ['continue-on-error: true'])]),
      sampleJob([sampleStep('skipped job', [TOOLS_COMMAND])], ['if: false']),
    ];
    expect(idle.map(targetsIn)).toStrictEqual(idle.map(() => []));
  });

  it('[CI-04] pnpm check runs banned-words and leaves frozen-tests out', () => {
    expect(checkTargets()).toContain('banned-words');
    expect(checkScript()).not.toContain('frozen-tests');
  });

  it('[CI-05] the clean-room reference is fetched at the pinned commit before the gate', () => {
    const text = workflow();
    const pin = pinOf(readRepoFile(PROCESS_FILE)) ?? '';
    expect(pin).toMatch(FULL_SHA);
    expect(fetchedPins(text)).toStrictEqual([pin]);

    expect(fetchTimeline(text)).toStrictEqual(FETCH_ORDER);

    const clone = 'git clone https://example.invalid/reference.git ai-plans/upstream/effect-src';
    const checkout = `git -C ai-plans/upstream/effect-src checkout ${OTHER_SHA}`;
    const gate = sampleStep('gate', [TOOLS_COMMAND]);
    const timelineOf = (...steps: readonly (readonly string[])[]): readonly string[] =>
      fetchTimeline(sampleJob(steps));
    expect(timelineOf(sampleStep('fetch', [`${clone} && ${checkout}`]), gate)).toStrictEqual(
      FETCH_ORDER,
    );
    expect(timelineOf(sampleStep('fetch', [`${checkout} && ${clone}`]), gate)).toStrictEqual([
      'checkout',
      'clone',
      'clean-room',
    ]);
    expect(timelineOf(gate, sampleStep('fetch', [clone, checkout]))).toStrictEqual([
      'clean-room',
      'clone',
      'checkout',
    ]);
    expect(timelineOf(sampleStep('print', [`echo "${clone} && ${checkout}"`]), gate)).toStrictEqual(
      ['clean-room'],
    );

    const drifted = fetchedPins(text.replaceAll(pin, OTHER_SHA));
    expect(drifted).toStrictEqual([OTHER_SHA]);
    expect(drifted).not.toContain(pin);
    expect(pinOf('git clone https://example.invalid/reference.git')).toBeUndefined();
  });

  it('[CI-06] every action is pinned to a commit and names its version', () => {
    const text = workflow();
    expect(usesOf(text).length).toBeGreaterThan(0);
    expect(unpinnedActions(text)).toStrictEqual([]);
    expect(unpinnedActions('      - uses: actions/checkout@v7')).toStrictEqual([
      'actions/checkout@v7',
    ]);
    expect(unpinnedActions(`      - uses: actions/checkout@${OTHER_SHA}`)).toStrictEqual([
      `actions/checkout@${OTHER_SHA}`,
    ]);
  });

  it('[CI-07] every pull request to main is checked with the full history', () => {
    const text = workflow();
    const triggers = under(yamlLines(text), 'on');
    expect(ownKeys(triggers)).toStrictEqual(['pull_request']);
    const filters = under(triggers, 'pull_request');
    expect(ownKeys(filters)).toStrictEqual(['branches']);
    expect(valueOf(filters, 'branches')).toBe('[main]');
    const checkouts = stepsOf(text).filter((step) => step.uses.startsWith('actions/checkout@'));
    expect(
      checkouts.map((step) => valueOf(under(step.lines, 'with'), 'fetch-depth')),
    ).toStrictEqual(['0']);
  });

  it('[CI-08] the one job has the name of the required check', () => {
    const jobs = jobsOf(workflow());
    const ids = ownKeys(jobs);
    expect(ids).toHaveLength(1);
    expect(ids.map((id) => valueOf(under(jobs, id), 'name'))).toStrictEqual(['CI']);
  });

  it('[CI-09] the name of a failing step says how to reproduce it', () => {
    const text = workflow();
    expect(stepsOf(text).filter((step) => step.run !== '').length).toBeGreaterThan(0);
    expect(unreproducible(text)).toStrictEqual([]);

    const install = 'pnpm install --frozen-lockfile';
    const named = sampleJob([
      sampleStep(`Sync (${SYNC_COMMAND})`, [`${SYNC_COMMAND} --output-style=static`]),
      sampleStep(`Install (${install})`, [install]),
    ]);
    expect(unreproducible(named)).toStrictEqual([]);
    const vague = sampleJob([
      sampleStep('pnpm checks', [SYNC_COMMAND]),
      sampleStep('pnpm', [install]),
    ]);
    expect(unreproducible(vague)).toStrictEqual(['pnpm checks', 'pnpm']);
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

  it('[CI-10] pnpm check runs changed-lint and the tools target compares with origin/main', () => {
    expect(checkTargets()).toContain(CHANGED_LINT);
    expect(toolTarget(CHANGED_LINT)).toMatchObject({
      cache: false,
      options: { command: CHANGED_LINT_COMMAND },
    });
  });
});
