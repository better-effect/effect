import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { Ports } from '../ports.ts';
import type { CheckFinding } from '../types.ts';

export const REMOVED_EXPORTS: ReadonlyMap<string, string> = new Map([
  ['runOrThrow', 'Write `unwrap(await run(op))` instead.'],
  ['fromPromise', 'Wrap the promise call in an airlock instead.'],
  ['deferred', 'Use a plain promise instead (`Promise.withResolvers()`).'],
]);

export const REMOVED_PACKAGES: Readonly<RegExp> = Object.freeze(
  /^@better-effect\/(?:codemod(?:\/|$)|adapter-)/,
);

export const removedExportFindings: (
  cwd: string,
  files: readonly string[],
  ports: Ports,
) => Promise<readonly CheckFinding[]> & Op<readonly CheckFinding[]> = notImplemented;
