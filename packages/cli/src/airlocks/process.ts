import { notImplemented } from '@better-effect/kernel';
import process from 'node:process';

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

export function workingDirectory(): string {
  return process.cwd();
}

export function writeStderr(text: string): void {
  process.stderr.write(text);
}

export function runtimeVersions(): RuntimeVersions {
  return { node: process.version, v8: process.versions.v8 };
}

export const executablePath: () => string = notImplemented;
