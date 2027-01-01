import { isRecord, isString, isArray } from '@better-effect/kernel/guards';
import type { OpenQuestion, ModelFacts } from './model-facts.ts';
export interface Quorum {
  readonly u: string;
  readonly id: number;
  readonly at: number;
  readonly needsPerson: boolean;
}
interface Attempt {
  readonly hash: string;
  readonly count: number;
}
type Dictionary<T> = Readonly<Record<string, T>>;
export interface Sent {
  readonly runId: string;
  readonly startedAt: number;
  readonly endsAt: number;
  readonly items: Dictionary<string>;
}
export interface ModelStore {
  readonly sent?: Sent;
  readonly read?: Dictionary<string>;
  readonly tries?: Dictionary<Attempt>;
  readonly stuck?: Dictionary<string>;
  readonly quorum?: Dictionary<Quorum>;
}
function openOf(raw: unknown): readonly OpenQuestion[] {
  if (!isRecord(raw)) return [];
  const { id, at, never, wasEnded, isOwn } = raw;
  if (!isString(id) || !/^\d+$/u.test(id) || !isString(at) || !Number.isFinite(Date.parse(at)))
    return [];
  if (never !== null && !isString(never)) return [];
  const off = typeof raw['off'] === 'number' ? raw['off'] : 0;
  return [{ id, at, never, off, wasEnded: wasEnded !== false, isOwn: isOwn !== false }];
}
export function modelOf(raw: unknown): { readonly model?: ModelFacts } {
  if (!isRecord(raw)) return {};
  const { questions, hasAsk, needsPerson } = raw;
  if (!isArray(questions)) return {};
  const parsed = questions.flatMap(openOf);
  const broken = questions.length !== parsed.length;
  return {
    model: {
      questions: broken ? [] : parsed,
      hasAsk: broken || hasAsk !== false,
      needsPerson: broken || needsPerson !== false,
    },
  };
}
function quorumOf(raw: unknown): Quorum | undefined {
  if (!isRecord(raw)) return undefined;
  const { u, id, at, needsPerson } = raw;
  if (!isString(u) || typeof id !== 'number' || typeof at !== 'number' || !Number.isFinite(at))
    return undefined;
  return { u, id, at, needsPerson: needsPerson !== false };
}
function attemptOf(raw: unknown): Attempt | undefined {
  if (!isRecord(raw)) return undefined;
  const { hash, count } = raw;
  if (!isString(hash) || typeof count !== 'number' || !Number.isSafeInteger(count) || count <= 0)
    return undefined;
  return { hash, count };
}
function dictionary<T>(raw: unknown, decode: (value: unknown) => T | undefined): Dictionary<T> {
  const result: Record<string, T> = {};
  if (!isRecord(raw)) return result;
  for (const [key, value] of Object.entries(raw)) {
    if (
      !/^(?:(?:open-question|no-question|enforcement|quorum|cause|own):)?\d+(?::Q\d+)?$/u.test(key)
    )
      continue;
    const entry = decode(value);
    if (entry !== undefined) result[key] = entry;
  }
  return result;
}
const textOf = (raw: unknown): string | undefined => (isString(raw) ? raw : undefined);
function sentOf(raw: unknown): Pick<ModelStore, 'sent'> {
  if (!isRecord(raw)) return {};
  const { runId, startedAt, endsAt, items } = raw;
  if (!isString(runId) || typeof startedAt !== 'number' || typeof endsAt !== 'number') return {};
  return { sent: { runId, startedAt, endsAt, items: dictionary(items, textOf) } };
}
export function modelStoreOf(raw: Record<string, unknown>): ModelStore {
  return {
    ...sentOf(raw['sent']),
    ...(raw['read'] === undefined ? {} : { read: dictionary(raw['read'], textOf) }),
    ...(raw['stuck'] === undefined ? {} : { stuck: dictionary(raw['stuck'], textOf) }),
    ...(raw['tries'] === undefined ? {} : { tries: dictionary(raw['tries'], attemptOf) }),
    ...(raw['quorum'] === undefined ? {} : { quorum: dictionary(raw['quorum'], quorumOf) }),
  };
}
