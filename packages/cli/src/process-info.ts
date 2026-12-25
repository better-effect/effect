import process from 'node:process';
import { NamedError } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';

export class ProcessError extends NamedError('ProcessError')<{
  readonly message: string;
  readonly operation: string;
}> {}

export function processError(operation: string, thrown: unknown): ProcessError {
  return new ProcessError({ message: `${operation} failed: ${errorMessage(thrown)}`, operation });
}

export interface RuntimeVersions {
  readonly node: string;
  readonly v8: string;
}

export function commandLineArgs(): readonly string[] {
  return process.argv.slice(2);
}

export function entryPath(): string | undefined {
  return process.argv[1];
}

export function runtimeVersions(): RuntimeVersions {
  return { node: process.version, v8: process.versions.v8 };
}

export function executablePath(): string {
  return process.execPath;
}
