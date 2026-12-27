import { createHash } from 'node:crypto';
import {
  expectedMarkerRound,
  expectedVerdictRound,
  newestOfKey,
} from '@better-effect/zf-process-rules';
import type { ResultEffect } from '@better-effect/zf-model';
import type { CheckFacts, MarkerKey, MarkerWord, ReviewStage } from './effect-checks.ts';
import { markerKeyNamed } from './effect-gather.ts';

export interface Replacement {
  readonly field: string;
  readonly was: string | undefined;
  readonly now: string;
}
export interface Normalized {
  readonly body: string;
  readonly replaced: readonly Replacement[];
}

type Wants = Readonly<Record<string, string | undefined>>;
interface LineSpec {
  readonly word: string;
  readonly not?: Readonly<RegExp>;
  readonly order: readonly string[];
  readonly wants: Wants;
}
interface Span {
  readonly start: number;
  readonly end: number;
  readonly value: string;
}
interface Edit {
  readonly text: string;
  readonly replaced: readonly Replacement[];
}

const READY_ORDER: readonly string[] = Object.freeze(['round', 'worker', 'model', 'sha']);
const VERDICT_ORDER: readonly string[] = Object.freeze([
  'stage',
  'round',
  'reviewer',
  'model',
  'author-model',
  'independence',
  'sha',
]);
const ROUND_LINE: Readonly<RegExp> = Object.freeze(/^\s*ROUND\s*:/iu);

function spanOf(line: string, name: string): Span | undefined {
  const limit = line.indexOf(': ');
  for (const found of line.matchAll(/\S+/gu)) {
    if (limit >= 0 && found.index > limit) return undefined;
    if (found[0].startsWith(`${name}=`)) {
      return {
        start: found.index,
        end: found.index + found[0].length,
        value: found[0].slice(name.length + 1),
      };
    }
  }
  return undefined;
}

function insertAt(text: string, anchor: number, order: readonly string[], name: string): number {
  const before = order.slice(0, order.indexOf(name)).toReversed();
  for (const earlier of before) {
    const span = spanOf(text, earlier);
    if (span !== undefined) return span.end;
  }
  return anchor;
}

function putField(
  text: string,
  anchor: number,
  order: readonly string[],
  field: string,
  now: string,
): Edit {
  const span = spanOf(text, field);
  if (span !== undefined) {
    return span.value === now
      ? { text, replaced: [] }
      : {
          text: `${text.slice(0, span.start)}${field}=${now}${text.slice(span.end)}`,
          replaced: [{ field, was: span.value, now }],
        };
  }
  const at = insertAt(text, anchor, order, field);
  const piece = at === 0 && text !== '' ? `${field}=${now} ` : ` ${field}=${now}`;
  return {
    text: `${text.slice(0, at)}${piece}${text.slice(at)}`,
    replaced: [{ field, was: undefined, now }],
  };
}

function setFields(line: string, anchor: number, order: readonly string[], wants: Wants): Edit {
  let text = line;
  const replaced: Replacement[] = [];
  for (const field of order) {
    const now = wants[field];
    if (now === undefined) continue;
    const edit = putField(text, anchor, order, field, now);
    text = edit.text;
    replaced.push(...edit.replaced);
  }
  return { text, replaced };
}

export interface NormalizeCtx {
  readonly pushBefore: boolean;
  readonly headLater: boolean;
}
interface Ask extends NormalizeCtx {
  readonly f: CheckFacts;
  readonly line: string;
}
type SpecOf = (ask: Ask) => LineSpec;

function roundOf(f: CheckFacts, word: MarkerWord): string {
  return String(expectedMarkerRound(f.markers, word));
}

const OPEN_SHAS: readonly string[] = Object.freeze(['', 'none']);

function shaOf({ f, pushBefore, headLater, line }: Ask): string | undefined {
  const own = spanOf(line, 'sha')?.value;
  if (!pushBefore && own !== undefined && !OPEN_SHAS.includes(own)) return undefined;
  const head = f.pushedHead ?? f.remoteHead;
  return head ?? (headLater ? (own ?? 'none') : undefined);
}

