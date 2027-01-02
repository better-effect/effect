import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { NamedError, settleSync } from '@better-effect/kernel';

export type Command = readonly [string, ...string[], string];

export interface ProcessTargets {
  readonly director: Command;
  readonly supervisor: Command;
}

export function processTargets(): ProcessTargets {
  const prefix = [process.execPath, ...process.execArgv] as const;
  return {
    director: [...prefix, path.join(import.meta.dirname, 'director-main.ts')],
    supervisor: [...prefix, path.join(import.meta.dirname, 'supervisor-main.ts')],
  };
}

export function isEntry(url: string): boolean {
  const file = process.argv[1];
  if (file === undefined) return false;
  const same = settleSync(() => realpathSync(file) === realpathSync(fileURLToPath(url)));
  return same.kind === 'ok' && same.value;
}

export class MissingTarget extends NamedError('MissingTarget')<{
  readonly target: keyof ProcessTargets;
}> {}

export function missingTarget(targets: ProcessTargets): MissingTarget | undefined {
  for (const target of ['director', 'supervisor'] as const) {
    const file = targets[target].at(-1);
    const found = settleSync(() => file !== undefined && statSync(file).isFile());
    if (found.kind !== 'ok' || !found.value) return new MissingTarget({ target });
  }
  return undefined;
}
