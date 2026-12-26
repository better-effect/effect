import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  API_REPORT_COMMAND,
  DOCS_SAMPLES_COMMAND,
  RED_REPOSITORY_COMMAND,
  VOCABULARY_COMMAND,
} from '@better-effect/zf-gates';
import type { Command, GateFinding, StateError } from '@better-effect/zf-model';
import { ranOf } from '@better-effect/zf-ports';
import { lastLines } from './inputs.ts';
import { MEASURE_LIMIT_MS } from './measure-kit.ts';
import { lastProofOf } from './plan-proof.ts';
import type { Patched } from './plan-proof.ts';
import { requestStepsOf } from './prepare-steps.ts';
import type { RequestContext, RequestRun } from './request-kinds.ts';
import { unpatchedTree } from './run-requests.ts';
import { PATCH_REFUSED, runTreeOf } from './run-tree.ts';
import { targetEnv, TARGET_OUTPUT_LINES } from './target-run.ts';

export const PROOF_GATES: readonly (readonly [string, Command])[] = Object.freeze([
  Object.freeze(['lint', RED_REPOSITORY_COMMAND] as const),
  Object.freeze(['vocabulary', VOCABULARY_COMMAND] as const),
  Object.freeze(['docs', DOCS_SAMPLES_COMMAND] as const),
  Object.freeze(['api-report', API_REPORT_COMMAND] as const),
]);
const PATCH_CHECK = 'proof-patch';
const SHOWN_LINES = 20;
const LOGS_FOLDER = 'logs';

export type ProofVerdict =
  | { readonly kind: 'passed'; readonly gates: readonly string[] }
  | { readonly kind: 'no-patch' }
  | {
      readonly kind: 'refused';
      readonly check: string;
      readonly findings: readonly GateFinding[];
    }
  | { readonly kind: 'fault'; readonly why: string }
  | { readonly kind: 'stopped' };

type GateRun =
  | { readonly kind: 'passed' }
  | { readonly kind: 'refused'; readonly finding: GateFinding }
  | { readonly kind: 'fault'; readonly why: string };

interface Place {
  readonly tree: string;
  readonly runDir: string;
}

function proofGate(
  context: RequestContext,
  place: Place,
  [name, command]: readonly [string, Command],
): Op<GateRun, StateError> {
  return op<{ errors: StateError }>('proof-gate')(async (ctx) => {
    const [program = '', ...args] = command;
    const ran = await ctx.use(
      ranOf(
        context.exec({
          command: program,
          args,
          cwd: place.tree,
          env: targetEnv(context, place.tree, true),
          timeout: context.measureMs ?? MEASURE_LIMIT_MS,
          abort: context.signal,
          heavy: true,
        }),
      ),
    );
    if (ran.kind === 'error') return { kind: 'fault', why: `${name}: ${ran.text}` };
    if (ran.output.code === 0) return { kind: 'passed' };
    const output = `${ran.output.stdout}${ran.output.stderr}`;
    const log = `${LOGS_FOLDER}/proof-${name}.log`;
    await ctx.use(
      context.files.writeText(`${place.runDir}/${log}`, lastLines(output, TARGET_OUTPUT_LINES)),
    );
    const what = `\`${command.join(' ')}\` failed on the proof patch with the exit code ${String(ran.output.code)}. The end of its output:\n${lastLines(output, SHOWN_LINES)}`;
    return {
      kind: 'refused',
      finding: { what, logs: [log], exit: undefined },
    };
  });
}

function gatesOn(context: RequestContext, place: Place): Op<ProofVerdict, StateError> {
  return op<{ errors: StateError }>('proof-gates-on')(async (ctx) => {
    const refused: { readonly name: string; readonly finding: GateFinding }[] = [];
    for (const gate of PROOF_GATES) {
      const ran = await ctx.use(proofGate(context, place, gate));
      if (context.signal.aborted) return { kind: 'stopped' };
      if (ran.kind === 'fault') return ran;
      if (ran.kind === 'refused') refused.push({ name: gate[0], finding: ran.finding });
    }
    return refused.length === 0
      ? { kind: 'passed', gates: PROOF_GATES.map(([name]) => name) }
      : {
          kind: 'refused',
          check: refused.map(({ name }) => name).join(', '),
          findings: refused.map(({ finding }) => finding),
        };
  });
}

function treeAsk(context: RequestContext, proof: Patched) {
  const lint = {
    kind: 'run-target',
    project: 'tools',
    target: 'changed-lint',
    patch: proof.patch,
  } as const;
  return {
    at: proof.kind === 'run-tests' ? proof.at : undefined,
    base: proof.base,
    patch: proof.patch,
    builds: true,
    steps: requestStepsOf(context.orderSpeed, lint),
  };
}

export function runProofGates(
  context: RequestContext,
  run: RequestRun,
): Op<ProofVerdict, StateError> {
  return op<{ errors: StateError }>('proof-gates')(async (ctx) => {
    const { runDir } = run.order;
    const proof = await ctx.use(lastProofOf(context.files, runDir));
    if (proof === undefined) return { kind: 'no-patch' };
    const tree = await ctx.use(runTreeOf(context, run, treeAsk(context, proof)));
    if (tree.kind === 'stopped') return { kind: 'stopped' };
    if (tree.kind === 'refused') {
      if (!tree.why.startsWith(PATCH_REFUSED)) return { kind: 'fault', why: tree.why };
      const what = `The gates cannot run on the proof patch: ${tree.why}`;
      return {
        kind: 'refused',
        check: PATCH_CHECK,
        findings: [{ what, logs: [], exit: undefined }],
      };
    }
    const verdict = await ctx.use(gatesOn(context, { tree: tree.path, runDir }));
    const patched = { kind: 'run-target', patch: proof.patch } as const;
    await ctx.use(unpatchedTree(context, { runDir, path: tree.path }, patched));
    return verdict;
  });
}
