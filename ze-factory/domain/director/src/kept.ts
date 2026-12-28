import type { LoopMemory } from './loop-context.ts';

export function keptFor<A>(make: () => A): (memory: LoopMemory) => A {
  const held = new WeakMap<LoopMemory, { readonly value: A }>();
  return (memory) => {
    const found = held.get(memory);
    if (found !== undefined) return found.value;
    const value = make();
    held.set(memory, { value });
    return value;
  };
}
