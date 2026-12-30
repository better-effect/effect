import { notImplemented } from '@better-effect/kernel';
import type { HealOptions } from './options.ts';

export type HealSign =
  | 'too-many-runs'
  | 'escalation'
  | 'repeated-failure'
  | 'expired-claims'
  | 'two-states'
  | 'two-stage-labels'
  | 'marker-missing'
  | 'closed-issue-open-pr'
  | 'unknown-stage'
  | 'lone-claim-ref';

export interface IssueFacts {
  readonly number: number;
}

export interface SignHit {
  readonly sign: HealSign;
  readonly stage?: string;
  readonly step: number;
  readonly facts: string;
}

export interface GateHit {
  readonly gate: string;
  readonly issues: number;
  readonly step: number;
}

export interface ClaimHit {
  readonly issue: number;
  readonly stage: string;
  readonly since: string;
  readonly head: string;
}

export const signsOf: (facts: IssueFacts, options: HealOptions) => readonly SignHit[] =
  notImplemented;

export const gatesOf: (all: readonly IssueFacts[]) => readonly GateHit[] = notImplemented;

export const longClaimOf: (facts: IssueFacts) => ClaimHit | undefined = notImplemented;
