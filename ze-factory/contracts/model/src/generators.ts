import { notImplemented } from '@better-effect/kernel';
import type { Command } from './model.ts';

export type GeneratorOutput = string | readonly string[];

export interface GeneratorConfig {
  readonly when: string;
  readonly repairs?: string;
  readonly writes: GeneratorOutput;
  readonly command: Command;
}

export interface GeneratorRun {
  readonly writes: string;
  readonly command: Command;
}

const filled: (text: GeneratorOutput, groups: readonly (string | undefined)[]) => string =
  notImplemented;

export function generatorRunsOf(
  generators: readonly GeneratorConfig[],
  files: readonly string[],
): readonly GeneratorRun[] {
  const runs = new Map<string, GeneratorRun>();
  for (const generator of generators) {
    const when = new RegExp(generator.when, 'u');
    for (const file of files) {
      const match = when.exec(file);
      if (match !== null) {
        const command = generator.command.map((word) => filled(word, match));
        const run = { writes: filled(generator.writes, match), command };
        runs.set(command.join(' '), run);
      }
    }
  }
  return [...runs.values()];
}

export function generatorRunsForTasks(
  generators: readonly GeneratorConfig[],
  tasks: readonly string[],
): readonly GeneratorRun[] {
  const repairing = generators.flatMap((generator) =>
    generator.repairs === undefined ? [] : [{ ...generator, when: generator.repairs }],
  );
  return generatorRunsOf(repairing, tasks);
}
