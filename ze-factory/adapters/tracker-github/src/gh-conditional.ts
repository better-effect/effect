import type { ExecOutput } from '@better-effect/zf-ports';
import { answerOf, etagOf, rateOf, retryAfterOf } from './gh-answer.ts';
import type { GhAnswer, GhRate } from './gh-answer.ts';
import { apiCallOf } from './gh-kind.ts';
import type { EtagMemory, Kept } from './etag-memory.ts';

const NOT_MODIFIED = 304;
const FINE = 200;
const KEY_JOIN = '\n';
const GRAPHQL_PATH = 'graphql';
const INCLUDE_WORDS = Object.freeze(['api', '-i'] as const);

export interface ReadShape {
  readonly write: boolean;
  readonly pageRows?: number;
}

export interface Prepared {
  readonly args: readonly string[];
  readonly key: string | undefined;
  readonly kept: Kept | undefined;
  readonly paged: boolean;
  readonly pageRows: number | undefined;
  readonly headed: boolean;
}

export type Settled =
  | { readonly kind: 'hit'; readonly body: string; readonly rate: GhRate | undefined }
  | {
      readonly kind: 'answer';
      readonly output: ExecOutput;
      readonly rate: GhRate | undefined;
      readonly retryAfterMs: number | undefined;
    };

function includable(args: readonly string[], shape: ReadShape): boolean | undefined {
  if (shape.write) return undefined;
  const call = apiCallOf(args);
  if (call?.method !== 'GET' || call.path === GRAPHQL_PATH) return undefined;
  if (call.paged && shape.pageRows === undefined) return undefined;
  return call.paged;
}

function headedPlain(args: readonly string[], write: boolean): boolean {
  const call = apiCallOf(args);
  if (call === undefined || call.paged) return false;
  return call.path === GRAPHQL_PATH || write;
}

function plain(args: readonly string[], headed: boolean): Prepared {
  return {
    args: headed ? [...INCLUDE_WORDS, ...args.slice(1)] : args,
    key: undefined,
    kept: undefined,
    paged: false,
    pageRows: undefined,
    headed,
  };
}

export function prepare(
  args: readonly string[],
  shape: ReadShape,
  memory: EtagMemory | undefined,
): Prepared {
  if (memory === undefined) return plain(args, false);
  const paged = includable(args, shape);
  if (paged === undefined) return plain(args, headedPlain(args, shape.write));
  const key = args.join(KEY_JOIN);
  const found = memory.get(key);
  const header = found === undefined ? [] : ['-H', `If-None-Match: ${found.etag}`];
  return {
    args: [...INCLUDE_WORDS, ...header, ...args.slice(1)],
    key,
    kept: found,
    paged,
    pageRows: shape.pageRows,
    headed: true,
  };
}

function fewRows(body: string, pageRows: number | undefined): boolean {
  if (pageRows === undefined) return true;
  return body.split('\n').filter((line) => line.trim() !== '').length < pageRows;
}

function keptOf(prepared: Prepared, answer: GhAnswer, output: ExecOutput): Kept | undefined {
  const [first] = answer.heads;
  if (answer.heads.length !== 1 || first?.status !== FINE || output.code !== 0) return undefined;
  const etag = etagOf(first);
  if (etag === undefined || !fewRows(answer.body, prepared.pageRows)) return undefined;
  return { etag, body: answer.body };
}

function rateOfLast(answer: GhAnswer): GhRate | undefined {
  const last = answer.heads.at(-1);
  return last === undefined ? undefined : rateOf(last);
}

function bodyOf(output: ExecOutput, answer: GhAnswer): Settled {
  const last = answer.heads.at(-1);
  return {
    kind: 'answer',
    output: { ...output, stdout: answer.body },
    rate: rateOfLast(answer),
    retryAfterMs: last === undefined ? undefined : retryAfterOf(last),
  };
}

export function settleAnswer(
  prepared: Prepared,
  output: ExecOutput,
  memory: EtagMemory | undefined,
): Settled {
  const { key } = prepared;
  const answer = prepared.headed ? answerOf(output.stdout, prepared.paged) : undefined;
  if (answer === undefined) {
    return { kind: 'answer', output, rate: undefined, retryAfterMs: undefined };
  }
  if (key === undefined || memory === undefined) return bodyOf(output, answer);
  if (answer.heads[0]?.status === NOT_MODIFIED && prepared.kept !== undefined) {
    return { kind: 'hit', body: prepared.kept.body, rate: rateOfLast(answer) };
  }
  const fresh = keptOf(prepared, answer, output);
  if (fresh === undefined) memory.forget(key);
  else memory.keep(key, fresh);
  return bodyOf(output, answer);
}
