import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { airlock, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { RslintStartError } from '../rslint-error.ts';

export interface LauncherEnd {
  readonly code: unknown;
  readonly signal: unknown;
}

const firstLine = (thrown: unknown): string =>
  String(thrown instanceof Error ? thrown.message : thrown).split('\n')[0] ?? '';

const starter: Airlock<RslintStartError> = airlock({
  classify: (thrown) => new RslintStartError({ message: firstLine(thrown) }),
  retryOnError: false,
});

export async function runLauncher(
  args: readonly string[],
  bin: string,
  node: string,
): Promise<Result<LauncherEnd, RslintStartError>> {
  return run(
    starter(async (signal) => {
      const launcher = createRequire(import.meta.url).resolve(bin);
      const child = spawn(node, [launcher, ...args], { stdio: 'inherit', signal });
      const ended: unknown[] = await once(child, 'exit', { signal });
      const [code, endSignal] = ended;
      return { code, signal: endSignal };
    }),
  );
}
