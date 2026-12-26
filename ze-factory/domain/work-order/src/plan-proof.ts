import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import type { ResultFile, WorkState } from '@better-effect/zf-model';
import type { Marker } from '@better-effect/zf-process-rules';
import type { RunFiles } from '@better-effect/zf-state';
import { handoffFolder, lastHandoffRun } from './gate-log-inputs.ts';
import type { GateLogSite } from './gate-log-inputs.ts';
import { INPUT_FILE_LIMIT, sizeOf } from './input-bounds.ts';
import { INPUTS_FOLDER } from './inputs.ts';
import type { InputFile } from './inputs.ts';
import { askedOf, input } from './request-kinds.ts';
import type { InputRequest } from './request-kinds.ts';
import { decodeResult } from './result.ts';
import { namesOfRound, targetLogName } from './run-rules.ts';

export const PLAN_PROOF_STATES: readonly WorkState[] = Object.freeze([
  'plan',
  'plan-review',
  'red-review',
]);
export const PLAN_PROOF_FILE = 'plan-proof.md';
export const PLAN_PROOF_PATCH = 'plan-proof.patch';
export const PLAN_PROOF_REF = `${INPUTS_FOLDER}/${PLAN_PROOF_PATCH}`;
export const PATCH_APPLIED = 'with the patch of your request applied';
const NOT_RUN = '\nexit code: none\n';
const PLAN_STAGE: Readonly<RegExp> = Object.freeze(/\bstage=plan(?!\S)/u);
const RESULT_NAME: Readonly<RegExp> = Object.freeze(/^result-(\d+)\.json$/u);

type RunAsk = Extract<InputRequest, { kind: 'run-tests' | 'run-target' }>;
export type Patched = RunAsk & { readonly patch: string };

export interface PatchAsk {
  readonly request: Patched;
  readonly report: string;
}

interface Proof {
  readonly ask: PatchAsk;
  readonly report: string;
  readonly later: number;
}

export function resultNames(names: readonly string[]): readonly string[] {
  return names
    .flatMap((name) => {
      const at = RESULT_NAME.exec(name)?.[1];
      return at === undefined ? [] : [{ name, at: Number(at) }];
    })
    .toSorted((a, b) => a.at - b.at)
    .map((item) => item.name);
}

function isPatched(request: InputRequest): request is Patched {
  return (
    (request.kind === 'run-tests' || request.kind === 'run-target') && request.patch !== undefined
  );
}

const CHANGED_LINE: Readonly<RegExp> = Object.freeze(/^(?:\+(?!\+\+ )|-(?!-- )).*\S/mu);

export function measuresOnly(patch: string): boolean {
  return !CHANGED_LINE.test(patch);
}

function reportOf(request: Patched, round: number, ordinal: number): string {
  return request.kind === 'run-tests'
    ? namesOfRound(round, ordinal).report
    : targetLogName(round, ordinal, request.project, request.target);
}

export function patchAsksOf(results: readonly ResultFile[]): readonly PatchAsk[] {
  const rounds = results.filter(
    (result) => result.outcome === 'needs-input' && (result.requests ?? []).length > 0,
  );
  return rounds.flatMap((result, round) =>
    (result.requests ?? [])
      .filter((request) => request.kind === 'run-tests' || request.kind === 'run-target')
      .flatMap((request, at) =>
        isPatched(request) ? [{ request, report: reportOf(request, round + 1, at + 1) }] : [],
      ),
  );
}

function textOf(files: RunFiles, path: string): Op<string | undefined> {
  return recover(files.readText(path), { StateError: (): undefined => undefined });
}

function resultsOf(files: RunFiles, folder: string): Op<readonly ResultFile[]> {
  return op('plan-proof-results')(async (ctx) => {
    const names = await ctx.use(
      recover(files.list(folder), { StateError: (): readonly string[] => [] }),
    );
    const found: ResultFile[] = [];
    for (const name of resultNames(names)) {
      const text = await ctx.use(textOf(files, `${folder}/${name}`));
      const parsed = text === undefined ? undefined : parseJson(text);
      const result = parsed?.kind === 'ok' ? decodeResult(parsed.value) : undefined;
      if (result !== undefined) found.push(result);
    }
    return found;
  });
}

function proves(report: string | undefined, ask: PatchAsk): report is string {
  return (
    report !== undefined &&
    report.includes(PATCH_APPLIED) &&
    (ask.request.kind === 'run-target'
      ? !report.includes(NOT_RUN)
      : report.includes(`You asked for: ${askedOf(ask.request)}.`))
  );
}

function proofOf(
  files: RunFiles,
  folder: string,
  asks: readonly PatchAsk[],
): Op<Proof | undefined> {
  return op('plan-proof-of')(async (ctx) => {
    for (const [later, ask] of asks.toReversed().entries()) {
      const report = await ctx.use(textOf(files, `${folder}/${INPUTS_FOLDER}/${ask.report}`));
      if (proves(report, ask)) return { ask, report, later };
    }
    return undefined;
  });
}

