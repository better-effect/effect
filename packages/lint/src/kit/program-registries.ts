import { createRegistry } from './program-registry.ts';
import type { Registry } from './program-registry.ts';

export interface ProgramRegistries<V> {
  forProgram: (program: object | undefined) => Registry<V>;
}

export function createProgramRegistries<V>(): ProgramRegistries<V> {
  const byProgram = new WeakMap<object, Registry<V>>();
  const withoutProgram = createRegistry<V>();
  return {
    forProgram(program) {
      if (program === undefined) return withoutProgram;
      const current = byProgram.get(program);
      if (current !== undefined) return current;
      const created = createRegistry<V>();
      byProgram.set(program, created);
      return created;
    },
  };
}
