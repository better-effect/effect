import type { Usage } from '@better-effect/zf-model';
import type { PassesTotals } from '@better-effect/zf-process-rules';
import type { JobMemory, JobTraceFacts, JobTraceState } from './job-kit.ts';

export function traceStateOf(memory: JobMemory, slot: string): JobTraceState {
  const found = memory.traces.get(slot);
  if (found !== undefined) return found;
  const made: JobTraceState = {
    commentId: undefined,
    count: 0,
    tokens: 0,
    cost: 0,
    tokensUnknown: new Set<string>(),
    costUnknown: new Set<string>(),
    newest: undefined,
  };
  memory.traces.set(slot, made);
  return made;
}

function addUsage(state: JobTraceState, runID: string, usage: Usage): void {
  if (usage.tokens === 'unknown') state.tokensUnknown.add(runID);
  else state.tokens += usage.tokens;
  if (typeof usage.cost === 'number') state.cost += usage.cost;
  else state.costUnknown.add(runID);
}

export function countPass(state: JobTraceState, facts: JobTraceFacts, usage: Usage): void {
  state.count += 1;
  addUsage(state, facts.run.runId, usage);
  state.newest = { facts, usage };
}

function filledBy(unknown: Set<string>, runID: string, value: number | string): number {
  if (!unknown.has(runID) || typeof value !== 'number') return 0;
  unknown.delete(runID);
  return value;
}

export function fillPass(state: JobTraceState, runID: string, usage: Usage): void {
  state.tokens += filledBy(state.tokensUnknown, runID, usage.tokens);
  state.cost += filledBy(state.costUnknown, runID, usage.cost);
  const newest = state.newest;
  if (newest !== undefined && newest.facts.run.runId === runID) {
    state.newest = { facts: newest.facts, usage };
  }
}

export function passesOf(state: JobTraceState): PassesTotals {
  return {
    count: state.count,
    tokens: state.tokensUnknown.size > 0 ? 'unknown' : state.tokens,
    cost: state.costUnknown.size > 0 ? 'unknown' : state.cost,
  };
}