function acceptedShaOf(ask: Ask): string | undefined {
  const own = spanOf(ask.line, 'sha')?.value;
  return own !== undefined && ask.f.runCommits.includes(own) ? undefined : shaOf(ask);
}

function readySpec(word: MarkerWord): SpecOf {
  return (ask) => ({
    word,
    order: READY_ORDER,
    wants: {
      round: roundOf(ask.f, word),
      worker: ask.f.agentId,
      model: ask.f.model,
      sha: shaOf(ask),
    },
  });
}

function answerWants(f: CheckFacts): Wants {
  return {
    round: newestOfKey(f.markers, 'dispute')?.fields.get('round'),
    worker: f.agentId,
    model: f.model,
  };
}

const SPECS: Readonly<Partial<Record<MarkerKey, SpecOf>>> = Object.freeze({
  'plan-ready': ({ f }) => ({
    word: 'PLAN READY',
    order: ['round', 'planner', 'model'],
    wants: { round: roundOf(f, 'PLAN READY'), planner: f.agentId, model: f.model },
  }),
  'tests-ready': (ask) => readySpec('RED READY')(ask),
  'implementation-ready': (ask) => readySpec('GREEN READY')(ask),
  dispute: ({ f }) => ({
    word: 'DISPUTE',
    not: /^DISPUTE (?:ACCEPTED|REJECTED)(?: |$)/u,
    order: ['round', 'worker', 'model'],
    wants: { round: roundOf(f, 'DISPUTE'), worker: f.agentId, model: f.model },
  }),
  'dispute-accepted': (ask) => ({
    word: 'DISPUTE ACCEPTED',
    order: READY_ORDER,
    wants: { ...answerWants(ask.f), sha: acceptedShaOf(ask) },
  }),
  'dispute-rejected': ({ f }) => ({
    word: 'DISPUTE REJECTED',
    order: ['round', 'worker', 'model'],
    wants: answerWants(f),
  }),
  pick: ({ f }) => ({
    word: 'PICK',
    order: ['option', 'vendor', 'model', 'run', 'order', 'confidence'],
    wants: { vendor: f.vendor, model: f.model, run: f.runId },
  }),
});

function isWord(line: string, spec: LineSpec): boolean {
  const named = line === spec.word || line.startsWith(`${spec.word} `);
  return named && !(spec.not?.test(line) ?? false);
}

function lineOf(text: string): string[] {
  return text.split(/\r?\n/u);
}

function joined(body: string, lines: readonly string[]): string {
  return lines.join(body.includes('\r\n') ? '\r\n' : '\n');
}

function normalizeFirstLine(
  key: MarkerKey,
  body: string,
  f: CheckFacts,
  ctx: NormalizeCtx,
): Normalized {
  const lines = lineOf(body);
  const first = (lines[0] ?? '').trimEnd();
  const spec = SPECS[key]?.({ f, ...ctx, line: first });
  if (spec === undefined || !isWord(first, spec)) return { body, replaced: [] };
  const edit = setFields(first, spec.word.length, spec.order, spec.wants);
  return edit.replaced.length === 0
    ? { body, replaced: [] }
    : { body: joined(body, [edit.text, ...lines.slice(1)]), replaced: edit.replaced };
}

function roundLineEdit(lines: string[], round: string): readonly Replacement[] {
  const current = lines[1];
  const line = `ROUND: ${round}`;
  if (current !== undefined && ROUND_LINE.test(current)) {
    if (current.trim() === line) return [];
    lines[1] = line;
    return [{ field: 'ROUND', was: current.trim(), now: round }];
  }
  lines.splice(1, 0, line);
  return [{ field: 'ROUND', was: undefined, now: round }];
}

function verdictFieldsEdit(lines: string[], f: CheckFacts, round: string): readonly Replacement[] {
  const line = lines[2];
  const named = VERDICT_ORDER.some(
    (name) => line !== undefined && spanOf(line, name) !== undefined,
  );
  if (line === undefined || !named) lines.splice(2, 0, '');
  const edit = setFields(lines[2] ?? '', 0, VERDICT_ORDER, {
    stage: f.state,
    round,
    reviewer: f.agentId,
    model: f.model,
    'author-model': f.authorModel,
    independence: f.independence ?? undefined,
  });
  lines[2] = edit.text.trim();
  return edit.replaced;
}

