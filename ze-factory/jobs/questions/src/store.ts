import { modelStoreOf, modelOf } from './model-store.ts';
import type { ModelStore } from './model-store.ts';
import type { ModelFacts } from './model-facts.ts';
import { idleStoreOf } from './idle-store.ts';
import type { IdleStore } from './idle-store.ts';
import type { MissingPart } from './decisions.ts';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import type { NamedQuestion } from '@better-effect/zf-process-rules';
import { QUEUE_PARTS } from './queue-body.ts';
import type { QueuePart } from './queue-body.ts';
export interface ReplyLink {
  readonly at: string;
  readonly url: string;
}
export interface SettledLink extends ReplyLink {
  readonly question: string;
  readonly rule: string;
  readonly issue: number;
  readonly title: string;
}
export interface Replies {
  readonly settled: readonly SettledLink[];
  readonly answered?: ReplyLink;
  readonly unknown?: boolean;
}
export interface KeptFacts {
  readonly replies?: Replies;
  readonly model?: ModelFacts;
  readonly cause?: string;
  readonly part: QueuePart;
  readonly said: string;
  readonly more: readonly string[];
  readonly title: string;
  readonly sha: string | undefined;
  readonly again: 'never' | 'free' | 'right' | number;
  readonly waitsFor?: NamedQuestion;
}
export interface KeptWait {
  readonly u: string;
  readonly facts: KeptFacts;
}
export interface KeptDecision {
  readonly u: string;
  readonly answeredAt?: string;
  readonly missing: MissingPart;
}
export interface QuestionsStore extends ModelStore {
  readonly reportDay?: string;
  readonly freed?: readonly SettledLink[];
  readonly idle?: IdleStore;
  readonly decisions?: Readonly<Record<string, KeptDecision>>;
  readonly closing?: readonly number[];
  readonly closed?: readonly number[];
  readonly version: 1;
  readonly waits: Readonly<Record<string, KeptWait>>;
}
function againOf(value: unknown): KeptFacts['again'] | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return (['never', 'free', 'right'] as const).find((word) => word === value);
}
function namedOf(value: unknown): Pick<KeptFacts, 'waitsFor'> {
  if (!isRecord(value)) return {};
  const { id, issue } = value;
  return isString(id) && isString(issue) ? { waitsFor: { id, issue } } : {};
}
function causeKey(raw: unknown): Pick<KeptFacts, 'cause'> {
  return isString(raw) && /^[a-z0-9]+(?:-[a-z0-9]+){0,5}$/u.test(raw) && raw.length <= 60
    ? { cause: raw }
    : {};
}
function factsOf(value: Record<string, unknown>): KeptFacts | undefined {
  const { title, said, more, sha, again, waitsFor } = value;
  const part = QUEUE_PARTS.find((p) => p === value['part']);
  const next = againOf(again);
  if (
    part === undefined ||
    next === undefined ||
    !isString(title) ||
    !isString(said) ||
    !isArray(more) ||
    !more.every(isString)
  )
    return undefined;
  return {
    title,
    said,
    more,
    part,
    again: next,
    sha: isString(sha) ? sha : undefined,
    ...namedOf(waitsFor),
    ...repliesIn(value['replies']),
    ...modelOf(value['model']),
    ...causeKey(value['cause']),
  };
}
function idsOf(value: unknown): readonly number[] {
  if (!isArray(value)) return [];
  return [
    ...new Set(
      value.filter(
        (id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0,
      ),
    ),
  ];
}
function decisionFacts(value: unknown): Readonly<Record<string, KeptDecision>> {
  const result: Record<string, KeptDecision> = {};
  if (!isRecord(value)) return result;
  for (const [key, fact] of Object.entries(value)) {
    if (!isRecord(fact) || !isString(fact['u']) || !/^\d+$/u.test(key)) continue;
    const missing = (['reopened', 'answer', 'record', 'enforcement', 'later-word'] as const).find(
      (word) => word === fact['missing'],
    );
    if (missing !== undefined)
      result[key] = {
        u: fact['u'],
        missing,
        ...(isString(fact['answeredAt']) ? { answeredAt: fact['answeredAt'] } : {}),
      };
  }
  return result;
}
function waitsOf(value: unknown): Readonly<Record<string, KeptWait>> {
  const waits: Record<string, KeptWait> = {};
  if (isRecord(value) && value['version'] === 1 && isRecord(value['waits'])) {
    for (const [key, entry] of Object.entries(value['waits'])) {
      if (!isRecord(entry) || !isString(entry['u']) || !isRecord(entry['facts'])) continue;
      const facts = factsOf(entry['facts']);
      if (facts?.replies !== undefined) waits[key] = { u: entry['u'], facts };
    }
  }
  return waits;
}
export function storeOf(value: unknown): QuestionsStore {
  const waits = waitsOf(value);
  if (!isRecord(value) || value['version'] !== 1) return { version: 1, waits };
  return {
    version: 1,
    waits,
    ...modelStoreOf(value),
    ...reportStore(value),
    ...(value['idle'] === undefined ? {} : { idle: idleStoreOf(value) }),
    ...(value['decisions'] === undefined ? {} : { decisions: decisionFacts(value['decisions']) }),
    ...(value['closed'] === undefined ? {} : { closed: idsOf(value['closed']) }),
    ...(value['closing'] === undefined ? {} : { closing: idsOf(value['closing']) }),
  };
}
function linkOf(value: unknown): ReplyLink | undefined {
  if (!isRecord(value)) return undefined;
  const { at, url } = value;
  if (
    !isString(at) ||
    !Number.isFinite(Date.parse(at)) ||
    !isString(url) ||
    !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+#issuecomment-\d+$/u.test(url)
  )
    return undefined;
  return { at, url };
}
function settledOf(value: unknown): SettledLink[] {
  if (!isArray(value)) return [];
  return value.flatMap((v): SettledLink[] => {
    const link = linkOf(v);
    if (!link || !isRecord(v)) return [];
    const { question, rule, title, issue } = v;
    if (
      !isString(question) ||
      !/^\d+$/u.test(question) ||
      !isString(rule) ||
      !isString(title) ||
      typeof issue !== 'number' ||
      !Number.isSafeInteger(issue)
    )
      return [];
    return [{ ...link, question, rule, title, issue }];
  });
}
function repliesIn(value: unknown): Pick<KeptFacts, 'replies'> {
  if (!isRecord(value) || !isArray(value['settled'])) return {};
  const settled = settledOf(value['settled']);
  const answered = linkOf(value['answered']);
  if (settled.length !== value['settled'].length || (!answered && value['answered'] !== undefined))
    return {};
  return {
    replies: {
      settled,
      ...(answered ? { answered } : {}),
      ...(value['unknown'] === true ? { unknown: true } : {}),
    },
  };
}
function reportStore(value: Record<string, unknown>): Pick<QuestionsStore, 'reportDay' | 'freed'> {
  const day = value['reportDay'];
  return {
    ...(isString(day) && /^\d{4}-\d{2}-\d{2}$/u.test(day) ? { reportDay: day } : {}),
    ...(isArray(value['freed']) ? { freed: settledOf(value['freed']).slice(0, 50) } : {}),
  };
}
