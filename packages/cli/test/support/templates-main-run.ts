import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { panic } from '@better-effect/core';
import { TEMPLATES } from '../../src/generate.ts';
import type { Template } from '../../src/generate.ts';
import { PROBE, HUNG } from './templates-main-programs.ts';
import { linkWorkspace, makeProject, realPorts } from './project.ts';

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const HUNG_DEADLINE = 15_000;
export const MAIN_ID = 'airlocks/main.ts';
export const PACKAGES_STYLE = { importStyle: 'packages', extension: '.ts' } as const;

export function mainTemplate(): Template {
  return TEMPLATES[MAIN_ID];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface Run {
  readonly code: number;
  readonly exitCode: number;
  readonly printed: number;
  readonly printedThrown: number;
}

export interface Counts {
  readonly sigint: number;
  readonly sigterm: number;
  readonly sighup: number;
}

export interface Stop {
  readonly code: number;
  readonly during: Counts;
  readonly after: Counts;
  readonly printed: number;
}

export interface Rejection {
  readonly name: string;
  readonly message: string;
  readonly during: Counts;
  readonly after: Counts;
}

export interface Probe {
  readonly ok: Run;
  readonly config: Run;
  readonly busy: Run;
  readonly unmapped: Run;
  readonly nameless: Run;
  readonly broken: Run;
  readonly silentFailure: Run;
  readonly silentDefect: Run;
  readonly custom: Run;
  readonly reportedFailure: readonly string[];
  readonly reportedFinal: readonly string[];
  readonly term: Stop;
  readonly interrupt: Stop;
  readonly hangup: Stop;
  readonly order: readonly string[];
  readonly orderCode: number;
  readonly hookThrows: number;
  readonly disposedAfterHook: boolean;
  readonly disposeThrows: number;
  readonly badTimeouts: readonly Rejection[];
  readonly badCodes: readonly Rejection[];
  readonly sentinelRan: boolean;
  readonly lowest: number;
  readonly highest: number;
  readonly okReportThrows: Run;
  readonly failureReportThrows: Run;
  readonly longBound: number;
  readonly timersBefore: number;
  readonly timersAfter: number;
  readonly warnings: readonly string[];
  readonly constants: Readonly<Record<string, unknown>>;
}

const PROBE_KEYS: readonly string[] = [
  'ok',
  'config',
  'busy',
  'unmapped',
  'nameless',
  'broken',
  'silentFailure',
  'silentDefect',
  'custom',
  'reportedFailure',
  'reportedFinal',
  'term',
  'interrupt',
  'hangup',
  'order',
  'orderCode',
  'hookThrows',
  'disposedAfterHook',
  'disposeThrows',
  'badTimeouts',
  'badCodes',
  'sentinelRan',
  'lowest',
  'highest',
  'okReportThrows',
  'failureReportThrows',
  'longBound',
  'timersBefore',
  'timersAfter',
  'warnings',
  'constants',
];

function isProbe(value: unknown): value is Probe {
  return isRecord(value) && PROBE_KEYS.every((key) => key in value);
}

export const NO_LISTENERS: Counts = { sigint: 0, sigterm: 0, sighup: 0 };

let projectPromise: Promise<string> | undefined;

export async function project(): Promise<string> {
  projectPromise ??= (async (): Promise<string> => {
    const dir = await makeProject({
      'probe.ts': PROBE,
      'hung.ts': HUNG,
      'package.json': '{"type":"module"}',
      [MAIN_ID]: mainTemplate().text(PACKAGES_STYLE),
    });
    await linkWorkspace(dir, ['core']);
    return dir;
  })();
  return await projectPromise;
}

export async function typecheck(dir: string): Promise<{ code: number; output: string }> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'],
    dir,
  );
  return { code: checked.code, output: checked.stdout + checked.stderr };
}

let probePromise: Promise<Probe> | undefined;

export async function probe(): Promise<Probe> {
  probePromise ??= (async (): Promise<Probe> => {
    const ran = await realPorts.exec.run(
      process.execPath,
      ['--conditions=@better-effect/source', 'probe.ts'],
      await project(),
    );
    if (ran.code !== 0)
      return panic(new Error(`probe failed (${String(ran.code)}): ${ran.stderr}`));
    const parsed: unknown = JSON.parse(ran.stdout);
    return isProbe(parsed) ? parsed : panic(new Error('probe output has the wrong shape'));
  })();
  return await probePromise;
}

export interface Ended {
  readonly code: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly elapsed: number;
  readonly overran: boolean;
}

export const children = new Set<ChildProcess>();

export async function runHung(dir: string, args: readonly string[]): Promise<Ended> {
  return await new Promise((resolve, reject) => {
    const started = performance.now();
    const child = spawn(
      process.execPath,
      ['--conditions=@better-effect/source', 'hung.ts', ...args],
      {
        cwd: dir,
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: HUNG_DEADLINE,
        killSignal: 'SIGKILL',
      },
    );
    children.add(child);
    let stdout = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      children.delete(child);
      resolve({
        code,
        signal,
        stdout,
        overran: signal === 'SIGKILL',
        elapsed: performance.now() - started,
      });
    });
  });
}
