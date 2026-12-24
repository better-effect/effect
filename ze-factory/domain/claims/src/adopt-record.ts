import { isArray, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';

export const ACCEPTED_RESULT_FILE = 'result-accepted.json';
export const ACCEPTED_FACTS_FILE = 'result-accepted-facts.json';
export const ADOPTED_FILE = 'result-adopted.json';
export const ADOPTED_RESULT_FILE = 'result-adopted-source.json';
export const ADOPTED_LEDGER_FILE = 'result-adopted-effects.jsonl';
export const ADOPTED_BODIES_FOLDER = 'result-adopted-bodies';
export const ADOPT_MAX_AGE_MS = 86_400_000;
export const ADOPT_MAX_CHAIN = 1;
export const ADOPT_FILE_MAX = 4_194_304;
export const HEAD_UNKNOWN = 'unknown';

const VERSION = 1;

export interface AcceptedFacts {
  readonly runId: string;
  readonly issue: number;
  readonly state: string;
  readonly agentId: string;
  readonly model: string;
  readonly at: string;
  readonly head: string | null;
  readonly stageLabel?: string;
}

export type AdoptedStatus = 'claimed' | 'confirmed' | 'refused';

export interface AdoptedRecord {
  readonly from: string;
  readonly generation: number;
  readonly head: string | null;
  readonly status: AdoptedStatus;
  readonly bodies: readonly string[];
  readonly reason?: string;
}

const STATUSES: readonly AdoptedStatus[] = Object.freeze(['claimed', 'confirmed', 'refused']);

function headOf(value: unknown): string | null | undefined {
  if (value === null) return null;
  return isString(value) ? value : undefined;
}

function versioned(text: string | undefined): Readonly<Record<string, unknown>> | undefined {
  const parsed = parseJson(text ?? '');
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  return parsed.value['version'] === VERSION ? parsed.value : undefined;
}

export function acceptedFactsText(facts: AcceptedFacts): string {
  return JSON.stringify({ version: VERSION, ...facts });
}

export function acceptedFactsOf(text: string | undefined): AcceptedFacts | undefined {
  const value = versioned(text);
  if (value === undefined) return undefined;
  const { issue, state, model, at, stageLabel } = value;
  const runID = value['runId'];
  const agentID = value['agentId'];
  const head = headOf(value['head']);
  if (!isString(runID) || !isNumber(issue) || !isString(state) || head === undefined) {
    return undefined;
  }
  if (!isString(agentID) || !isString(model) || !isString(at)) return undefined;
  return {
    runId: runID,
    issue,
    state,
    agentId: agentID,
    model,
    at,
    head,
    ...(isString(stageLabel) ? { stageLabel } : {}),
  };
}

export function adoptedText(record: AdoptedRecord): string {
  return JSON.stringify({ version: VERSION, ...record });
}

export function adoptedOf(text: string | undefined): AdoptedRecord | undefined {
  const value = versioned(text);
  if (value === undefined) return undefined;
  const { from, generation, reason, bodies } = value;
  const head = headOf(value['head']);
  const status = STATUSES.find((each) => each === value['status']);
  if (!isString(from) || !isNumber(generation) || head === undefined || status === undefined) {
    return undefined;
  }
  if (!isArray(bodies) || !bodies.every(isString)) return undefined;
  return { from, generation, head, status, bodies, ...(isString(reason) ? { reason } : {}) };
}
