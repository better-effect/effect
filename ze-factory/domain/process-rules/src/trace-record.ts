import { countOrNone, TRACE_CLASSES } from '@better-effect/zf-model';
import type { StepSpan, TraceClass } from '@better-effect/zf-model';

export interface TraceRecord {
  readonly issue: number;
  readonly stage: string;
  readonly round: number | 'none' | 'unknown';
  readonly harness: string;
  readonly stageSince: string;
  readonly claimed: string;
  readonly ended: string;
  readonly agentS: number | 'unknown';
  readonly gatesS: number | 'unknown';
  readonly heavyWaitS: number | 'unknown';
  readonly failureClass: TraceClass;
  readonly gate: string;
}

export interface TraceRunPart {
  readonly issue?: number;
  readonly stage?: string;
  readonly round?: number | 'none' | 'unknown';
  readonly harness?: string;
  readonly stageSince?: string;
  readonly claimed?: string;
  readonly ended?: string;
  readonly agentS?: number | 'unknown';
  readonly gatesS?: number | 'unknown';
  readonly heavyWaitS?: number | 'unknown';
  readonly failureClass?: TraceClass;
  readonly gate?: string;
}

export interface PassesTotals {
  readonly count: number;
  readonly tokens: number | 'unknown';
  readonly cost: number | 'unknown';
}

const UNKNOWN = 'unknown';
const STEPS_PREFIX = 'steps: ';
const PASSES_PATTERN = Object.freeze(
  /^passes: (\d+) tokens=(\d+|unknown) cost=(\d+(?:\.\d+)?|unknown)$/u,
);
const COST_DECIMALS = 4;

export function recordText(record: TraceRecord): string {
  return `issue=${String(record.issue)} stage=${record.stage} round=${String(record.round)} harness=${record.harness} stage-since=${record.stageSince} claimed=${record.claimed} ended=${record.ended} agent-s=${String(record.agentS)} gates-s=${String(record.gatesS)} heavy-wait-s=${String(record.heavyWaitS)} class=${record.failureClass} gate=${record.gate}`;
}

export function stepsLine(steps: readonly StepSpan[]): string {
  return steps.length === 0
    ? `${STEPS_PREFIX}none`
    : `${STEPS_PREFIX}${steps.map((span) => `${span.step}:${String(span.seconds)}`).join(',')}`;
}

function wordOf(text: string | undefined): string | undefined {
  return text === undefined || text === '' ? undefined : text;
}

function secondsFieldOf(text: string | undefined): number | 'unknown' | undefined {
  return text === UNKNOWN ? UNKNOWN : countOrNone(text);
}

function roundFieldOf(text: string | undefined): number | 'none' | 'unknown' | undefined {
  return text === 'none' || text === UNKNOWN ? text : countOrNone(text);
}

function timeFieldOf(text: string | undefined): string | undefined {
  if (text === UNKNOWN) return text;
  return text !== undefined && Number.isFinite(Date.parse(text)) ? text : undefined;
}

function classOf(text: string | undefined): TraceClass | undefined {
  return TRACE_CLASSES.find((each) => each === text);
}

function part<K extends keyof TraceRunPart>(
  key: K,
  value: TraceRunPart[K] | undefined,
): Partial<TraceRunPart> {
  return value === undefined ? {} : { [key]: value };
}

export function runPartOf(fields: ReadonlyMap<string, string>): TraceRunPart {
  const claimed = timeFieldOf(fields.get('claimed'));
  const ended = timeFieldOf(fields.get('ended'));
  return {
    ...part('issue', countOrNone(fields.get('issue'))),
    ...part('stage', wordOf(fields.get('stage'))),
    ...part('round', roundFieldOf(fields.get('round'))),
    ...part('harness', wordOf(fields.get('harness'))),
    ...part('stageSince', timeFieldOf(fields.get('stage-since'))),
    ...part('claimed', claimed),
    ...part('ended', ended),
    ...part('agentS', secondsFieldOf(fields.get('agent-s'))),
    ...part('gatesS', secondsFieldOf(fields.get('gates-s'))),
    ...part('heavyWaitS', secondsFieldOf(fields.get('heavy-wait-s'))),
    ...part('failureClass', classOf(fields.get('class'))),
    ...part('gate', wordOf(fields.get('gate'))),
  };
}

function spanOf(text: string): StepSpan | undefined {
  const at = text.lastIndexOf(':');
  const seconds = countOrNone(text.slice(at + 1));
  return at <= 0 || seconds === undefined ? undefined : { step: text.slice(0, at), seconds };
}

export function traceStepsOf(body: string): readonly StepSpan[] | undefined {
  const line = body.split(/\r?\n/u).find((each) => each.startsWith(STEPS_PREFIX));
  if (line === undefined) return undefined;
  const list = line.slice(STEPS_PREFIX.length).trim();
  if (list === 'none') return [];
  const spans: StepSpan[] = [];
  for (const text of list.split(',')) {
    const span = spanOf(text);
    if (span === undefined) return undefined;
    spans.push(span);
  }
  return spans;
}

export function passesLine(passes: PassesTotals): string {
  const cost = passes.cost === UNKNOWN ? UNKNOWN : passes.cost.toFixed(COST_DECIMALS);
  return `passes: ${String(passes.count)} tokens=${String(passes.tokens)} cost=${cost}`;
}

function totalOf(text: string | undefined): number | 'unknown' | undefined {
  return text === UNKNOWN ? UNKNOWN : countOrNone(text);
}

function costTotalOf(text: string | undefined): number | 'unknown' | undefined {
  if (text === UNKNOWN) return UNKNOWN;
  const value = Number(text);
  return text !== undefined && Number.isFinite(value) ? value : undefined;
}

export function tracePassesOf(body: string): PassesTotals | undefined {
  const line = body.split(/\r?\n/u).find((each) => each.startsWith('passes:'));
  const found = line === undefined ? null : PASSES_PATTERN.exec(line);
  const count = countOrNone(found?.[1]);
  const tokens = totalOf(found?.[2]);
  const cost = costTotalOf(found?.[3]);
  return count === undefined || tokens === undefined || cost === undefined
    ? undefined
    : { count, tokens, cost };
}
