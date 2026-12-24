import type { EndReason } from '@better-effect/zf-model';

export interface KeptJobs {
  readonly keepChildren: () => void;
}

export interface TickWake {
  readonly wake: () => void;
}

export interface StopSeams {
  readonly jobs?: KeptJobs;
}

export function keepJobs(deps: StopSeams, reason: EndReason): void {
  if (reason === 'resume' || reason === 'self-update') deps.jobs?.keepChildren();
}

export function wakeTick(memory: { readonly wake?: TickWake }): void {
  memory.wake?.wake();
}
