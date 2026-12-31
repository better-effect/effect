import type { ValueOf } from '@better-effect/core';
import { runCheckCommand } from '../../src/check.ts';
import type { CheckAgentHooks } from '../../src/check/fix-agent.ts';
import type { PolishHarness, PolishRequest } from '../../src/polish.ts';
import type { ExecResult, Ports } from '../../src/ports.ts';
import {
  LATE_SOURCE,
  USER_SOURCE,
  fixBatch,
  git,
  gitProject,
  head,
  lateFiles,
  lateName,
  makeProject,
  projectInfo,
  quietTsc,
  realPorts,
  writeTree,
} from './project.ts';
import { valueOfOp } from './op-value.ts';

export {
  FIXED_SOURCE,
  LATE_SOURCE,
  USER_SOURCE,
  committedFiles,
  expectBytes,
  expectNoCheckout,
  fixBatch,
  git,
  head,
  lateFiles,
  lateName,
  staged,
  status,
  subjects,
} from './project.ts';

export const USER_LATE = `${LATE_SOURCE}${USER_SOURCE}`;

export const userTextFor = (file: string): string =>
  file === lateName(1) ? USER_LATE : USER_SOURCE;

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
