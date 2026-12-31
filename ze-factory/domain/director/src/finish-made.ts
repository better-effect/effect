import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { RUN_FILES, attempt } from '@better-effect/zf-model';
import type { EffectKind, ResultFile, StateError, WorkOrder } from '@better-effect/zf-model';
import { decodeResult } from '@better-effect/zf-work-order';
import { runnerFileOf } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import { orderSealed } from './order-seal.ts';
import type { FinishDeps, FinishRequest, MadeResult } from './finish-types.ts';

export const MADE_FILE = 'made.json';
const MADE_VERSION = 1;

function kindsOf(made: MadeResult): readonly EffectKind[] {
  return [...new Set(made.effects.map((effect) => effect.kind))];
}

export function madeOrderOf(d: FinishDeps, held: Held, made: MadeResult): WorkOrder | undefined {
  const state = held.run.state;
  if (state === 'job') return undefined;
  return {
    version: 1,
    runId: held.run.runId,
    agentId: held.slot.agentId,
    model: held.slot.model,
    vendor: held.slot.vendor,
    repository: d.repository,
    mainClone: d.mainClone,
    mainSha: '',
    issue: { number: held.run.issue, title: '', url: '' },
    state,
    round: null,
    pull: null,
    worktree: null,
    runDir: held.run.runDir,
    resultFile: '',
    resultSchema: '',
    entry: { kind: 'route', path: held.run.entry ?? '', line: made.routeLine },
    facts: {
      stageLabel: '',
      newestMarker: null,
      mergeState: null,
      failedChecks: [],
      runningChecks: 0,
      frozenSha: null,
      independence: null,
      blockers: [],
      continues: null,
    },
    inputs: [],
    allowedEffects: kindsOf(made),
    limits: d.rounds,
    rules: [],
  };
}

export function madeText(runID: string, made: MadeResult): string {
  return JSON.stringify({ version: MADE_VERSION, runId: runID, made });
}

function madeShape(value: unknown, runID: string): UnknownRecord | undefined {
  if (!isRecord(value) || value['version'] !== MADE_VERSION || value['runId'] !== runID) {
    return undefined;
  }
  const made = value['made'];
  return isRecord(made) ? made : undefined;
}

function madeResultOf(made: UnknownRecord, runID: string) {
  return decodeResult({
    version: MADE_VERSION,
    runId: runID,
    outcome: made['outcome'],
    releaseReason: made['releaseReason'],
    step: 'made',
    summary: 'made',
    effects: made['effects'],
    trace: { read: [], offPath: [] },
  });
}

function madeKept(
  result: ResultFile,
  routeLine: string,
  read: readonly string[],
): MadeResult | undefined {
  const { outcome, releaseReason } = result;
  return (outcome === 'completed' || outcome === 'handed-off' || outcome === 'blocked') &&
    releaseReason !== undefined
    ? { outcome, releaseReason, effects: result.effects, routeLine, read }
    : undefined;
}

export function madeOf(text: string, runID: string): MadeResult | undefined {
  const parsed = parseJson(text);
  const made = parsed.kind === 'ok' ? madeShape(parsed.value, runID) : undefined;
  if (made === undefined) return undefined;
  const { routeLine, read } = made;
  const result = madeResultOf(made, runID);
  if (result === undefined || !isString(routeLine) || !isArray(read) || !read.every(isString)) {
    return undefined;
  }
  return madeKept(result, routeLine, read);
}

function sessionWrote(d: FinishDeps, held: Held): Op<boolean, StateError> {
  return op<{ errors: StateError }>('finish-session-wrote')(async (ctx) =>
    orderSealed(held.run) ? true : ctx.use(d.files.exists(held.run.runDir, RUN_FILES.result)),
  );
}

export function madeRequest(
  d: FinishDeps,
  r: FinishRequest,
  held: Held,
  hasOrder: boolean,
): Op<FinishRequest, StateError> {
  return op<{ errors: StateError }>('finish-made-request')(async (ctx) => {
    if (r.from === 'made' && r.made !== undefined) {
      await ctx.use(
        attempt(d.files.write(held.run.runDir, MADE_FILE, madeText(held.run.runId, r.made))),
      );
      return r;
    }
    if (r.from !== 'result' || (hasOrder && (await ctx.use(sessionWrote(d, held))))) return r;
    const text = await ctx.use(runnerFileOf(d, held.run.runDir, MADE_FILE));
    const made = text === undefined ? undefined : madeOf(text, held.run.runId);
    return made === undefined ? r : { ...r, from: 'made', made };
  });
}
