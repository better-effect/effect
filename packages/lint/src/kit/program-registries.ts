import type { Registry } from './program-registry.ts';

export interface ProgramRegistries<V> {
  forProgram(program: object | undefined): Registry<V>;
}

export declare function createProgramRegistries<V>(): ProgramRegistries<V>;
