import { recover } from '@better-effect/core';
import { op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GRAPH_FILE, rootsOfGraph } from '@better-effect/zf-gates';
import type { Environment } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import type { Ran } from '@better-effect/zf-ports';
import { lastLines } from './inputs.ts';
import { MEASURE_LIMIT_MS } from './measure-kit.ts';
import { runEnv } from './spec-run.ts';
import type { SpecContext } from './spec-run.ts';

export const TARGET_OUTPUT_LINES = 1500;
const LISTED_NAMES = 100;

export const PATCHED_CACHE = '.nx/patched-cache';

export function targetEnv(context: SpecContext, tree: string, patched: boolean): Environment {
  const env = runEnv(context);
  return patched ? { ...env, NX_CACHE_DIRECTORY: `${tree}/${PATCHED_CACHE}` } : env;
}

function ranIn(
  context: SpecContext,
  cwd: string,
  args: readonly string[],
  patched = false,
): Op<Ran> {
  return ranOf(
    context.exec({
      command: 'pnpm',
      args,
      cwd,
      env: targetEnv(context, cwd, patched),
      timeout: context.measureMs ?? MEASURE_LIMIT_MS,
      abort: context.signal,
      heavy: true,
    }),
  );
}

export function projectNamesOf(text: string): readonly string[] {
  const trimmed = text.trim();
  if (trimmed.startsWith('[')) {
    const parsed = settleSync((): unknown => JSON.parse(trimmed));
    const names = parsed.kind === 'ok' ? parsed.value : undefined;
    return Array.isArray(names)
      ? names.filter((name): name is string => typeof name === 'string')
      : [];
  }
  return trimmed
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export function inGraph(context: SpecContext, tree: string, project: string): Op<boolean> {
  return op('target-in-graph')(async (ctx) => {
    const text = await ctx.use(
      recover(context.files.readText(`${tree}/${GRAPH_FILE}`), {
        StateError: (): undefined => undefined,
      }),
    );
    return rootsOfGraph(text).has(project);
  });
}

export function listedProjects(
  context: SpecContext,
  tree: string,
): Op<readonly string[] | undefined> {
  return op('target-projects')(async (ctx) => {
    const ran = await ctx.use(ranIn(context, tree, ['nx', 'show', 'projects']));
    if (ran.kind === 'error' || ran.output.code !== 0) return undefined;
    return projectNamesOf(ran.output.stdout);
  });
}

export function projectsText(names: readonly string[]): string {
  return names.slice(0, LISTED_NAMES).join(', ');
}

export interface TargetRun {
  readonly line: string;
  readonly text: string;
}

export function runTarget(
  context: SpecContext,
  place: { readonly tree: string; readonly where: string; readonly patched: boolean },
  input: { readonly project: string; readonly target: string },
): Op<TargetRun> {
  const args = ['nx', 'run', `${input.project}:${input.target}`, '--output-style=static'];
  const line = `pnpm ${args.join(' ')}`;
  return op('target-run')(async (ctx) => {
    const ran = await ctx.use(ranIn(context, place.tree, args, place.patched));
    const head = [`$ ${line}`, `cwd: ${place.tree}`, `ran on: ${place.where}`];
    if (ran.kind === 'error') {
      return { line, text: `${[...head, 'exit code: none', `not run: ${ran.text}`].join('\n')}\n` };
    }
    const output = lastLines(`${ran.output.stdout}${ran.output.stderr}`, TARGET_OUTPUT_LINES);
    return {
      line,
      text: `${[...head, `exit code: ${String(ran.output.code)}`, '', output].join('\n')}\n`,
    };
  });
}