function isReviewStage(state: CheckFacts['state']): state is ReviewStage {
  return state === 'plan-review' || state === 'red-review' || state === 'code-review';
}

function normalizeVerdict(body: string, f: CheckFacts): Normalized {
  if (!isReviewStage(f.state)) return { body, replaced: [] };
  const round = String(expectedVerdictRound(f.markers, f.state));
  const lines = lineOf(body);
  const replaced = [...roundLineEdit(lines, round), ...verdictFieldsEdit(lines, f, round)];
  return replaced.length === 0 ? { body, replaced } : { body: joined(body, lines), replaced };
}

export function normalizeBody(
  key: MarkerKey | 'none',
  body: string,
  f: CheckFacts,
  ctx: NormalizeCtx,
): Normalized {
  if (key === 'none') return { body, replaced: [] };
  if (key === 'verdict-approved' || key === 'verdict-changes-requested') {
    return normalizeVerdict(body, f);
  }
  return normalizeFirstLine(key, body, f, ctx);
}

export function replacedLines(replaced: readonly Replacement[]): readonly string[] {
  return replaced.map((item) => `${item.field}: ${item.was ?? 'missing'} -> ${item.now}`);
}

const HEAD_WORD = '<head>';
const HEAD_ELEMENT: Readonly<RegExp> = Object.freeze(
  /<\/head>|<head>`?\s+(?:element|section|tag)\b/iu,
);

function withHead(body: string, f: CheckFacts, ctx: NormalizeCtx): Normalized {
  const head = f.pushedHead ?? f.remoteHead;
  const open = ctx.pushBefore && !ctx.headLater && body.includes(HEAD_WORD);
  return !open || head === undefined || HEAD_ELEMENT.test(body)
    ? { body, replaced: [] }
    : {
        body: body.replaceAll(HEAD_WORD, head),
        replaced: [{ field: 'head', was: HEAD_WORD, now: head }],
      };
}

export function normalizeEffectBody(
  effect: ResultEffect,
  body: string,
  f: CheckFacts,
  ctx: NormalizeCtx,
): Normalized {
  if (effect.kind !== 'comment' && effect.kind !== 'reply-thread') return { body, replaced: [] };
  const named = withHead(body, f, ctx);
  if (effect.kind === 'reply-thread') return named;
  const key = effect.marker === 'none' ? 'none' : markerKeyNamed(effect.marker);
  if (key === undefined) return named;
  const line = normalizeBody(key, named.body, f, ctx);
  return { body: line.body, replaced: [...named.replaced, ...line.replaced] };
}

export function bodySigOf(body: string): string {
  return createHash('sha256').update(body).digest('hex');
}

const STATUS_TEXT: Readonly<RegExp> = Object.freeze(
  /^(APPROVED|NOT READY|CHANGES REQUESTED) round (\d+) by (\S+)$/u,
);

export interface NormalizedEffect {
  readonly effect: ResultEffect;
  readonly replaced: readonly Replacement[];
}

const WORD_OF_STATE: Readonly<Record<string, string>> = Object.freeze({
  success: 'APPROVED',
  pending: 'NOT READY',
  failure: 'CHANGES REQUESTED',
});

export function normalizeStatus(
  effect: ResultEffect,
  f: CheckFacts,
  round: number | undefined,
): NormalizedEffect {
  if (effect.kind !== 'verdict-status' || round === undefined) return { effect, replaced: [] };
  const found = STATUS_TEXT.exec(effect.description);
  const word = found?.[1] ?? WORD_OF_STATE[effect.state] ?? '';
  const description = `${word} round ${String(round)} by ${f.model}`;
  if (description === effect.description) return { effect, replaced: [] };
  const replaced: Replacement[] =
    found === null
      ? [{ field: 'description', was: effect.description, now: description }]
      : [
          ...(found[2] === String(round)
            ? []
            : [{ field: 'round', was: found[2], now: String(round) }]),
          ...(found[3] === f.model ? [] : [{ field: 'model', was: found[3], now: f.model }]),
        ];
  return { effect: { ...effect, description }, replaced };
}
