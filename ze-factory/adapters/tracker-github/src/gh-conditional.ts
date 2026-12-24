import type { ExecOutput } from '@better-effect/zf-ports';
import { answerOf, etagOf, rateOf } from './gh-answer.ts';
import type { GhAnswer, GhRate } from './gh-answer.ts';
import { apiCallOf } from './gh-kind.ts';
import type { EtagMemory, Kept } from './etag-memory.ts';

const NOT_MODIFIED = 304;
const FINE = 200;
const KEY_JOIN = '\n';
const WRITE_ITEM: Readonly<RegExp> = Object.freeze(/\/(?:issues|pulls)\/(\d+)(?:\/|\?|$)/u);
const ITEM_COMMANDS: ReadonlySet<string> = new Set(['issue', 'pr']);
const NUMBER: Readonly<RegExp> = Object.freeze(/^\d+$/u);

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
}

export type Settled =
  | { readonly kind: 'hit'; readonly body: string; readonly rate: GhRate | undefined }
  | { readonly kind: 'answer'; readonly output: ExecOutput; readonly rate: GhRate | undefined };

function includable(args: readonly string[], shape: ReadShape): boolean | undefined {
  if (shape.write) return undefined;
  const call = apiCallOf(args);
  if (call === undefined || call.method !== 'GET' || call.path === 'graphql') return undefined;
  if (call.paged && shape.pageRows === undefined) return undefined;
  return call.paged;
}

export function prepare(
  args: readonly string[],
  shape: ReadShape,
  memory: EtagMemory | undefined,
): Prepared {
  const paged = memory === undefined ? undefined : includable(args, shape);
  if (memory === undefined || paged === undefined) {
    return { args, key: undefined, kept: undefined, paged: false, pageRows: undefined };
  }
  const key = args.join(KEY_JOIN);
  const kept = memory.get(key);
  const header = kept === undefined ? [] : ['-H', `If-None-Match: ${kept.etag}`];
  return {
    args: ['api', '-i', ...header, ...args.slice(1)],
    key,
    kept,
    paged,
    pageRows: shape.pageRows,
  };
}

function fewRows(body: string, pageRows: number | undefined): boolean {
  if (pageRows === undefined) return true;
  return body.split('\n').filter((line) => line.trim() !== '').length < pageRows;
}

function kept(prepared: Prepared, answer: GhAnswer, output: ExecOutput): Kept | undefined {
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

export function settleAnswer(
  prepared: Prepared,
  output: ExecOutput,
  memory: EtagMemory | undefined,
): Settled {
  const { key } = prepared;
  const answer = key === undefined ? undefined : answerOf(output.stdout, prepared.paged);
  if (key === undefined || memory === undefined || answer === undefined) {
    return { kind: 'answer', output, rate: undefined };
  }
  const rate = rateOfLast(answer);
  if (answer.heads[0]?.status === NOT_MODIFIED && prepared.kept !== undefined) {
    return { kind: 'hit', body: prepared.kept.body, rate };
  }
  const fresh = kept(prepared, answer, output);
  if (fresh === undefined) memory.forget(key);
  else memory.keep(key, fresh);
  return { kind: 'answer', output: { ...output, stdout: answer.body }, rate };
}

export function writtenItem(args: readonly string[]): number | undefined {
  const call = apiCallOf(args);
  if (call !== undefined) {
    const found = WRITE_ITEM.exec(call.path)?.[1];
    return found === undefined ? undefined : Number(found);
  }
  const [command = '', , target = ''] = args;
  return ITEM_COMMANDS.has(command) && NUMBER.test(target) ? Number(target) : undefined;
}
