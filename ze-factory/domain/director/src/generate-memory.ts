import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { MODULES_FILE, digestOf, indexedTree, modulesHashOf } from '@better-effect/zf-gates';
import type { TreeEntry } from '@better-effect/zf-gates';
import { attempt, outputPathsOf } from '@better-effect/zf-model';
import type { GeneratorOutput, GeneratorRun } from '@better-effect/zf-model';
import type { ActInput } from './finish-stage.ts';

export const MAX_GENERATED = 300;
const STAGED_ONLY: Readonly<RegExp> = Object.freeze(/^[AMDRCT] {2}\S/u);

export interface GeneratedRun {
  readonly runID: string;
  readonly command: string;
  readonly modules: string;
  readonly later: readonly string[];
  readonly inputs: string;
  readonly outputs: string;
  readonly note?: string;
}

export interface GeneratorMemory {
  readonly read: () => readonly GeneratedRun[];
  readonly save: (run: GeneratedRun) => void;
}

export interface SeenTree {
  readonly entries: readonly TreeEntry[];
  readonly modules: string;
}

export function memoryGenerated(): GeneratorMemory {
  let runs: readonly GeneratedRun[] = [];
  return {
    read: () => runs,
    save: (run) => {
      const others = runs.filter(
        (held) => held.runID !== run.runID || held.command !== run.command,
      );
      runs = [...others, run].slice(-MAX_GENERATED);
    },
  };
}

export function isOutput(writes: GeneratorOutput, file: string): boolean {
  return outputPathsOf(writes).some((output) =>
    output.endsWith('/') ? file.startsWith(output) : file === output,
  );
}

function inputsOf(tree: SeenTree, later: readonly string[]): string {
  return digestOf(tree.entries, (file) => !later.some((writes) => isOutput(writes, file))) ?? '';
}

function outputsOf(tree: SeenTree, writes: GeneratorOutput): string {
  return digestOf(tree.entries, (file) => isOutput(writes, file)) ?? '';
}

export function treeSeen(a: ActInput, worktree: string): Op<SeenTree | undefined> {
  return op('generate-tree-seen')(async (ctx) => {
    const { git, readText } = a.d;
    const status = await ctx.use(attempt(git.status(worktree)));
    if (status.kind !== 'ok' || !status.value.every((line) => STAGED_ONLY.test(line))) {
      return undefined;
    }
    const text = await ctx.use(attempt(readText(`${worktree}/${MODULES_FILE}`)));
    if (text.kind !== 'ok' || text.value === undefined) return undefined;
    const entries = await ctx.use(indexedTree(git, worktree));
    return entries === undefined ? undefined : { entries, modules: modulesHashOf(text.value) };
  });
}

export function knownRun(
  memory: GeneratorMemory,
  input: { readonly runID: string; readonly run: GeneratorRun; readonly tree: SeenTree },
): GeneratedRun | undefined {
  const { runID, run, tree } = input;
  const command = run.command.join(' ');
  return memory
    .read()
    .find(
      (held) =>
        held.runID === runID &&
        held.command === command &&
        held.modules === tree.modules &&
        held.inputs === inputsOf(tree, held.later) &&
        held.outputs === outputsOf(tree, run.writes),
    );
}

export function madeRun(input: {
  readonly runID: string;
  readonly run: GeneratorRun;
  readonly later: readonly string[];
  readonly before: SeenTree;
  readonly after: SeenTree;
  readonly note: string | undefined;
}): GeneratedRun | undefined {
  const { runID, run, later, before, after, note } = input;
  const inputs = inputsOf(before, later);
  if (inputs === '' || inputs !== inputsOf(after, later) || before.modules !== after.modules) {
    return undefined;
  }
  return {
    runID,
    command: run.command.join(' '),
    modules: after.modules,
    later,
    inputs,
    outputs: outputsOf(after, run.writes),
    ...(note === undefined ? {} : { note }),
  };
}
