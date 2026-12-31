import { isBoolean, isNumber, isString } from '@better-effect/kernel/guards';
import { WORK_STATE_NAMES } from './constants.ts';
import { isRunID } from './model.ts';

export const OUTCOME_COLUMNS: readonly string[] = Object.freeze([
  'handed-off',
  'no-turn',
  'completed',
  'failed',
  'blocked',
  'stopped',
]);

const NUMBERS = Object.freeze([
  'issue',
  'lane',
  'ahead',
  'rounds',
  'gate.rounds',
  'restart',
  'tick',
  'slots.busy',
  'slots.free',
  'loop.lag_ms',
  'children',
  'heavy.waiting',
] as const);
const WORDS = Object.freeze([
  'slot',
  'run.id',
  'state',
  'harness',
  'model',
  'gate',
  'group',
  'kind',
  'program',
  'status',
  'outcome',
  'error.type',
] as const);

type NumberName = (typeof NUMBERS)[number];
type WordName = (typeof WORDS)[number];
export type SpanValue = string | number | boolean;
export type SpanAttributes = Readonly<Record<string, SpanValue>>;
export type RawAttributes = Partial<Readonly<Record<NumberName | WordName | 'approx', unknown>>>;

const NAME_MAX = 48;
const WORD: Readonly<RegExp> = Object.freeze(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u);
const PLAIN: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9]+(?:[-./:][A-Za-z0-9]+)*$/u);
const ERROR_NAME: Readonly<RegExp> = Object.freeze(/^(?:defect|[A-Z][A-Za-z]{2,47})$/u);
const STEP: Readonly<RegExp> = Object.freeze(/^[a-z][a-z-]*(?::[a-z][a-z-]*)*$/u);
const EFFECT_INDEX: Readonly<RegExp> = Object.freeze(/:\d+(?=:)/u);
const GATE_LOG: Readonly<RegExp> = Object.freeze(/^gate-\d+-([a-z]+(?:-[a-z]+)*)(?:-\d+)*\.log$/u);
const OTHER_PROGRAM = 'other';
const PROGRAMS: readonly (readonly [string, Readonly<RegExp>])[] = Object.freeze([
  Object.freeze(['gate', GATE_LOG] as const),
  Object.freeze(['pnpm nx', Object.freeze(/^pnpm (?:exec )?nx(?: |$)/u)] as const),
  Object.freeze(['pnpm install', Object.freeze(/^pnpm install(?: |$)/u)] as const),
  Object.freeze(['pnpm run', Object.freeze(/^pnpm run(?: |$)/u)] as const),
  Object.freeze(['pnpm', Object.freeze(/^pnpm(?: |$)/u)] as const),
  Object.freeze(['node rstest', Object.freeze(/^node \S*\/@rstest\/co/u)] as const),
  Object.freeze(['node', Object.freeze(/^node(?: |$)/u)] as const),
  Object.freeze(['git', Object.freeze(/^git(?: |$)/u)] as const),
]);

function isWord(text: string): boolean {
  return text.length <= NAME_MAX && WORD.test(text);
}

function isPlain(text: string): boolean {
  return text.length <= NAME_MAX && PLAIN.test(text);
}

const CHECKS: Readonly<Record<WordName, (text: string) => boolean>> = Object.freeze({
  slot: isPlain,
  'run.id': isRunID,
  state: (text) => text === 'job' || WORK_STATE_NAMES.some((name) => name === text),
  harness: isWord,
  model: isPlain,
  gate: isWord,
  group: isWord,
  kind: isWord,
  program: (text) => text === OTHER_PROGRAM || PROGRAMS.some(([name]) => name === text),
  status: isWord,
  outcome: (text) => text === 'other' || OUTCOME_COLUMNS.includes(text),
  'error.type': (text) => ERROR_NAME.test(text),
});

export function attributesOfSpan(raw: RawAttributes): SpanAttributes {
  const kept: Record<string, SpanValue> = {};
  for (const name of NUMBERS) {
    const value = raw[name];
    if (isNumber(value) && Number.isFinite(value)) kept[name] = value;
  }
  for (const name of WORDS) {
    const value = raw[name];
    if (isString(value) && CHECKS[name](value)) kept[name] = value;
  }
  const { approx } = raw;
  if (isBoolean(approx)) kept['approx'] = approx;
  return kept;
}

export function wordOr(value: string | undefined, other: string): string {
  return value !== undefined && isWord(value) ? value : other;
}

export function stepNameOf(step: string): string | undefined {
  const name = step.replace(EFFECT_INDEX, '');
  return name.length <= NAME_MAX && STEP.test(name) ? name : undefined;
}

export function gateOfLabel(label: string | undefined): string | undefined {
  return label === undefined ? undefined : GATE_LOG.exec(label)?.[1];
}

export function programOfLabel(label: string | undefined): string {
  if (label === undefined) return OTHER_PROGRAM;
  return PROGRAMS.find(([, pattern]) => pattern.test(label))?.[0] ?? OTHER_PROGRAM;
}
