import { notImplemented } from '@better-effect/kernel';
import type { HealOptions } from './options.ts';

export type HealSign =
  | 'too-many-runs'
  | 'escalation'
  | 'repeated-failure'
  | 'expired-claims'
  | 'two-states'
  | 'long-claim'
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
  readonly facts: string;
}

export interface GateHit {
  readonly gate: string;
  readonly issues: number;
  readonly step: number;
}

export const signsOf: (facts: IssueFacts, options: HealOptions) => readonly SignHit[] =
  notImplemented;

export const gatesOf: (all: readonly IssueFacts[]) => readonly GateHit[] = notImplemented;
