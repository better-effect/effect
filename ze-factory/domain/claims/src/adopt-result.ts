import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { attempt, isRunID } from '@better-effect/zf-model';
import type { StateError, TrackerComment, WorkState } from '@better-effect/zf-model';
import type { ClaimMarker } from '@better-effect/zf-process-rules';
import { LEDGER_FILE, ledgerOf } from '@better-effect/zf-state';
import type { LedgerEntry } from '@better-effect/zf-state';
import {
  ACCEPTED_FACTS_FILE,
  ACCEPTED_RESULT_FILE,
  ADOPTED_BODIES_FOLDER,
  ADOPTED_FILE,
  ADOPTED_LEDGER_FILE,
  ADOPTED_RESULT_FILE,
  ADOPT_FILE_MAX,
  ADOPT_MAX_AGE_MS,
  ADOPT_MAX_CHAIN,
  HEAD_UNKNOWN,
  acceptedFactsOf,
  adoptedOf,
  adoptedText,
} from './adopt-record.ts';
import type { AcceptedFacts, AdoptedRecord } from './adopt-record.ts';
import { byAge, markersOf } from './claim-io.ts';
import type { ClaimInput, ClaimPorts } from './claim-io.ts';

export type AdoptPorts = Pick<ClaimPorts, 'files' | 'clock' | 'log'>;

export interface AdoptInput {
  readonly slot: string;
  readonly agentId: string;
  readonly model: string;
  readonly issue: number;
  readonly state: WorkState;
  readonly runId: string;
  readonly runDir: string;
  readonly comments: readonly TrackerComment[];
  readonly labels: readonly string[];
}

export type Adoption =
  | { readonly kind: 'none' }
  | { readonly kind: 'refused'; readonly from: string; readonly reason: string }
  | { readonly kind: 'prepared'; readonly from: string };

interface Source {
  readonly from: string;
  readonly dir: string;
}

interface Body {
  readonly name: string;
  readonly text: string;
}

interface Kept {
  readonly result: UnknownRecord;
  readonly effects: readonly UnknownRecord[];
}

interface Checked {
  readonly facts: AcceptedFacts;
  readonly ledger: string;
}

interface Plan {
  readonly kept: Kept;
  readonly ledger: string;
  readonly bodies: readonly Body[];
  readonly record: AdoptedRecord;
}

type Found<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly reason: string };

const ADOPTABLE: readonly string[] = Object.freeze(['completed', 'handed-off']);

function no<A>(reason: string): Found<A> {
  return { ok: false, reason };
}

function sourceOf(input: AdoptInput): Source | undefined {
  const mine = markersOf(input.comments)
    .filter(
      (marker): marker is ClaimMarker =>
        marker.kind === 'claim' &&
        marker.stage === input.state &&
        marker.worker === input.agentId &&
        marker.run !== input.runId,
    )
    .toSorted(byAge)
    .at(-1);
  const from = mine?.run;
  if (mine === undefined || from === undefined) return undefined;
  if (!isRunID(from) || !from.startsWith(`${input.agentId}@`)) return undefined;
  if (!input.runDir.endsWith(`/${input.runId}`)) return undefined;
  const root = input.runDir.slice(0, -input.runId.length);
  return { from, dir: `${root}${from}` };
}

function markerMoved(input: AdoptInput, source: Source): boolean {
  const newest = markersOf(input.comments)
    .filter((marker) => marker.run !== input.runId)
    .toSorted(byAge)
    .at(-1);
  return newest?.run !== source.from;
}

function ownIDs(input: AdoptInput, source: Source, ledger: string): ReadonlySet<number> {
  const written = ledgerOf(ledger).flatMap((entry) =>
    entry.phase === 'done' && entry.receipt.comment !== undefined ? [entry.receipt.comment] : [],
  );
  const marked = markersOf(input.comments)
    .filter((marker) => marker.run === source.from || marker.run === input.runId)
    .map((marker) => marker.id);
  return new Set([...written, ...marked]);
}

function changedSince(input: AdoptInput, source: Source, checked: Checked): boolean {
  const at = Date.parse(checked.facts.at);
  const own = ownIDs(input, source, checked.ledger);
  return input.comments.some(
    (comment) => Date.parse(comment.createdAt) > at && !own.has(comment.id),
  );
}

function labelMoved(input: AdoptInput, facts: AcceptedFacts): boolean {
  const { stageLabel } = facts;
  return stageLabel !== undefined && stageLabel !== '' && !input.labels.includes(stageLabel);
}

function sameRun(input: AdoptInput, source: Source, facts: AcceptedFacts): boolean {
  return (
    facts.runId === source.from &&
    facts.issue === input.issue &&
    facts.state === input.state &&
    facts.agentId === input.agentId &&
    facts.model === input.model
  );
}

