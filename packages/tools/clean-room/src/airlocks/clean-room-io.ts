import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { errorMessage } from '@better-effect/kernel/guards';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { airlock, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { CleanRoomError } from '../errors.ts';

export interface JscpdRun {
  readonly status: number | null;
  readonly stderr: string;
}

const JSCPD_MANIFEST = 'jscpd/package.json';
const JSCPD_BINARY = 'run-jscpd.js';

function classified(thrown: unknown): CleanRoomError {
  const message = errorMessage(thrown);
  return new CleanRoomError({ message });
}

async function attempt<A>(use: () => PromiseLike<A> | A): Promise<Result<A, CleanRoomError>> {
  const door = airlock({ classify: classified, retryOnError: false });
  return run(door(use));
}

async function startJscpd(args: readonly string[], cwd: string): Promise<JscpdRun> {
  const manifest = createRequire(import.meta.url).resolve(JSCPD_MANIFEST);
  const binary = path.join(path.dirname(manifest), JSCPD_BINARY);
  return await new Promise<JscpdRun>((resolve, reject) => {
    const child = spawn(execPath, [binary, ...args], { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
    const chunks: string[] = [];
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', (status) => {
      resolve({ status, stderr: chunks.join('') });
    });
  });
}

async function inTempDirectory<A>(
  prefix: string,
  use: (directory: string) => Promise<A>,
): Promise<A> {
  const directory = mkdtempSync(path.join(tmpdir(), prefix));
  try {
    return await use(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export async function withTempDirectory<A>(
  prefix: string,
  use: (directory: string) => Promise<A>,
): Promise<Result<A, CleanRoomError>> {
  return await attempt(async () => await inTempDirectory(prefix, use));
}

export async function runJscpd(
  args: readonly string[],
  cwd: string,
): Promise<Result<JscpdRun, CleanRoomError>> {
  return await attempt(async () => await startJscpd(args, cwd));
}
