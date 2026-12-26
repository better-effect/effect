import { NamedError } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';

export const COMMENT_PAGE_SIZE = 100;
export const MAX_COMMENT_PAGES = 20;

export class PlanEvidenceError extends NamedError('PlanEvidenceError')<{
  readonly message: string;
}> {}

export type GetJSON = (
  origin: string,
  path: string,
  token: string,
) => Promise<Result<unknown, ScriptIoError>>;

export interface PlanTarget {
  readonly origin: string;
  readonly repository: string;
  readonly token: string;
  readonly issue: number;
  readonly bots?: readonly string[];
}

export interface ApprovedPlan {
  readonly issue: number;
  readonly commentId: number;
  readonly files: readonly string[];
}

type Variables = Readonly<Record<string, string | undefined>>;

export const redFilesOf: (text: string) => readonly string[] = notImplemented;

export const targetOf: (env: Variables, body: string) => Result<PlanTarget, PlanEvidenceError> =
  notImplemented;

export const botsOfConfig: (text: string) => readonly string[] = notImplemented;

export const approvedRedFiles: (
  getJSON: GetJSON,
  target: PlanTarget,
) => Promise<Result<ApprovedPlan, PlanEvidenceError>> = notImplemented;