function factsProblem(
  ports: AdoptPorts,
  input: AdoptInput,
  source: Source,
  facts: AcceptedFacts | undefined,
): string | undefined {
  if (facts === undefined) return 'facts-unreadable';
  if (!sameRun(input, source, facts)) return 'other-run';
  const at = Date.parse(facts.at);
  if (Number.isNaN(at)) return 'facts-unreadable';
  if (ports.clock.now() - at > ADOPT_MAX_AGE_MS) return 'result-too-old';
  if (facts.head === HEAD_UNKNOWN) return 'head-unknown';
  return labelMoved(input, facts) ? 'state-label-changed' : undefined;
}

function keptOf(text: string, from: string): Found<Kept> {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return no('result-invalid');
  const { outcome, effects } = parsed.value;
  if (parsed.value['runId'] !== from || !isArray(effects) || !effects.every(isRecord))
    return no('result-invalid');
  if (!isString(outcome) || !ADOPTABLE.includes(outcome)) return no('outcome-needs-session');
  return { ok: true, value: { result: parsed.value, effects } };
}

function fileOf(effect: UnknownRecord): string | undefined {
  const { bodyFile, file, kind } = effect;
  if (isString(bodyFile)) return bodyFile;
  return kind === 'review' && isString(file) ? file : undefined;
}

function insideOf(dir: string, file: string): string | undefined {
  if (path.isAbsolute(file)) return undefined;
  const root = path.resolve(dir);
  const resolved = path.resolve(root, file);
  return resolved.startsWith(`${root}${path.sep}`) ? path.relative(root, resolved) : undefined;
}

function ledgerProblem(
  entries: readonly LedgerEntry[],
  effects: readonly UnknownRecord[],
): string | undefined {
  const done = entries.filter((entry) => entry.phase === 'done');
  const open = entries.some(
    (entry) => entry.phase === 'intent' && !done.some((each) => each.index === entry.index),
  );
  if (open) return 'effect-in-doubt';
  const other = done.some((entry) => effects[entry.index]?.['kind'] !== entry.kind);
  return other ? 'ledger-mismatch' : undefined;
}

function textOf(
  ports: AdoptPorts,
  dir: string,
  name: string,
): Op<Found<string | undefined>, StateError> {
  return op<{ errors: StateError }>('adopt-read')(async (ctx) => {
    const read = await ctx.use(ports.files.readSafe(dir, name, ADOPT_FILE_MAX));
    if (read.kind === 'refused') return no(`unreadable: ${name}`);
    return { ok: true, value: read.kind === 'text' ? read.text : undefined };
  });
}

function recordOf(
  ports: AdoptPorts,
  source: Source,
  head: string | null,
): Op<Found<AdoptedRecord>, StateError> {
  return op<{ errors: StateError }>('adopt-chain')(async (ctx) => {
    const read = await ctx.use(textOf(ports, source.dir, ADOPTED_FILE));
    if (!read.ok) return read;
    const before = read.value === undefined ? undefined : adoptedOf(read.value);
    if (read.value !== undefined && before === undefined) return no('record-unreadable');
    const chain = before?.status === 'confirmed' ? before.generation : 0;
    if (chain >= ADOPT_MAX_CHAIN) return no('adopted-before');
    return {
      ok: true,
      value: { from: source.from, generation: chain + 1, head, status: 'claimed', bodies: [] },
    };
  });
}

function bodiesOf(
  ports: AdoptPorts,
  source: Source,
  effects: readonly UnknownRecord[],
): Op<Found<readonly Body[]>, StateError> {
  return op<{ errors: StateError }>('adopt-bodies')(async (ctx) => {
    const bodies: Body[] = [];
    for (const effect of effects) {
      const file = fileOf(effect);
      if (file === undefined) continue;
      const name = insideOf(source.dir, file);
      if (name === undefined) return no('body-outside');
      const read = await ctx.use(textOf(ports, source.dir, name));
      if (!read.ok || read.value === undefined) return no('body-unreadable');
      bodies.push({ name, text: read.value });
    }
    return { ok: true, value: bodies };
  });
}

function ledgerOfSource(
  ports: AdoptPorts,
  source: Source,
  kept: Kept,
): Op<Found<string>, StateError> {
  return op<{ errors: StateError }>('adopt-ledger')(async (ctx) => {
    const read = await ctx.use(textOf(ports, source.dir, LEDGER_FILE));
    if (!read.ok) return read;
    const text = read.value ?? '';
    const problem = ledgerProblem(ledgerOf(text), kept.effects);
    return problem === undefined ? { ok: true, value: text } : no(problem);
  });
}

