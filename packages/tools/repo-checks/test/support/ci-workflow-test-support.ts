import { readFileSync } from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');

const WORKFLOW_FILE = '.github/workflows/ci.yml';

const SETUP_ACTION_FILE = '.github/actions/setup/action.yml';

export const AGGREGATOR_JOB = 'ci';

export const SYNC_COMMAND = 'pnpm nx sync:check';

export const TOOLS_COMMAND =
  'pnpm nx run-many -t format-check,boundaries,clean-room,jscpd,behaviour-coverage,banned-words,changed-lint,api-changeset,pr-size,built-globals,generated-paths,repeated-airlock,lint-rule-rows -p tools';

export const GATE_COMMANDS: readonly string[] = [
  SYNC_COMMAND,
  'pnpm nx run-many -t build -p lint',
  'pnpm nx affected -t lint,typecheck,build,size,dist-scan,api-report --base=origin/main',
  'pnpm nx affected -t test --exclude=cli,tools,tools-repo-checks --base=origin/main',
  'pnpm nx run cli:test',
  'pnpm nx run cli:e2e',
  'pnpm nx run tools:test',
  'pnpm nx run tools-repo-checks:test',
  TOOLS_COMMAND,
];

const GATE_TARGETS =
  /^pnpm nx (?:affected -t ([\w,:-]+)(?: --exclude=[\w,-]+)? --base=origin\/main|run-many -t ([\w,:-]+) -p tools)$/;

const GUARDED_RUN =
  /^affected="\$\(pnpm nx show projects --affected --base=origin\/main --json\)"\nif grep -q '"([\w-]+)"' <<< "\$affected"; then\npnpm nx run \1:([\w-]+) --output-style=static\nfi$/;

const SHARDED_RUN =
  /^affected="\$\(pnpm nx show projects --affected --base=origin\/main --json\)"\nif grep -q '"(tools)"' <<< "\$affected"; then\npnpm nx run-many -t "\$TARGETS" -p \1 --output-style=static\nfi$/;

const CI_ONLY_FLAGS = /(?: --output-style=[\w-]+)+$/;

const CONDITIONS: readonly string[] = ['if', 'continue-on-error'];

interface Entry {
  readonly value: string;
  readonly nested: readonly string[];
}

export interface Step {
  readonly lines: readonly string[];
  readonly name: string;
  readonly uses: string;
  readonly run: string;
  readonly enforced: boolean;
}

export function readRepoFile(relative: string): string {
  return readFileSync(path.join(REPO_ROOT, relative), 'utf8');
}

export const workflow = (): string => readRepoFile(WORKFLOW_FILE);

export function yamlLines(text: string): readonly string[] {
  return text.split('\n').filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function shallowest(lines: readonly string[]): number {
  return Math.min(...lines.map(indentOf));
}

export function ownKeys(lines: readonly string[]): readonly string[] {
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

export function under(lines: readonly string[], key: string): readonly string[] {
  return entry(lines, key)?.nested ?? [];
}

export function valueOf(lines: readonly string[], key: string): string {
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
    .replaceAll(/\s*\\\n/g, ' ');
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

export function jobsOf(text: string): readonly string[] {
  return under(yamlLines(text), 'jobs');
}

export function stepsOf(text: string, skipJobs: readonly string[] = []): readonly Step[] {
  const jobs = jobsOf(text);
  return ownKeys(jobs)
    .filter((job) => !skipJobs.includes(job))
    .flatMap((job) => {
      const body = under(jobs, job);
      const enforced = isUnconditional(body);
      return stepChunks(under(body, 'steps')).map((lines) => toStep(lines, enforced));
    });
}

export const setupAction = (): string => readRepoFile(SETUP_ACTION_FILE);

export function setupStepsOf(text: string): readonly Step[] {
  const lines = yamlLines(text);
  return stepChunks(under(under(lines, 'runs'), 'steps')).map((chunk) => toStep(chunk, true));
}

export const setupSteps = (): readonly Step[] => setupStepsOf(setupAction());

function guardedOf(step: Step): readonly [string, string] | null {
  const script = step.run
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
  const single = GUARDED_RUN.exec(script);
  if (single !== null) return [single[1] ?? '', single[2] ?? ''];
  const sharded = SHARDED_RUN.exec(script);
  return sharded === null ? null : [sharded[1] ?? '', 'test'];
}

export function gateScript(step: Step): string {
  if (!step.enforced) return '';
  const guarded = guardedOf(step);
  if (guarded !== null) return `pnpm nx run ${guarded[0]}:${guarded[1]}`;
  return step.run.trim().replace(CI_ONLY_FLAGS, '');
}

export function targetsOfStep(step: Step): readonly string[] {
  const guarded = step.enforced ? guardedOf(step) : null;
  if (guarded !== null) return [guarded[1]];
  const match = GATE_TARGETS.exec(gateScript(step));
  return (match?.[1] ?? match?.[2] ?? '').split(',').filter((target) => target !== '');
}

export function checkScript(): string {
  const manifest: unknown = JSON.parse(readRepoFile('package.json'));
  if (typeof manifest !== 'object' || manifest === null || !('scripts' in manifest)) return '';
  const { scripts } = manifest;
  if (typeof scripts !== 'object' || scripts === null || !('check' in scripts)) return '';
  return typeof scripts.check === 'string' ? scripts.check : '';
}

export function commandList(script: string): readonly string[] {
  return script
    .split(/\n|&&/)
    .map((command) => command.trim())
    .filter((command) => command !== '');
}

export function sampleStep(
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

export function sampleJob(
  steps: readonly (readonly string[])[],
  keys: readonly string[] = [],
): string {
  return ['jobs:', '  ci:', ...keys.map((key) => `    ${key}`), '    steps:', ...steps.flat()].join(
    '\n',
  );
}
