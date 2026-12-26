import { notImplemented } from '@better-effect/kernel';

export const EXIT_PASS = 0;
export const EXIT_PROBLEMS = 1;
export const EXIT_USAGE = 2;
export const USAGE = 'usage: docs-ci-pins <recipes folder>';

export const checkRecipePins: (
  manifestText: string,
  lockText: string,
  importer: string,
) => readonly string[] = notImplemented;

export const main: (args: readonly string[], cwd: string, log: (line: string) => void) => number =
  notImplemented;