function factsOf(
  ports: AdoptPorts,
  input: AdoptInput,
  source: Source,
): Op<Found<AcceptedFacts>, StateError> {
  return op<{ errors: StateError }>('adopt-facts')(async (ctx) => {
    if (markerMoved(input, source)) return no('marker-moved');
    const read = await ctx.use(textOf(ports, source.dir, ACCEPTED_FACTS_FILE));
    if (!read.ok) return read;
    const facts = acceptedFactsOf(read.value);
    const problem = factsProblem(ports, input, source, facts);
    if (problem !== undefined || facts === undefined) return no(problem ?? 'facts-unreadable');
    return { ok: true, value: facts };
  });
}

function planOf(
  ports: AdoptPorts,
  input: AdoptInput,
  source: Source,
  accepted: string,
): Op<Found<Plan>, StateError> {
  return op<{ errors: StateError }>('adopt-plan')(async (ctx) => {
    const facts = await ctx.use(factsOf(ports, input, source));
    if (!facts.ok) return facts;
    const record = await ctx.use(recordOf(ports, source, facts.value.head));
    if (!record.ok) return record;
    const kept = keptOf(accepted, source.from);
    if (!kept.ok) return kept;
    const ledger = await ctx.use(ledgerOfSource(ports, source, kept.value));
    if (!ledger.ok) return ledger;
    if (changedSince(input, source, { facts: facts.value, ledger: ledger.value })) {
      return no('item-changed');
    }
    const bodies = await ctx.use(bodiesOf(ports, source, kept.value.effects));
    if (!bodies.ok) return bodies;
    return {
      ok: true,
      value: { kept: kept.value, ledger: ledger.value, bodies: bodies.value, record: record.value },
    };
  });
}

function copied(ports: AdoptPorts, input: AdoptInput, plan: Plan): Op<void, StateError> {
  return op<{ errors: StateError }>('adopt-copy')(async (ctx) => {
    const { files } = ports;
    for (const body of plan.bodies) {
      await ctx.use(files.write(input.runDir, `${ADOPTED_BODIES_FOLDER}/${body.name}`, body.text));
    }
    const record = { ...plan.record, bodies: plan.bodies.map((body) => body.name) };
    const result = JSON.stringify({ ...plan.kept.result, runId: input.runId });
    await ctx.use(files.write(input.runDir, ADOPTED_LEDGER_FILE, plan.ledger));
    await ctx.use(files.write(input.runDir, ADOPTED_RESULT_FILE, result));
    await ctx.use(files.write(input.runDir, ADOPTED_FILE, adoptedText(record)));
  });
}

function prepared(ports: AdoptPorts, input: AdoptInput, source: Source): Op<Adoption, StateError> {
  return op<{ errors: StateError }>('adopt-prepare')(async (ctx): Promise<Adoption> => {
    const accepted = await ctx.use(textOf(ports, source.dir, ACCEPTED_RESULT_FILE));
    if (accepted.ok && accepted.value === undefined) return { kind: 'none' };
    if (!accepted.ok) return { kind: 'refused', from: source.from, reason: accepted.reason };
    const plan = await ctx.use(planOf(ports, input, source, accepted.value ?? ''));
    if (!plan.ok) return { kind: 'refused', from: source.from, reason: plan.reason };
    await ctx.use(copied(ports, input, plan.value));
    return { kind: 'prepared', from: source.from };
  });
}

export function adoptForClaim(
  ports: AdoptPorts,
  input: ClaimInput,
  started: { readonly runId: string; readonly runDir: string },
  comments: readonly TrackerComment[],
): Op<Adoption> {
  return adoptEarlier(ports, {
    slot: input.slot,
    agentId: input.worker.agentId,
    model: input.worker.model,
    issue: input.issue,
    state: input.state,
    runId: started.runId,
    runDir: started.runDir,
    comments,
    labels: input.snapshot.issue.labels,
  });
}

export function adoptEarlier(ports: AdoptPorts, input: AdoptInput): Op<Adoption> {
  return op('claim-adopt-earlier')(async (ctx): Promise<Adoption> => {
    const source = sourceOf(input);
    if (source === undefined) return { kind: 'none' };
    const tried = await ctx.use(attempt(prepared(ports, input, source)));
    const end: Adoption =
      tried.kind === 'ok'
        ? tried.value
        : { kind: 'refused', from: source.from, reason: 'run-folder-unreadable' };
    if (end.kind === 'refused') {
      ports.log.event({
        slot: input.slot,
        runId: input.runId,
        event: 'result-not-adopted',
        detail: { issue: input.issue, from: end.from, reason: end.reason },
      });
    }
    return end;
  });
}
