import { NamedError, notImplemented } from '@better-effect/kernel';
import type { MappingEntry } from './model.ts';

export interface RunOptions {
  readonly root: string;
  readonly args: readonly string[];
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly mapping: readonly MappingEntry[];
}

export interface Outcome {
  readonly code: number;
  readonly out: readonly string[];
  readonly err: readonly string[];
}

export class ApiNamesUsageError extends NamedError('ApiNamesUsageError')<{
  readonly message: string;
}> {}

export const USAGE = 'usage: api-names [--write]';

export function run(options: RunOptions): Promise<Outcome>;
export async function run(): Promise<Outcome> {
  await Promise.resolve();
  return notImplemented();
}

export function main(
  args: readonly string[],
  environment: Readonly<Record<string, string | undefined>>,
  root: string,
  mapping: readonly MappingEntry[],
): Promise<Outcome>;
export async function main(): Promise<Outcome> {
  await Promise.resolve();
  return notImplemented();
}
