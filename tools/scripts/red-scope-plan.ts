import { NamedError } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { ScriptIoError } from './script-io-error.ts';

export const COMMENT_PAGE_SIZE = 100;
export const MAX_COMMENT_PAGES = 20;
export const TRUSTED_ASSOCIATIONS: readonly string[] = ['MEMBER', 'OWNER'];

export class PlanEvidenceError extends NamedError('PlanEvidenceError')<{
  readonly message: string;
}> {}

export type GetJson = (
  origin: string,
  path: string,
  token: string,
) => Promise<Result<unknown, ScriptIoError>>;

export interface PlanTarget {
  readonly origin: string;
  readonly repository: string;
  readonly token: string;
  readonly issue: number;
}

export interface ApprovedPlan {
  readonly issue: number;
  readonly commentId: number;
  readonly files: readonly string[];
}

export const redFilesOf: (text: string) => readonly string[] = notImplemented;

export const targetOf: (
  env: Readonly<Record<string, string | undefined>>,
  body: string,
) => Result<PlanTarget, PlanEvidenceError> = notImplemented;

export const approvedRedFiles: (
  getJson: GetJson,
  target: PlanTarget,
) => Promise<Result<ApprovedPlan, PlanEvidenceError>> = notImplemented;
