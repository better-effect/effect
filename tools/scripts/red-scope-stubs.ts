import { notImplemented } from '@better-effect/kernel';
import type { Result } from '@better-effect/core';
import type { GateFailure } from './frozen-history.ts';
import type { Commit } from './red-scope-history.ts';

export type StubShapeFinding =
  | {
      readonly kind: 'logic';
      readonly file: string;
      readonly line: number;
      readonly header: string;
    }
  | { readonly kind: 'missing-import'; readonly file: string };

export const STUB_GUIDE = 'ai-sdlc/common-knowledge/commands/stubs.md';

export const stubShapeFindings: (
  cwd: string,
  fork: string,
  red: string,
  commits: readonly Commit[],
) => Promise<Result<readonly StubShapeFinding[], GateFailure>> = notImplemented;

export const stubShapeMessage: (finding: StubShapeFinding) => readonly string[] = notImplemented;

export const addedLines: (diff: string) => readonly number[] = notImplemented;
