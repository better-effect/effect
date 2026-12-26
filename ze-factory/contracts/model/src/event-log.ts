import { isRecord, isString } from '@better-effect/kernel/guards';
import type { EventName } from './event-names.ts';
import { checkSchema } from './json-schema.ts';
import type { JSONValue } from './model.ts';
import { choice, listOf, orNull, text, whole } from './schema-kit.ts';
import type { Shape } from './schema-kit.ts';

export const EVENT_VERSION = 2;

export interface LoggedEvent {
  readonly at: string;
  readonly v?: number;
  readonly slot?: string;
  readonly runId?: string;
  readonly issue?: number;
  readonly state?: string;
  readonly event: string;
  readonly detail?: Readonly<Record<string, unknown>>;
}

const NUMBER: JSONValue = Object.freeze({ type: 'number' });
const COUNTS: JSONValue = Object.freeze({ type: 'object' });

const ROWS: JSONValue = Object.freeze({ type: 'array' });

function open(shape: Shape, optional: readonly string[] = []): JSONValue {
  return {
    type: 'object',
    required: Object.keys(shape).filter((name) => !optional.includes(name)),
    properties: { ...shape },
  };
}

function timesOf(more: Shape = {}): JSONValue {
  const shape = { ...more, totalMs: NUMBER, steps: COUNTS, from: NUMBER, spans: ROWS };
  return open(shape, ['from', 'spans']);
}

export function eventDetails(): Readonly<Partial<Record<EventName, JSONValue>>> {
  const job = { job: text(), label: text() };
  const group = choice(['long', 'short', 'prepare']);
  const owner = listOf(open({ issue: whole(), hours: whole(), holds: whole() }));
  return {
    'heavy-queued': open({ ...job, kind: text(), group, issue: whole(), ahead: whole() }),
    'heavy-held': open({ ...job, why: text(), load: NUMBER }),
    'heavy-started': open({
      ...job,
      kind: text(),
      group,
      waitMs: NUMBER,
      lane: whole(),
      passed: whole(),
    }),
    'heavy-ended': open({
      ...job,
      kind: text(),
      group,
      waitMs: NUMBER,
      runMs: NUMBER,
      result: choice(['ok', 'failed']),
    }),
    'heavy-dropped': open({ ...job, waitMs: NUMBER }),
    'op-times': timesOf(),
    'tick-times': timesOf({ tick: whole() }),
    'claim-times': timesOf({ claimed: whole() }),
    'start-timing': open({ step: text(), ms: NUMBER, from: NUMBER }, ['from']),
    gauges: open({
      slots: open({ total: whole(), busy: whole(), free: whole(), held: whole() }),
      lanes: COUNTS,
      gh: COUNTS,
      tick: open({ tick: whole(), ms: NUMBER, sinceMs: NUMBER }),
      loop: open({ p50: NUMBER, p99: NUMBER, max: NUMBER, use: NUMBER }),
      children: whole(),
    }),
    'loop-blocked': open({ ms: NUMBER, from: NUMBER, more: whole() }),
    'call-times': open({ from: NUMBER, calls: ROWS, dropped: whole() }),
    'op-counts': open({ ops: whole(), names: whole(), top: ROWS }),
    'otel-started': open({ sample: NUMBER, minSpanMs: NUMBER }),
    'otel-spans': open({
      made: whole(),
      sent: whole(),
      failed: whole(),
      dropped: whole(),
      queued: whole(),
    }),
    'run-started': open({ harness: text(), model: text() }),
    'run-ended': open({
      outcome: text(),
      cause: orNull('string'),
      reason: orNull('string'),
      at: text(),
      state: text(),
      issue: whole(),
    }),
    'pick-empty': open({ lines: whole(), skips: COUNTS, reasons: COUNTS }, ['reasons']),
    'decide-unstaffed': open({
      open: whole(),
      unstaffed: whole(),
      issues: listOf(whole()),
      vendors: COUNTS,
    }),
    'flow-stalled': open(
      {
        minutes: whole(),
        maxRuns: whole(),
        openPrs: whole(),
        limit: whole(),
        issues: whole(),
        reasons: COUNTS,
        rootCount: whole(),
        roots: listOf(open({ issue: whole(), code: text(), holds: whole() })),
        ownerCount: whole(),
        owner,
      },
      ['ownerCount', 'owner'],
    ),
    'owner-waits': open({ ownerCount: whole(), owner }),
    'pr-opened': open({ pull: orNull('integer') }),
    'pr-lines': open({
      openPrs: whole(),
      merged: whole(),
      lines: whole(),
      free: whole(),
      freeIssues: listOf(whole()),
      reasons: COUNTS,
      gaps: whole(),
      gapIssues: listOf(open({ issue: whole(), state: text(), why: text() })),
      noLine: whole(),
      noLinePrs: listOf(whole()),
    }),
    'new-work-started': open(
      {
        issue: whole(),
        state: text(),
        prLines: whole(),
        missed: whole(),
        missedIssues: listOf(whole()),
        unblocks: { type: 'boolean' },
        reasons: COUNTS,
        progress: text(),
        jumped: { type: 'boolean' },
        startedLeft: whole(),
        startedLeftIssues: listOf(whole()),
        startedWaiting: whole(),
        startedReasons: COUNTS,
      },
      [
        'progress',
        'jumped',
        'startedLeft',
        'startedLeftIssues',
        'startedWaiting',
        'startedReasons',
      ],
    ),
    'flow-moving': open({ minutes: whole(), slots: whole() }),
    'unblock-take': open({ issue: whole(), holds: whole() }),
    'unblock-pass': open(
      {
        roots: whole(),
        taken: whole(),
        reasons: COUNTS,
        left: listOf(open({ issue: whole(), why: text() })),
        why: text(),
      },
      ['why'],
    ),
    'gh-calls': open({ calls: whole(), total: whole(), kinds: COUNTS }, ['kinds']),
    'claim-ref': open(
      {
        op: choice(['create', 'delete']),
        by: choice(['git', 'api']),
        ref: text(),
        answer: text(),
        ms: NUMBER,
        why: text(),
      },
      ['why'],
    ),
    'gate-ran': open({
      gate: text(),
      head: text(),
      round: whole(),
      result: text(),
      ms: NUMBER,
      issue: whole(),
    }),
    'ready-made': open({ issue: whole(), state: text(), ms: NUMBER, level: whole() }),
    'ready-adopted': open({
      issue: whole(),
      state: text(),
      savedMs: NUMBER,
      orderMs: NUMBER,
      ageMs: NUMBER,
      level: whole(),
      kept: listOf(text()),
      refreshed: listOf(text()),
    }),
    'ready-missed': open({ issue: whole(), state: text(), orderMs: NUMBER, level: whole() }),
    'ready-stale': open({ issue: whole(), state: text(), why: text(), level: whole() }),
    'ready-dropped': open({ issue: whole(), state: text(), why: text(), level: whole() }),
    'gate-failure-repeated': open({ gate: text(), head: text(), issue: whole() }),
    'generate-failed': open({ command: text(), why: text() }),
    'start-beat': open({ slots: whole() }),
    'stop-asked': open({ kind: text(), by: text(), why: text() }),
    'stop-ended': open({ kind: text(), exit: whole(), ms: orNull('integer'), live: whole() }),
    'self-update-drain': open({ paths: listOf(text()) }),
    'self-update-drain-timeout': open({ minutes: NUMBER, runs: whole() }),
    'cap-drain-timeout': open({ minutes: NUMBER, runs: whole() }),
  };
}

