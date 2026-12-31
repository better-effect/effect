import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ValueOf } from '@better-effect/core';
import { expect } from '@rstest/core';
import { runCheckCommand } from '../../src/check.ts';
import type { CheckAgentHooks } from '../../src/check/fix-agent.ts';
import type { PolishHarness, PolishRequest } from '../../src/polish.ts';
import type { ExecResult, Ports } from '../../src/ports.ts';
import {
  makeProject,
  projectInfo,
  quietTsc,
  readFileText,
  realPorts,
  writeTree,
} from './project.ts';
import { valueOfOp } from './op-value.ts';

const FIXTURE_GIT_CONFIG =
  '[user]\n\tname = Fixture\n\temail = fixture@example.invalid\n[commit]\n\tgpgsign = false\n';

const AGENT_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

export const LATE_SOURCE =
  "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";

export const FIXED_SOURCE = 'export const later = 1;\n';

export const USER_SOURCE = 'export const user = 1;\n';

export const USER_LATE = `${LATE_SOURCE}${USER_SOURCE}`;

const IGNORED_OUTPUT = 'node_modules/\nbe-check.jsonl\n';

export const lateName = (n: number): string => `src/f${String(n).padStart(2, '0')}.ts`;

export const userTextFor = (file: string): string =>
  file === lateName(1) ? USER_LATE : USER_SOURCE;

export function lateFiles(count: number): Record<string, string> {
  const files: Record<string, string> = {};
  for (let n = 1; n <= count; n += 1) files[lateName(n)] = LATE_SOURCE;
  return files;
}

export function git(dir: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
}

function commitAll(dir: string): void {
  git(dir, 'init', '-q', '-b', 'main');
  appendFileSync(join(dir, '.git', 'config'), FIXTURE_GIT_CONFIG);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
}

async function gitProject(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({
    'package.json': AGENT_PACKAGE,
    '.gitignore': IGNORED_OUTPUT,
    ...files,
  });
  commitAll(dir);
  return dir;
}

export const head = (dir: string): string => git(dir, 'rev-parse', 'HEAD').trim();

export const status = (dir: string): string => git(dir, 'status', '--porcelain');

export const staged = (dir: string): string => git(dir, 'diff', '--cached');

export const subjects = (dir: string): readonly string[] =>
  git(dir, 'log', '--reverse', '--format=%s').trim().split('\n');

export const committedFiles = (dir: string, commit = 'HEAD'): readonly string[] =>
  git(dir, 'show', '--name-only', '--format=', commit).trim().split('\n');

const filesOfBatch = (batch: string): readonly string[] =>
  [...batch.matchAll(/^([^:\n]+\.ts):\d+: /gm)].map((match) => String(match[1]));

export async function fixBatch(request: PolishRequest): Promise<void> {
  const files = filesOfBatch(request.batch).map((file) => [file, FIXED_SOURCE] as const);
  return writeTree(request.repo, Object.fromEntries(files));
}

export function expectNoCheckout(dir: string, requests: readonly PolishRequest[] = []): void {
  const listed = git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm);
  expect(listed).toHaveLength(1);
  expect(requests.filter((request) => existsSync(request.repo))).toStrictEqual([]);
}

export async function expectBytes(
  dir: string,
  expected: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [file, text] of Object.entries(expected)) {
    expect(await readFileText(dir, file), join(dir, file)).toBe(text);
  }
}

export const changeDetail = (
  counts: readonly [number, number],
  files: readonly string[] = [],
): string => {
  const [before, after] = counts;
  const change =
    files.length > 0 ? `the agent changed ${files.join(', ')}` : 'the agent changed no files';
  return `${change}; findings ${String(before)} before, ${String(after)} after`;
};

export const noProgressLine = (
  batch: number,
  counts: readonly [number, number],
  files: readonly string[] = [],
): string =>
  `check --fix: batch ${String(batch)} stopped: no progress; rolled back; ${changeDetail(counts, files)}`;

interface ExecCall {
  readonly command: string;
  readonly args: readonly string[];
}

const NO_DUPLICATE_SCAN: ExecResult = { code: 127, stdout: '', stderr: '' };

function interceptingPorts(intercept: (call: ExecCall) => Promise<ExecResult | undefined>): Ports {
  return quietTsc({
    ...realPorts,
    exec: {
      run: async (command, args, cwd) => {
        if (args[0]?.endsWith('run-jscpd.js') === true) return NO_DUPLICATE_SCAN;
        return (await intercept({ command, args })) ?? realPorts.exec.run(command, args, cwd);
      },
    },
  });
}

interface PublicationFixture {
  readonly files?: Readonly<Record<string, string>>;
  readonly act?: (request: PolishRequest) => Promise<void>;
  readonly hooks?: (dir: string) => CheckAgentHooks;
  readonly ports?: (dir: string) => Ports;
  readonly prepare?: (dir: string) => Promise<void>;
}

export interface Driven {
  readonly dir: string;
  readonly base: string;
  readonly requests: readonly PolishRequest[];
  readonly outcome: ValueOf<ReturnType<typeof runCheckCommand>>;
}

export async function drive(fixture: PublicationFixture): Promise<Driven> {
  const dir = await gitProject(fixture.files ?? lateFiles(1));
  await fixture.prepare?.(dir);
  const base = head(dir);
  const requests: PolishRequest[] = [];
  const fix = fixture.act ?? fixBatch;
  const harness: PolishHarness = {
    name: 'claude-code',
    promptFile: 'built-in:publish',
    promptHash: 'publish',
    version: async () => Promise.resolve('1.0.0'),
    fix: async (request) => {
      requests.push(request);
      await fix(request);
    },
  };
  const env = { PATH: await makeProject({ claude: '' }) };
  const ports = fixture.ports?.(dir) ?? interceptingPorts(async () => Promise.resolve(undefined));
  const outcome = await valueOfOp(
    runCheckCommand(['--fix', '--yes', '--agent=claude'], await projectInfo(dir), ports, {
      harness,
      env,
      ...fixture.hooks?.(dir),
    }),
  );
  return { dir, base, requests, outcome };
}

export const idle = async (): Promise<void> => Promise.resolve();

export const FILES = { ...lateFiles(1), 'src/other.ts': 'export const other = 1;\n' };
export const SUBJECT = 'check --fix agent batch 1: 1 to 0 findings';
const REFUSED: ExecResult = { code: 128, stdout: '', stderr: 'fatal: boom\nhint: more\n' };

export const failureLine = (start: string, end: string): string =>
  `check --fix: ${start}: fatal: boom; ${end}`;

export type Step = (dir: string) => Promise<ExecResult | undefined>;

export const atGit =
  (command: string, ...steps: readonly Step[]): ((dir: string) => Ports) =>
  (dir: string): Ports => {
    let seen = 0;
    return interceptingPorts(async (call) => {
      if (call.command !== 'git' || call.args[0] !== command) return undefined;
      const step = steps[seen];
      seen += 1;
      return step?.(dir);
    });
  };

export const passing: Step = async () => Promise.resolve(undefined);

export const failing: Step = async () => Promise.resolve(REFUSED);

export const editing =
  (file: string, stage: boolean, then: Step = passing): Step =>
  async (dir) => {
    await writeTree(dir, { [file]: userTextFor(file) });
    if (stage) git(dir, 'add', file);
    return then(dir);
  };
