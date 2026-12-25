import { START_LINE_KEY, leftStep } from './claim-first.ts';
import { clockStep } from './clock-jump.ts';
import { baseStep } from './base-step.ts';
import { reloadStep } from './reload-rules.ts';
import { teamStep } from './reload-team.ts';
import { retryStartLine } from './start-retry.ts';
import { tailRecoveryStep } from './loop-tail.ts';
import type { LoopContext, LoopMemory } from './loop-context.ts';

export const START_LINE_EVERY_TICKS = 20;

function startLineStep(context: LoopContext, memory: LoopMemory): void {
  if (!memory.startLinePending || memory.tasks.has(START_LINE_KEY)) return;
  if (memory.tick % START_LINE_EVERY_TICKS !== 0) return;
  memory.start(START_LINE_KEY, retryStartLine(context, memory));
}

export function keepCurrent(context: LoopContext, memory: LoopMemory): void {
  leftStep(memory);
  startLineStep(context, memory);
  baseStep(context, memory);
  reloadStep(context, memory);
  teamStep(context, memory);
  clockStep(context, memory);
  tailRecoveryStep(context, memory);
}
