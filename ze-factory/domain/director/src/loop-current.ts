import type { LoopContext, LoopMemory } from './loop-context.ts';

export const keepCurrent: (context: LoopContext, memory: LoopMemory) => void = () => undefined;
