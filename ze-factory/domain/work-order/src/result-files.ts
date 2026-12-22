import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultEffect, ResultFile, StateError } from '@better-effect/zf-model';
import type { RunFolderPort, SafeRefusal } from '@better-effect/zf-ports';

export const BODY_MAX = 65_536;
export const RESULT_FILE_MAX = 1_048_576;
export const RUNNER_FILE_MAX = 4_194_304;

export type FileFact =
  | { readonly kind: 'ok'; readonly size: number }
  | { readonly kind: 'missing' }
  | { readonly kind: 'refused'; readonly why: SafeRefusal };
export type FactReader = (dir: string, relative: string) => Op<FileFact, StateError>;
export interface FileProblem {
  readonly path: string;
  readonly message: string;
}
interface FactContext {
  readonly runDir: string;
  readonly facts: ReadonlyMap<string, FileFact>;
}

export function refusalText(file: string, why: SafeRefusal, cap: number): string {
  switch (why) {
    case 'link':
      return `${file} is a link: write a regular file in the run folder`;
    case 'not-regular':
      return `${file} is not a regular file`;
    case 'too-large':
      return `${file} holds more than ${String(cap)} bytes`;
    case 'outside':
      return `${file} is outside the run folder`;
    default:
      return why satisfies never;
  }
}

function filesOfEffect(effect: ResultEffect): readonly string[] {
  if ('bodyFile' in effect) return [effect.bodyFile];
  return effect.kind === 'review' ? [effect.file] : [];
}

export function resolvedPathOf(runDir: string, file: string): string {
  return path.resolve(runDir, file);
}

export function filesOf(result: ResultFile, runDir: string): readonly string[] {
  return result.effects.flatMap((effect) =>
    filesOfEffect(effect).map((file) => resolvedPathOf(runDir, file)),
  );
}

export function isInside(runDir: string, file: string): boolean {
  return file.startsWith(`${path.resolve(runDir)}${path.sep}`);
}

function factProblem(file: string, fact: FileFact | undefined): string | undefined {
  if (fact === undefined || fact.kind === 'missing') return `${file} does not exist`;
  if (fact.kind === 'refused') return refusalText(file, fact.why, BODY_MAX);
  return fact.size === 0 || fact.size > BODY_MAX
    ? `${file} must hold 1 to ${String(BODY_MAX)} bytes, it holds ${String(fact.size)}`
    : undefined;
}

export function filesProblems(result: ResultFile, ctx: FactContext): readonly FileProblem[] {
  const problems: FileProblem[] = [];
  for (const [index, effect] of result.effects.entries()) {
    for (const file of filesOfEffect(effect)) {
      const at = `/effects/${String(index)}/${effect.kind === 'review' ? 'file' : 'bodyFile'}`;
      const resolved = resolvedPathOf(ctx.runDir, file);
      const message = isInside(ctx.runDir, resolved)
        ? factProblem(file, ctx.facts.get(resolved))
        : refusalText(file, 'outside', BODY_MAX);
      if (message !== undefined) problems.push({ path: at, message });
    }
  }
  return problems;
}

export function factsViaFolder(files: Pick<RunFolderPort, 'readSafe'>): FactReader {
  return (dir, relative) =>
    op<{ errors: StateError }>('result-fact')(async (ctx) => {
      const read = await ctx.use(files.readSafe(dir, relative, BODY_MAX));
      if (read.kind === 'missing') return { kind: 'missing' };
      return read.kind === 'refused'
        ? { kind: 'refused', why: read.why }
        : { kind: 'ok', size: read.size };
    });
}
