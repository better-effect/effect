import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const WORKFLOW_FILE = '.github/workflows/ci.yml';
const PROJECT_FILE = 'tools/project.json';
const VERSIONS_FILE = '.tool-versions';
const SMOKE_JOB = 'runtime-smoke';
const SMOKE_COMMAND = 'pnpm nx run tools:runtime-smoke';
const PINNED_ACTION = /^[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/;
const SMOKE_RUN = new RegExp(`^${SMOKE_COMMAND}( --output-style=static)?$`);
const BUILD_COMMAND = 'nx run-many -t build';
const EXACT_VERSION = /^\d+\.\d+\.\d+$/;
const STEP_INDENT = '      - ';

interface Step {
  readonly lines: readonly string[];
  readonly name: string;
  readonly uses: string;
  readonly run: string;
}

const readRepoFile = (relative: string): string => {
  const file = path.join(REPO_ROOT, relative);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
};

const columnOf = (line: string): number => line.search(/[^\s-]/);

const keyOf = (lines: readonly string[], key: string): string => {
  const prefix = new RegExp(`^\\s*(?:- )?${key}:\\s*`);
  const at = lines.findIndex((line) => prefix.test(line));
  const first = lines[at];
  if (first === undefined) return '';
  const rest = lines.slice(at + 1).filter((line) => line.trim() !== '');
  const end = rest.findIndex((line) => columnOf(line) <= columnOf(first));
  const continued = rest.slice(0, end === -1 ? rest.length : end);
  return [first.replace(prefix, ''), ...continued]
    .map((line) => line.trim())
    .join(' ')
    .trim();
};

const jobOf = (text: string, job: string): string => {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line === `  ${job}:`);
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {0,2}\S/.test(line));
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
};

const stepsOf = (text: string): readonly Step[] => {
  const lines = text.split('\n').filter((line) => !line.trim().startsWith('#'));
  const start = lines.findIndex((line) => line.trim() === 'steps:');
  const chunks: string[][] = [];
  for (const line of start === -1 ? [] : lines.slice(start + 1)) {
    if (line.startsWith(STEP_INDENT)) {
      chunks.push([line]);
    } else {
      chunks.at(-1)?.push(line);
    }
  }
  return chunks.map((chunk) => ({
    lines: chunk,
    name: keyOf(chunk, 'name'),
    uses: keyOf(chunk, 'uses'),
    run: keyOf(chunk, 'run'),
  }));
};

const hasKey = (step: Step, key: string): boolean =>
  step.lines.some((line) => new RegExp(`^\\s*(?:- )?${key}:`).test(line));

const isPinned = (step: Step | undefined): boolean =>
  step !== undefined && PINNED_ACTION.test(step.uses);

const readsVersions = (step: Step | undefined, key: string): boolean =>
  step === undefined || keyOf(step.lines, key) === VERSIONS_FILE;

const isEnforced = (step: Step | undefined): boolean =>
  step === undefined || !(hasKey(step, 'if') || hasKey(step, 'continue-on-error'));

const jobIsEnforced = (text: string): boolean =>
  !text.split('\n').some((line) => /^ {4}(if|continue-on-error):/.test(line));

const smokeProblems = (text: string): readonly string[] => {
  const steps = stepsOf(text);
  const bun = steps.find((step) => step.uses.startsWith('oven-sh/setup-bun@'));
  const deno = steps.find((step) => step.uses.startsWith('denoland/setup-deno@'));
  const smoke = steps.find((step) => step.run.includes(SMOKE_COMMAND));
  const checks: readonly (readonly [string, boolean])[] = [
    ['bun setup is not pinned', isPinned(bun)],
    ['deno setup is not pinned', isPinned(deno)],
    ['bun version is not read from .tool-versions', readsVersions(bun, 'bun-version-file')],
    ['deno version is not read from .tool-versions', readsVersions(deno, 'deno-version-file')],
    ['no smoke step named with the command', smoke?.name.includes(SMOKE_COMMAND) ?? false],
    [
      'deno setup is not tolerated',
      deno !== undefined && keyOf(deno.lines, 'continue-on-error') === 'true',
    ],
    ['the smoke step runs more than the approved command', SMOKE_RUN.test(smoke?.run ?? '')],
    ['bun setup can be skipped or tolerated', isEnforced(bun)],
    ['the smoke step can be skipped or tolerated', isEnforced(smoke)],
    ['the job can be skipped or tolerated', jobIsEnforced(text)],
  ];
  return checks.filter(([, holds]) => !holds).map(([problem]) => problem);
};