function bestProofOf(
  files: RunFiles,
  folder: string,
  asks: readonly PatchAsk[],
): Op<Proof | undefined> {
  return op('plan-proof-best')(async (ctx) => {
    const tests = asks.filter(({ request }) => request.kind === 'run-tests');
    const targets = asks.filter(
      ({ request }) => request.kind === 'run-target' && !measuresOnly(request.patch),
    );
    return (
      (await ctx.use(proofOf(files, folder, tests))) ??
      (await ctx.use(proofOf(files, folder, targets)))
    );
  });
}

export function lastProofOf(files: RunFiles, runDir: string): Op<Patched | undefined> {
  return op('plan-proof-last')(async (ctx) => {
    const asks = patchAsksOf(await ctx.use(resultsOf(files, runDir)));
    const whole = await ctx.use(wholeAsksOf(files, runDir, asks));
    return (await ctx.use(bestProofOf(files, runDir, whole)))?.ask.request;
  });
}

function ranText(request: Patched): string {
  return request.kind === 'run-tests'
    ? `The specs: ${request.specs.map((spec) => `\`${spec}\``).join(', ')}.`
    : `The target: \`${request.project}:${request.target}\`.`;
}

function none(why: string): readonly InputFile[] {
  return [
    input(
      PLAN_PROOF_FILE,
      'The proof patch of the plan run: none for this order.',
      `none: ${why}\n`,
    ),
  ];
}

function filesOf(run: string, proof: Proof): readonly InputFile[] {
  const { ask, report, later } = proof;
  const { patch } = ask.request;
  if (sizeOf(patch) > INPUT_FILE_LIMIT) {
    return none(`the patch of ${run} is larger than ${String(INPUT_FILE_LIMIT)} bytes`);
  }
  const dropped =
    later === 0
      ? []
      : [
          `The planner sent ${String(later)} later patched requests that did not run. This is the last patch that ran.`,
        ];
  const head = [
    '# The proof patch of the plan',
    '',
    `The plan run \`${run}\` sent this patch, and the agent-director ran the request with it. The patch is \`${PLAN_PROOF_REF}\`.`,
    ranText(ask.request),
    `To run specs or a target with this patch again, send a \`run-tests\` or a \`run-target\` request with \`"patch":"${PLAN_PROOF_REF}"\`. Do not copy the text of the patch.`,
    ...dropped,
    '',
    'The report of that run follows. Its logs are in the folder of the plan run and not in your inputs.',
    '',
  ];
  return [
    input(
      PLAN_PROOF_FILE,
      'The proof of the plan: what the agent-director ran with the patch of the planner, and the report of that run.',
      `${head.join('\n')}\n${report}`,
    ),
    input(
      PLAN_PROOF_PATCH,
      'The last patch that the agent-director ran specs or a target with for the planner. Text of a model: check it against the file list of the plan.',
      patch,
    ),
  ];
}

export function planProofInputs(
  site: GateLogSite,
  state: WorkState,
  markers: readonly Marker[],
): Op<readonly InputFile[]> {
  return op('plan-proof-inputs')(async (ctx) => {
    if (!PLAN_PROOF_STATES.includes(state)) return [];
    const run = lastHandoffRun(markers.filter((marker) => PLAN_STAGE.test(marker.firstLine)));
    if (run === undefined) {
      return state === 'plan' ? [] : none('no hand-off run of the plan is on record');
    }
    const found = await ctx.use(handoffFolder(site, run));
    if (found.folder === undefined) return none(found.why);
    const folder = found.folder;
    const asks = patchAsksOf(await ctx.use(resultsOf(site.files, folder)));
    if (asks.length === 0)
      return none(
        `the plan run ${run} sent no patch with a \`run-tests\` or \`run-target\` request`,
      );
    const whole = await ctx.use(wholeAsksOf(site.files, folder, asks));
    const proof = await ctx.use(bestProofOf(site.files, folder, whole));
    return proof === undefined
      ? none(`no patch of the plan run ${run} applied and ran`)
      : filesOf(run, proof);
  });
}

export type PatchRead =
  | { readonly kind: 'patch'; readonly patch: string | undefined }
  | { readonly kind: 'missing'; readonly why: string };

export function namedPatch(
  files: RunFiles,
  runDir: string,
  patch: string | undefined,
): Op<PatchRead> {
  return op('plan-proof-named')(async (ctx) => {
    if (patch?.trim() !== PLAN_PROOF_REF) return { kind: 'patch', patch };
    const text = await ctx.use(textOf(files, `${runDir}/${PLAN_PROOF_REF}`));
    return text === undefined || text === ''
      ? { kind: 'missing', why: `this order has no \`${PLAN_PROOF_REF}\`: send the patch as text` }
      : { kind: 'patch', patch: text };
  });
}

function wholeAsksOf(
  files: RunFiles,
  folder: string,
  asks: readonly PatchAsk[],
): Op<readonly PatchAsk[]> {
  return op('plan-proof-asks')(async (ctx) => {
    const whole: PatchAsk[] = [];
    for (const ask of asks) {
      const read = await ctx.use(namedPatch(files, folder, ask.request.patch));
      if (read.kind === 'missing' || read.patch === undefined) continue;
      whole.push({ ...ask, request: { ...ask.request, patch: read.patch } });
    }
    return whole;
  });
}
