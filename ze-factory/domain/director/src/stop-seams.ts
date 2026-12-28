import type { EndReason } from '@better-effect/zf-model';
import type { LoopDeps, LoopMemory } from './loop-context.ts';

export function keepJobs(deps: Pick<LoopDeps, 'jobs'>, reason: EndReason): void {
  if (reason === 'resume' || reason === 'self-update') deps.jobs?.keepChildren();
}

export function wakeTick(memory: Pick<LoopMemory, 'wake'>): void {
  memory.wake.wake();
}