const SAMPLE_STEPS: readonly string[] = [
  '      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0',
  '        with:',
  '          bun-version-file: .tool-versions',
  '      - uses: denoland/setup-deno@22d081ff2d3a40755e97629de92e3bcbfa7cf2ed # v2.0.5',
  '        continue-on-error: true',
  '        with:',
  '          deno-version-file: .tool-versions',
  `      - name: Runtime smoke (${SMOKE_COMMAND})`,
  `        run: ${SMOKE_COMMAND} --output-style=static`,
];

const sampleWorkflow = (steps: readonly string[] = SAMPLE_STEPS, job: readonly string[] = []) =>
  ['jobs:', '  ci:', '    name: CI', ...job, '    steps:', ...steps].join('\n');

const fieldOf = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;

describe('tools/runtime-smoke-workflow', () => {
  it('[RW-01] the CI job sets up pinned Bun and Deno and runs the smoke in a named step', () => {
    expect(smokeProblems(jobOf(readRepoFile(WORKFLOW_FILE), SMOKE_JOB))).toStrictEqual([]);
  });

  it('[RW-01] only the Deno setup step is tolerated and the smoke step runs after both setups', () => {
    const steps = stepsOf(jobOf(readRepoFile(WORKFLOW_FILE), SMOKE_JOB));
    const index = (prefix: string): number =>
      steps.findIndex((step) => step.uses.startsWith(prefix) || step.run.startsWith(prefix));
    expect(index('oven-sh/setup-bun@')).toBeGreaterThan(-1);
    expect(index('denoland/setup-deno@')).toBeGreaterThan(index('oven-sh/setup-bun@'));
    expect(index(SMOKE_COMMAND)).toBeGreaterThan(index('denoland/setup-deno@'));
    const tolerated = steps.filter((step) => hasKey(step, 'continue-on-error'));
    expect(tolerated.map((step) => step.uses.split('@')[0])).toStrictEqual(['denoland/setup-deno']);
  });

  it('[regression] [RW-01] a sample workflow is accepted and each way of weakening it is reported', () => {
    expect(smokeProblems(sampleWorkflow())).toStrictEqual([]);
    const weakened: readonly (readonly string[])[] = [
      SAMPLE_STEPS.filter((line) => !line.includes('continue-on-error')),
      SAMPLE_STEPS.map((line) => line.replace(/@[0-9a-f]{40} # v[\d.]+/, '@v2')),
      SAMPLE_STEPS.flatMap((line) =>
        line.includes('name: Runtime smoke') ? [line, '        if: false'] : [line],
      ),
      SAMPLE_STEPS.filter((line) => !line.includes('setup-bun') && !line.includes('bun-version')),
      SAMPLE_STEPS.map((line) =>
        line.replace('continue-on-error: true', 'continue-on-error: false'),
      ),
      SAMPLE_STEPS.map((line) => (line.includes('run:') ? `${line} || true` : line)),
      SAMPLE_STEPS.flatMap((line) =>
        line.includes('run:') ? [line, '          || true'] : [line],
      ),
      SAMPLE_STEPS.flatMap((line) =>
        line.includes('run:') ? [line, '', '          || true'] : [line],
      ),
    ];
    for (const steps of weakened) {
      expect(smokeProblems(sampleWorkflow(steps)).length).toBeGreaterThan(0);
    }
    expect(smokeProblems(sampleWorkflow(SAMPLE_STEPS, ['    if: false'])).length).toBeGreaterThan(
      0,
    );
  });

  it('[RW-02] the runtime-smoke target is never cached and builds all packages before the smoke', () => {
    const project: unknown = JSON.parse(readRepoFile(PROJECT_FILE));
    const target = fieldOf(fieldOf(project, 'targets'), 'runtime-smoke');
    const options = fieldOf(target, 'options');
    expect(fieldOf(target, 'cache')).toBe(false);
    expect(fieldOf(options, 'parallel')).toBe(false);
    const commands = fieldOf(options, 'commands');
    expect(commands).toHaveLength(2);
    const listed: readonly unknown[] = Array.isArray(commands) ? commands : [];
    const [build, smoke] = listed;
    expect(build).toBe(BUILD_COMMAND);
    expect(smoke).toBe(
      'node --conditions=@better-effect/source tools/scripts/runtime-smoke.ts bun deno',
    );
  });

  it('[RW-03] .tool-versions pins one exact version of bun and one of deno', () => {
    const lines = readRepoFile(VERSIONS_FILE)
      .split('\n')
      .filter((line) => line.trim() !== '');
    for (const runtime of ['bun', 'deno']) {
      const pins = lines.filter((line) => line.split(/\s+/)[0] === runtime);
      expect(pins).toHaveLength(1);
      expect(pins[0]?.split(/\s+/)[1] ?? '').toMatch(EXACT_VERSION);
    }
  });
});
