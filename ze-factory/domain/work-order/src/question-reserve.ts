import { notImplemented } from '@better-effect/kernel';
import type { ClaimRefsPort, GitPort, IssueTrackerPort } from '@better-effect/zf-ports';
import type { QuestionNumbers } from './next-question.ts';

export interface QuestionDesk {
  readonly tracker: IssueTrackerPort & ClaimRefsPort;
  readonly git: Pick<GitPort, 'remoteHead'>;
  readonly queue: number;
  readonly waitMs: number;
}

export const reservedNumbersOf: (desk: QuestionDesk) => QuestionNumbers = notImplemented;