function envelope(): JSONValue {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['at', 'event'],
    properties: {
      at: text(),
      v: whole(),
      slot: text(),
      runId: text(),
      issue: whole(),
      state: text(),
      event: { type: 'string', pattern: '^[a-z][a-z0-9-]*$' },
      detail: { type: 'object' },
    },
  };
}

export function eventProblems(value: unknown): readonly string[] {
  const problems = checkSchema(envelope(), value);
  if (!isRecord(value) || !isString(value['event'])) return problems;
  const timed = isString(value['at']) && Number.isFinite(Date.parse(value['at']));
  const time = timed ? [] : ['#/at: is not a time'];
  const version = value['v'];
  const { event } = value;
  const schemas: Readonly<Record<string, JSONValue | undefined>> = eventDetails();
  const schema = Object.hasOwn(schemas, event) ? schemas[event] : undefined;
  if (version === undefined || schema === undefined) return [...problems, ...time];
  const detail = checkSchema(schema, value['detail']);
  return [...problems, ...time, ...detail.map((line) => `${event} detail ${line}`)];
}

function isWhole(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function numbersOf(value: Readonly<Record<string, unknown>>): Pick<LoggedEvent, 'v' | 'issue'> {
  const { v, issue } = value;
  return {
    ...(isWhole(v) ? { v } : {}),
    ...(isWhole(issue) ? { issue } : {}),
  };
}

function textsOf(
  value: Readonly<Record<string, unknown>>,
): Pick<LoggedEvent, 'slot' | 'runId' | 'state'> {
  const { slot, runId, state } = value;
  return {
    ...(isString(slot) ? { slot } : {}),
    ...(isString(runId) ? { runId } : {}),
    ...(isString(state) ? { state } : {}),
  };
}

export function decodeEvent(value: unknown): LoggedEvent | undefined {
  if (!isRecord(value)) return undefined;
  const { at, event, detail } = value;
  if (!isString(at) || !isString(event) || !Number.isFinite(Date.parse(at))) return undefined;
  return {
    at,
    event,
    ...numbersOf(value),
    ...textsOf(value),
    ...(isRecord(detail) ? { detail } : {}),
  };
}
