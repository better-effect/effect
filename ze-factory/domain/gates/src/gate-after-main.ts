import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { toolFault } from './gate-fault.ts';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { changedSpecRuns, timedOf } from './gate-red-proof.ts';
import type { Gate } from './gate-run.ts';
import type { Step } from './gate-types.ts';
import { pathMatcherOf } from './path-patterns.ts';

const GATE = 'main-merge';
const SPEC_END = '.spec.ts';
const CAUSES_LIMIT = 5;
const importFrom = (): RegExp => /\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/gu;

export interface TouchedSpec {
  readonly spec: string;
  readonly causes: readonly string[];
}
export interface TouchedAsk {
  readonly git: Pick<GitPort, 'diff' | 'showFile'>;
  readonly cwd: string;
  readonly frozenSha: string;
  readonly main: string;
  readonly frozenPaths: readonly string[];
}

function namesIn(ask: TouchedAsk, range: string): Op<readonly string[]> {
  return op('after-main-names')(async (ctx) => {
    const read = await ctx.use(attempt(ask.git.diff(ask.cwd, range, true)));
    if (read.kind === 'failed') return [];
    return read.value.split(/\r?\n/u).filter((line) => line.trim() !== '');
  });
}

function importsOf(spec: string, text: string): readonly string[] {
  const folder = path.posix.dirname(spec);
  return Array.from(text.matchAll(importFrom()), ([, from = '']) =>
    path.posix.join(folder, from.replace(/\.js$/u, '.ts')),
  );
}

export function touchedByMain(ask: TouchedAsk): Op<readonly TouchedSpec[]> {
  return op('after-main-touched')(async (ctx) => {
    const { frozenSha, main } = ask;
    const moved = new Set(await ctx.use(namesIn(ask, `${frozenSha}...${main}`)));
    if (moved.size === 0) return [];
    const own = await ctx.use(namesIn(ask, `${main}...${frozenSha}`));
    const isFrozen = pathMatcherOf(ask.frozenPaths);
    const found: TouchedSpec[] = [];
    for (const spec of own.filter((file) => file.endsWith(SPEC_END) && isFrozen(file))) {
      const text = await ctx.use(attempt(ask.git.showFile(frozenSha, spec)));
      const imported = text.kind === 'ok' ? importsOf(spec, text.value ?? '') : [];
      const causes = [...new Set([spec, ...imported])].filter((file) => moved.has(file));
      if (causes.length > 0) found.push({ spec, causes });
    }
    return found;
  });
}

function lineOf({ spec, causes }: TouchedSpec): string {
  const more = causes.length - CAUSES_LIMIT;
  const named = causes.slice(0, CAUSES_LIMIT).join(', ');
  return `${spec} (main changed ${named}${more > 0 ? ` and ${String(more)} more` : ''})`;
}

const HOW =
  'When your code is wrong on the new main, repair your code. When the spec expects what main had before, change nothing in the spec and dispute it: the comment `dispute` and the swap `green-dispute`, without the effect `push`. Copy this list into the comment, so that RED knows which specs changed. Do not end with `blocked`, and ask no question.';

function touchedNow(g: Gate, frozenSha: string): Op<readonly TouchedSpec[] | Step> {
  return op('gate-after-main-listed')(async (ctx) => {
    const { git } = g.d;
    const { worktree, commands } = g.i;
    const base = await ctx.use(attempt(git.mergeBase(worktree, 'origin/main')));
    if (base.kind === 'failed') return toolFault(GATE, base.error.message);
    if (base.value === undefined) return [];
    const { frozenPaths } = commands;
    return ctx.use(touchedByMain({ git, cwd: worktree, frozenSha, main: base.value, frozenPaths }));
  });
}

function specsRun(g: Gate, touched: readonly TouchedSpec[]): Op<Step> {
  return op('gate-after-main-run')(async (ctx) => {
    const ran = await ctx.use(changedSpecRuns(g, 'red-proof'));
    if (ran.kind === 'step') return ran.step;
    const failures = ran.kind === 'ran' ? ran.failures : [];
    const worker = failures.find(([one]) => timedOf(one, 'red-proof') === 'worker');
    if (worker !== undefined) {
      return toolFault(GATE, `the rstest worker of ${worker[1]} did not start`);
    }
    const failing = new Set(failures.map(([, file]) => file));
    const broken = touched.filter(({ spec }) => failing.has(spec));
    if (broken.length === 0) {
      const passed = touched.map(lineOf).join('; ');
      return { kind: 'ok', notes: [`main-merge: these frozen specs pass on main: ${passed}`] };
    }
    const what = `Main is in your branch, and main changed what these frozen specs test. They fail now: ${broken.map(lineOf).join('; ')}. ${HOW}`;
    return findingsFollowUp(GATE, [findingOf(what)]);
  });
}

export function afterMain(g: Gate): Op<Step> {
  return op('gate-after-main')(async (ctx) => {
    const { frozenSha, state, testsAfterMain } = g.i;
    if (testsAfterMain !== true || state !== 'green' || frozenSha === undefined) {
      return { kind: 'ok' };
    }
    const touched = await ctx.use(touchedNow(g, frozenSha));
    if ('kind' in touched) return touched;
    return touched.length === 0 ? { kind: 'ok' } : ctx.use(specsRun(g, touched));
  });
}
