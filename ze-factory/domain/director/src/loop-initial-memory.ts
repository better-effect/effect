import type { SelfUpdateMemory, StartBeatMemory } from './loop-context.ts';

export function newStartBeatMemory(): StartBeatMemory {
  return {
    fields: undefined,
    gone: false,
    runsAtStart: new Map(),
    lines: new Map(),
    task: undefined,
  };
}

export function newSelfUpdateMemory(): SelfUpdateMemory {
  return {
    dueAt: undefined,
    firstAt: undefined,
    lookedAt: undefined,
    refused: undefined,
    moveTo: undefined,
  };
}
