import { planWatches } from './nx-task-plans.ts';
import type { TaskPlans } from './nx-task-plans.ts';
import { readsBehind, readsOf } from './spec-reads.ts';
import type { FileRead, SourceFiles } from './spec-reads.ts';

export interface TestTask {
  readonly task: string;
  readonly root: string;
  readonly specs: readonly string[];
}

export function unwatchedReads(
  { task, specs }: TestTask,
  plans: TaskPlans,
  files: SourceFiles,
): readonly FileRead[] {
  const plan = plans.get(task) ?? [];
  return readsBehind(specs, files).filter(({ file }) => !planWatches(plan, file));
}

export function newReads(
  reads: readonly FileRead[],
  files: SourceFiles,
  baseText: (file: string) => string,
): readonly FileRead[] {
  return reads.filter(
    ({ by, file }) => !readsOf(by, { has: files.has, textOf: baseText }).includes(file),
  );
}

export function readProblem(task: string, { by, file }: FileRead): string {
  return `${task}: ${by} reads ${file}, and no input of the task holds it. Add "{workspaceRoot}/${file}" or its folder to the inputs of the target`;
}

const SPEC = '.spec.ts';

export function packageTestTasks(
  projects: ReadonlyMap<string, string>,
  tracked: readonly string[],
): readonly TestTask[] {
  return [...projects].map(([name, root]) => ({
    task: `${name}:test`,
    root,
    specs: tracked.filter((file) => file.startsWith(`${root}/`) && file.endsWith(SPEC)),
  }));
}
