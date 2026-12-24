import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { askedOf, input } from './request-kinds.ts';
import type { Gathered, InputRequest, RequestContext, RequestRun } from './request-kinds.ts';
import { namedPatch, PATCH_APPLIED } from './plan-proof.ts';
import { runChangedLint } from './changed-lint-run.ts';
import type { LintPlace, LintRun } from './changed-lint-run.ts';
import {
  CHANGED_LINT_TARGET,
  namesOfRound,
  runTargetProblems,
  runTestsProblems,
  targetLogName,
} from './run-rules.ts';
import { runTreeOf } from './run-tree.ts';
import type { RunTree } from './run-tree.ts';
import { runSpecs } from './spec-run.ts';
import { inGraph, listedProjects, projectsText, runTarget } from './target-run.ts';
import { reportOf } from './test-report.ts';

export type RunRequest = Extract<InputRequest, { kind: 'run-tests' | 'run-target' }>;
export type RunGathered = Gathered & { readonly stopped: boolean };
export interface RunSlot {
  readonly round: number;
  readonly ordinal: number;
}

export function isRunRequest(request: InputRequest): request is RunRequest {
  return request.kind === 'run-tests' || request.kind === 'run-target';
}

function refused(request: RunRequest, name: string, why: string): RunGathered {
  return {
    files: [
      input(name, `The refusal of the request \`${askedOf(request)}\`.`, `refused: ${why}\n`),
    ],
    failed: [{ asked: askedOf(request), file: name }],
    stopped: false,
  };
}

function headOf(context: RequestContext, tree: string): Op<string> {
  return op('run-head')(async (ctx) => {
    const head = await ctx.use(attemptGit(context.git.head(tree)));
    return head.ok ? head.value : 'unknown';
  });
}

function unpatchedTree(context: RequestContext, path: string, patch: string | undefined): Op<void> {
  return op('run-tree-unpatch')(async (ctx) => {
    if (patch === undefined) return;
    await ctx.use(attemptGit(context.git.applyPatch(path, patch, true)));
  });
}

function gatherTests(
  context: RequestContext,
  tree: Extract<RunTree, { kind: 'tree' }>,
  request: Extract<RunRequest, { kind: 'run-tests' }>,
  slot: RunSlot,
): Op<RunGathered> {
  const names = namesOfRound(slot.round, slot.ordinal);
  return op('gather-run-tests')(async (ctx) => {
    const head = await ctx.use(headOf(context, tree.path));
    const patch = tree.patched ? `, ${PATCH_APPLIED}` : '';
    const where = `${tree.label}, at \`${head}\`${patch}`;
    const runs = await ctx.use(runSpecs(context, { tree: tree.path, where }, request.specs));
    if (runs === undefined) return { files: [], failed: [], stopped: true };
    const lines = [`You asked for: ${askedOf(request)}. Each spec ran once, on its own.`];
    return { files: reportOf(names, lines, runs), failed: [], stopped: false };
  });
}

function ranTarget(
  context: RequestContext,
  place: LintPlace,
  request: Extract<RunRequest, { kind: 'run-target' }>,
): Op<LintRun> {
  const { target, project, files = [] } = request;
  return op('ran-target')(async (ctx) => {
    if (target === CHANGED_LINT_TARGET) {
      return ctx.use(runChangedLint(context, place, { target, project, files }));
    }
    return { kind: 'ran', run: await ctx.use(runTarget(context, place, request)) };
  });
}

function gatherTarget(
  context: RequestContext,
  tree: Extract<RunTree, { kind: 'tree' }>,
  request: Extract<RunRequest, { kind: 'run-target' }>,
  at: { readonly slot: RunSlot; readonly own: boolean },
): Op<RunGathered> {
  const { slot, own } = at;
  const name = targetLogName(slot.round, slot.ordinal, request.project, request.target);
  return op('gather-run-target')(async (ctx) => {
    if (!(await ctx.use(inGraph(context, tree.path, request.project)))) {
      const projects = await ctx.use(listedProjects(context, tree.path));
      if (projects === undefined) {
        return refused(
          request,
          name,
          'the list of Nx projects cannot be read, so the project is not checked',
        );
      }
      if (!projects.includes(request.project)) {
        return refused(
          request,
          name,
          `Nx has no project ${request.project}. The projects are: ${projectsText(projects)}.`,
        );
      }
    }
    const head = await ctx.use(headOf(context, tree.path));
    const where = `${tree.label}, at \`${head}\``;
    const place = { tree: tree.path, where, own };
    const lint = await ctx.use(ranTarget(context, place, request));
    if (context.signal.aborted) return { files: [], failed: [], stopped: true };
    if (lint.kind === 'refused') return refused(request, name, lint.why);
    const { run: ran } = lint;
    return {
      files: [
        input(
          name,
          `The run of \`${ran.line}\`: its command line, its exit code and the end of its output.`,
          ran.text,
        ),
      ],
      failed: [],
      stopped: false,
    };
  });
}

export function gatherRun(
  context: RequestContext,
  run: RequestRun,
  asked: RunRequest,
  slot: RunSlot,
): Op<RunGathered, StateError> {
  return op<{ errors: StateError }>('gather-named-run')(async (ctx) => {
    if (asked.kind !== 'run-tests') return ctx.use(gatherOne(context, run, asked, slot));
    const read = await ctx.use(namedPatch(context.files, run.order.runDir, asked.patch));
    if (read.kind === 'missing') {
      return refused(asked, namesOfRound(slot.round, slot.ordinal).report, read.why);
    }
    const { patch, ...rest } = asked;
    const named = read.patch ?? patch;
    const request = named === undefined ? rest : { ...rest, patch: named };
    return ctx.use(gatherOne(context, run, request, slot));
  });
}

function gatherOne(
  context: RequestContext,
  run: RequestRun,
  request: RunRequest,
  slot: RunSlot,
): Op<RunGathered, StateError> {
  const name =
    request.kind === 'run-tests'
      ? namesOfRound(slot.round, slot.ordinal).report
      : targetLogName(slot.round, slot.ordinal, request.project, request.target);
  return op<{ errors: StateError }>('gather-run')(async (ctx) => {
    const problems =
      request.kind === 'run-tests' ? runTestsProblems(request) : runTargetProblems(request);
    if (problems.length > 0) return refused(request, name, problems.join(' '));
    const tree = await ctx.use(
      runTreeOf(
        context,
        run,
        request.kind === 'run-tests'
          ? { at: request.at, base: request.base, patch: request.patch }
          : { at: undefined, patch: undefined },
      ),
    );
    if (tree.kind === 'stopped') return { files: [], failed: [], stopped: true };
    if (tree.kind === 'refused') return refused(request, name, tree.why);
    const gathered = await ctx.use(
      request.kind === 'run-tests'
        ? gatherTests(context, tree, request, slot)
        : gatherTarget(context, tree, request, { slot, own: run.order.worktree !== null }),
    );
    if (tree.patched && request.kind === 'run-tests') {
      await ctx.use(unpatchedTree(context, tree.path, request.patch));
    }
    return gathered;
  });
}
