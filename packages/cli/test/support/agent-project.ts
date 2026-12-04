import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect } from '@rstest/core';
import { check, runCheckCommand } from '../../src/check.ts';
import type { CheckAgentHooks } from '../../src/check/fix-agent.ts';
import { nodeExec } from '../../src/node-ports.ts';
import type { HarnessName, PolishHarness, PolishRequest } from '../../src/polish.ts';
import type { ExecResult, Fs, Ports } from '../../src/ports.ts';
import { makeProject, projectInfo, readFileText, realPorts, writeTree } from './project.ts';

export const AGENT_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

export const LATE_SOURCE =
  "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";

export const FIXED_SOURCE = 'export const later = 1;\n';

export const DURATION_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');

export const NAPPED_SOURCE = DURATION_SOURCE.replace("'5 seconds'", '5_000');

export const TEST_SOURCE = [
  "import { expect, it } from '@rstest/core';",
  "it('adds', () => {",
  '  expect(1 + 1).toEqual(2);',
  '});',
  '',
].join('\n');

export const IGNORED_OUTPUT = 'node_modules/\nbe-check.jsonl\n';

export const lateName = (n: number): string => `src/f${String(n).padStart(2, '0')}.ts`;

export function lateFiles(count: number): Record<string, string> {
  const files: Record<string, string> = {};
  for (let n = 1; n <= count; n += 1) files[lateName(n)] = LATE_SOURCE;
  return files;
}

export function git(dir: string, ...args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
}

export function commitAll(dir: string): void {
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Fixture');
  git(dir, 'config', 'user.email', 'fixture@example.invalid');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
}

export async function gitProject(files: Readonly<Record<string, string>>): Promise<string> {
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

export async function pathWith(
  programs: readonly string[],
): Promise<Readonly<Record<string, string>>> {
  const folder = await makeProject(Object.fromEntries(programs.map((name) => [name, ''])));
  return { PATH: folder };
}

export const filesOfBatch = (batch: string): readonly string[] =>
  [...batch.matchAll(/^([^:\n]+\.ts):\d+: /gm)].map((match) => String(match[1]));

export function fixBatch(request: PolishRequest): Promise<void> {
  const files = filesOfBatch(request.batch).map((file) => [file, FIXED_SOURCE] as const);
  return writeTree(request.repo, Object.fromEntries(files));
}

export interface ScriptedHarness {
  readonly harness: PolishHarness;
  readonly requests: PolishRequest[];
}

export function scriptedHarness(
  act: (request: PolishRequest) => Promise<void> = fixBatch,
  name: HarnessName = 'claude-code',
): ScriptedHarness {
  const requests: PolishRequest[] = [];
  const harness: PolishHarness = {
    name,
    promptFile: 'built-in:scripted',
    promptHash: 'scripted',
    version: () => Promise.resolve('1.0.0'),
    fix: async (request) => {
      requests.push(request);
      await act(request);
    },
  };
  return { harness, requests };
}

export async function agentHooks(
  harness: PolishHarness,
  extra: CheckAgentHooks = {},
): Promise<CheckAgentHooks> {
  return { harness, env: await pathWith(['claude', 'codex']), ...extra };
}

export async function runAgent(
  dir: string,
  args: readonly string[],
  hooks: CheckAgentHooks,
  ports: Ports = realPorts,
): ReturnType<typeof runCheckCommand> {
  return runCheckCommand(args, await projectInfo(dir), ports, hooks);
}

export const isCheckout = (cwd: string): boolean => basename(cwd).startsWith('.be-agent-');

export function expectNoCheckout(dir: string, requests: readonly PolishRequest[] = []): void {
  const listed = git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm);
  expect(listed).toHaveLength(1);
  expect(requests.filter((request) => existsSync(request.repo))).toEqual([]);
}

export interface Process {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

export function interceptingPorts(
  intercept: (call: Process) => Promise<ExecResult | undefined>,
): Ports {
  return {
    ...realPorts,
    exec: {
      run: async (command, args, cwd) =>
        (await intercept({ command, args, cwd })) ?? nodeExec.run(command, args, cwd),
    },
  };
}

export const withoutMember = (member: 'realpath' | 'link'): Ports => ({
  ...realPorts,
  fs: { ...realPorts.fs, [member]: undefined } satisfies Fs,
});

export function agentPrograms(): { readonly calls: Process[]; readonly ports: Ports } {
  const calls: Process[] = [];
  const ports = interceptingPorts(async (call) => {
    if (call.command !== 'claude' && call.command !== 'codex') return undefined;
    if (call.args[0] === '--version') return { code: 0, stdout: '1.0.0', stderr: '' };
    calls.push(call);
    await fixBatch({ batch: String(call.args.at(-1)), repo: call.cwd, round: calls.length });
    return { code: 0, stdout: '', stderr: '' };
  });
  return { calls, ports };
}

export async function expectBytes(
  dir: string,
  expected: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [file, text] of Object.entries(expected)) {
    expect(await readFileText(dir, file), join(dir, file)).toBe(text);
  }
}

export function checkAfter(before: (cwd: string) => Promise<void> | void): typeof check {
  return async (project, options, ports, plugin) => {
    await before(project.cwd);
    return check(project, options, ports, plugin);
  };
}

export const noProgressLine = (batch: number): string =>
  `check --fix: batch ${String(batch)} stopped: no progress; rolled back`;

export const CONFINEMENT = 'edits an isolated checkout';

export const dogfoodLine = (counts: readonly [number, number, number, number]): string => {
  const [findings, byTool, byAgent, left] = counts.map(String);
  return `check --fix: DOGFOOD findings=${String(findings)} fixed-by-tool=${String(byTool)} fixed-by-agent-step=${String(byAgent)} left=${String(left)}`;
};

export const AGENT_ARGS: readonly string[] = Object.freeze(['--fix', '--yes', '--agent=claude']);

export interface Setup {
  readonly files?: Readonly<Record<string, string>>;
  readonly act?: (request: PolishRequest, dir: string) => Promise<void>;
  readonly scope?: readonly string[];
  readonly hooks?: (dir: string, requests: readonly PolishRequest[]) => CheckAgentHooks;
  readonly ports?: (dir: string) => Ports;
  readonly prepare?: (dir: string) => Promise<void>;
}

export async function drive(setup: Setup = {}) {
  const dir = await gitProject(setup.files ?? lateFiles(1));
  await setup.prepare?.(dir);
  const base = head(dir);
  const act = setup.act ?? fixBatch;
  const { harness, requests } = scriptedHarness((request) => act(request, dir));
  const hooks = await agentHooks(harness, setup.hooks?.(dir, requests));
  const args = [...AGENT_ARGS, ...(setup.scope ?? [])];
  const outcome = await runAgent(dir, args, hooks, setup.ports?.(dir));
  return { dir, base, requests, outcome, text: outcome.lines.join('\n') };
}

export const idle = (): Promise<void> => Promise.resolve();
