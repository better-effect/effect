import { basename } from 'node:path';
import { op } from '@better-effect/core';
import type { ValueOf } from '@better-effect/core';
import { check, runCheckCommand } from '../../src/check.ts';
import type { CheckAgentHooks } from '../../src/check/fix-agent.ts';
import { nodeExec } from '../../src/node-host.ts';
import type { HarnessName, PolishHarness, PolishRequest } from '../../src/polish.ts';
import type { ExecResult, Ports } from '../../src/ports.ts';
import type { CheckResult } from '../../src/types.ts';
import {
  fixBatch,
  gitProject,
  head,
  lateFiles,
  makeProject,
  projectInfo,
  quietTsc,
  realPorts,
} from './project.ts';
import { valueOfOp } from './op-value.ts';

export {
  FIXED_SOURCE,
  IGNORED_OUTPUT,
  LATE_SOURCE,
  USER_SOURCE,
  commitAll,
  committedFiles,
  expectBytes,
  expectNoCheckout,
  filesOfBatch,
  fixBatch,
  git,
  gitProject,
  head,
  lateFiles,
  lateName,
  staged,
  status,
  subjects,
} from './project.ts';

export const AGENT_TEST_TIMEOUT_MS = 300_000;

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

export async function pathWith(
  programs: readonly string[],
): Promise<Readonly<Record<string, string>>> {
  const folder = await makeProject(Object.fromEntries(programs.map((name) => [name, ''])));
  return { PATH: folder };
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
    version: async () => Promise.resolve('1.0.0'),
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
  ports: Ports = quickPorts,
): Promise<ValueOf<ReturnType<typeof runCheckCommand>>> {
  return valueOfOp(runCheckCommand(args, await projectInfo(dir), ports, hooks));
}

export const isCheckout = (cwd: string): boolean => basename(cwd).startsWith('.be-agent-');

export interface Process {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

export function interceptingPorts(
  intercept: (call: Process) => Promise<ExecResult | undefined>,
): Ports {
  return quietTsc({
    ...realPorts,
    exec: {
      run: async (command, args, cwd) => {
        if (args[0]?.endsWith('run-jscpd.js') === true) return NO_DUPLICATE_SCAN;
        return (await intercept({ command, args, cwd })) ?? nodeExec.run(command, args, cwd);
      },
    },
  });
}

const NO_DUPLICATE_SCAN: ExecResult = { code: 127, stdout: '', stderr: '' };

export const quickPorts: Ports = interceptingPorts(async () => Promise.resolve(undefined));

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

export function checkAfter(before: (cwd: string) => Promise<void> | void): typeof check {
  return (project, options, ports, plugin) =>
    op('check-after')(async (ctx): Promise<CheckResult> => {
      await before(project.cwd);
      return ctx.use(check(project, options, ports, plugin));
    });
}

export const noProgressLine = (
  batch: number,
  counts: readonly [number, number],
  files: readonly string[] = [],
): string => {
  const [before, after] = counts;
  const change =
    files.length > 0 ? `the agent changed ${files.join(', ')}` : 'the agent changed no files';
  return `check --fix: batch ${String(batch)} stopped: no progress; rolled back; ${change}; findings ${String(before)} before, ${String(after)} after`;
};

export const CONFINEMENT = 'edits an isolated checkout';

export const STRICT_ONLY = 'strict';

export const BOTH_PRESETS = 'migrate-from-effect+strict';

export const dogfoodLine = (
  counts: readonly [number, number, number, number],
  presets: typeof STRICT_ONLY | typeof BOTH_PRESETS,
): string => {
  const [findings, byTool, byAgent, left] = counts.map(String);
  return `check --fix: DOGFOOD findings=${String(findings)} fixed-by-tool=${String(byTool)} fixed-by-agent-step=${String(byAgent)} left=${String(left)} presets=${presets}`;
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

export interface Driven {
  readonly dir: string;
  readonly base: string;
  readonly requests: readonly PolishRequest[];
  readonly outcome: Awaited<ReturnType<typeof runAgent>>;
  readonly text: string;
}

export async function drive(setup: Setup = {}): Promise<Driven> {
  const dir = await gitProject(setup.files ?? lateFiles(1));
  await setup.prepare?.(dir);
  const base = head(dir);
  const act = setup.act ?? fixBatch;
  const { harness, requests } = scriptedHarness(async (request) => act(request, dir));
  const hooks = await agentHooks(harness, setup.hooks?.(dir, requests));
  const args = [...AGENT_ARGS, ...(setup.scope ?? [])];
  const outcome = await runAgent(dir, args, hooks, setup.ports?.(dir));
  return { dir, base, requests, outcome, text: outcome.lines.join('\n') };
}

export const idle = async (): Promise<void> => Promise.resolve();

export const OTHER_SOURCE = 'export const other = 1;\n';

export const OUTSIDE_FILE = 'src/outside.ts';

export const OUTSIDE_SOURCE = [
  "import { op } from '@better-effect/core';",
  'interface Db { read(): Promise<string> }',
  'interface Clock { now(): number }',
  "export const stamp = op<{ deps: { db: Db; clock: Clock } }>('stamp')(async ({ deps }) => {",
  '  return (await deps.db.read()).length;',
  '});',
  '',
].join('\n');

export const TEST_FILE = 'test/a.spec.ts';

export const WEAKENED = TEST_SOURCE.replace('toEqual(2)', 'toBeTruthy()');

export const FENCED = { ...lateFiles(1), 'src/other.ts': OTHER_SOURCE, [TEST_FILE]: TEST_SOURCE };

export const MIXED = { 'src/a.ts': DURATION_SOURCE, ...lateFiles(1) };

export const batchSubject = (batch: number, before: number, after: number): string =>
  `check --fix agent batch ${String(batch)}: ${String(before)} to ${String(after)} findings`;
