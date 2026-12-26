import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { askedOf, input } from './request-kinds.ts';
import type { Gathered, InputRequest, RequestContext, RequestRun } from './request-kinds.ts';
import { namedPatch, PATCH_APPLIED } from './plan-proof.ts';
import { requestStepsOf } from './prepare-steps.ts';
import { forgetPatchedBuild, giveUpScratch } from './patched-target.ts';
import { namesOfRound, runTargetProblems, runTestsProblems, targetLogName } from './run-rules.ts';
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

function unpatchedTree(
  context: RequestContext,
  place: { readonly runDir: string; readonly path: string },
  request: RunRequest,
): Op<void, StateError> {
  const { runDir, path } = place;
  const { patch } = request;
  return op<{ errors: StateError }>('run-tree-unpatch')(async (ctx) => {
    if (patch === undefined) return;
    const undone = await ctx.use(attemptGit(context.git.applyPatch(path, patch, true, 'nowarn')));
    if (!undone.ok) await ctx.use(giveUpScratch(context, runDir, path));
    else if (request.kind === 'run-target') {
      const named = context.orderSpeed?.requestSteps === undefined ? undefined : patch;
      await ctx.use(forgetPatchedBuild(context, runDir, path, named));
    }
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

function gatherTarget(
  context: RequestContext,
  tree: Extract<RunTree, { kind: 'tree' }>,
  request: Extract<RunRequest, { kind: 'run-target' }>,
  slot: RunSlot,
): Op<RunGathered> {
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
    const patch = tree.patched ? `, ${PATCH_APPLIED}` : '';
    const where = `${tree.label}, at \`${head}\`${patch}`;
    const ran = await ctx.use(
      runTarget(context, { tree: tree.path, where, patched: tree.patched }, request),
    );
    if (context.signal.aborted) return { files: [], failed: [], stopped: true };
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

function reportNameOf(request: RunRequest, slot: RunSlot): string {
  return request.kind === 'run-tests'
    ? namesOfRound(slot.round, slot.ordinal).report
    : targetLogName(slot.round, slot.ordinal, request.project, request.target);
}

export function gatherRun(
  context: RequestContext,
  run: RequestRun,
  asked: RunRequest,
  slot: RunSlot,
): Op<RunGathered, StateError> {
  return op<{ errors: StateError }>('gather-named-run')(async (ctx) => {
    const read = await ctx.use(namedPatch(context.files, run.order.runDir, asked.patch));
    if (read.kind === 'missing') {
      return refused(asked, reportNameOf(asked, slot), read.why);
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
  const name = reportNameOf(request, slot);
  return op<{ errors: StateError }>('gather-run')(async (ctx) => {
    const problems =
      request.kind === 'run-tests'
        ? runTestsProblems(request)
        : runTargetProblems(request, context.runTargets);
    if (problems.length > 0) return refused(request, name, problems.join(' '));
    const steps = requestStepsOf(context.orderSpeed, request);
    const tree = await ctx.use(
      runTreeOf(
        context,
        run,
        request.kind === 'run-tests'
          ? { at: request.at, base: request.base, patch: request.patch, steps }
          : { at: undefined, base: request.base, patch: request.patch, builds: true, steps },
      ),
    );
    if (tree.kind === 'stopped') return { files: [], failed: [], stopped: true };
    if (tree.kind === 'refused') return refused(request, name, tree.why);
    const gathered = await ctx.use(
      request.kind === 'run-tests'
        ? gatherTests(context, tree, request, slot)
        : gatherTarget(context, tree, request, slot),
    );
    if (tree.patched) {
      const place = { runDir: run.order.runDir, path: tree.path };
      await ctx.use(unpatchedTree(context, place, request));
    }
    return gathered;
  });
}
