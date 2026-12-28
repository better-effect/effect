import { NamedError, err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { isRecord, isString } from '@better-effect/kernel/guards';
import {
  GITHUB_API_ORIGIN,
  REPOSITORY_PATTERN,
} from '@better-effect/tools-queue-verdict/queue-verdict';
import { Parser } from 'commonmark';
import type { NodeType } from 'commonmark';
import { parseJson } from '@better-effect/tools-io';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';

export const COMMENT_PAGE_SIZE = 100;
export const MAX_COMMENT_PAGES = 20;
export const TRUSTED_ASSOCIATIONS: readonly string[] = ['MEMBER', 'OWNER'];

const RED_FILES_BLOCK = /<!--\s*red-files\b([\s\S]*?)-->/u;
const NO_RED_FILES = /(?:^|[.!?][ \t]+)RED files: none(?:\.(?=\s|$)|[ \t]*$)/mu;
const MASKED_BLOCKS: ReadonlySet<NodeType> = new Set([
  'block_quote',
  'code_block',
  'heading',
  'html_block',
  'paragraph',
]);
const ESCAPE = /\\[!-/:-@[-`{-~]/u;
const HTML_COMMENT = /(?<comment><!--[\s\S]*?-->)/u;
const HTML_TAG =
  /<(?<closing>\/?)(?<element>[A-Za-z][A-Za-z0-9-]*)(?:\s+[^\s"'=<>`/]+(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>/u;
const CODE_SPAN = /(?<span>(?<ticks>`+)(?!`)[\s\S]*?(?<!`)\k<ticks>(?!`))|`+/u;
const QUOTE_LINE = /(?<quoteLine>^[ \t]*>)/u;
const QUOTE_CHARACTER = /(?<mark>["'“”‘’])/u;
const INLINE_TOKEN = new RegExp(
  [ESCAPE, HTML_COMMENT, HTML_TAG, CODE_SPAN, QUOTE_LINE, QUOTE_CHARACTER]
    .map((pattern) => pattern.source)
    .join('|'),
  'gmu',
);
const QUOTATION_ELEMENTS: ReadonlySet<string> = new Set(['blockquote', 'code', 'pre', 'q']);
const OPENING_MARKS: ReadonlySet<string> = new Set(['"', "'", '“', '‘']);
const OPENER_OF: ReadonlyMap<string, string> = new Map([
  ['"', '"'],
  ["'", "'"],
  ['”', '“'],
  ['’', '‘'],
]);
const WORD_CHARACTER = /[\p{L}\p{N}]/u;
const QUOTE_MARK = '_';
const CLOSES_LINE = /^Closes #(\d+)\b/gmu;
const BRANCH_PATTERN = /^issue-(\d+)$/u;
const VERDICT_START = /^VERDICT: (APPROVED|CHANGES_REQUESTED)\b/u;
const VERDICT_STAGE = /^stage=plan-review\b/mu;
const PLAN_READY_START = /^PLAN READY\b/u;
const BOT_SUFFIX = '[bot]';
const APPROVED = 'APPROVED';
const MISSING_VERDICT = 'no VERDICT: APPROVED for stage=plan-review from a MEMBER or OWNER';
const MISSING_PLAN = 'no PLAN READY comment from a MEMBER or OWNER before the approving verdict';

export class PlanEvidenceError extends NamedError('PlanEvidenceError')<{
  readonly message: string;
}> {}

export type GetJSON = (
  origin: string,
  path: string,
  token: string,
) => Promise<Result<unknown, ScriptIoError>>;

export interface PlanTarget {
  readonly origin: string;
  readonly repository: string;
  readonly token: string;
  readonly issue: number;
  readonly bots?: readonly string[];
}

export interface ApprovedPlan {
  readonly issue: number;
  readonly commentId: number;
  readonly files: readonly string[];
  readonly noRedFiles: boolean;
}

interface Comment {
  readonly id: number;
  readonly body: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly created: number;
}

type Variables = Readonly<Record<string, string | undefined>>;

const refuse = (message: string): Result<never, PlanEvidenceError> =>
  err(new PlanEvidenceError({ message }));

export function redFilesOf(text: string): readonly string[] {
  const block = RED_FILES_BLOCK.exec(text);
  const lines = block?.[1]?.split('\n') ?? [];
  return lines.map((line) => line.trim()).filter((line) => line !== '');
}

interface OpenQuote {
  readonly mark: string;
}

interface QuoteState {
  readonly marks: OpenQuote[];
  readonly buffered: { readonly words: string[]; readonly text: string }[];
}

interface BlockScan {
  readonly words: string[];
  readonly quotes: QuoteState;
  readonly open: string[];
  quoted: boolean;
}

const shows = (scan: BlockScan): boolean => !scan.quoted && scan.open.length === 0;

function keep(scan: BlockScan, text: string): void {
  if (!shows(scan)) return;
  if (scan.quotes.marks.length > 0) {
    scan.quotes.buffered.push({ words: scan.words, text });
  } else {
    scan.words.push(text);
  }
}

function takeMark(scan: BlockScan, match: RegExpExecArray): void {
  const [mark] = match;
  const { input, index } = match;
  const opener = OPENER_OF.get(mark);
  const depth = scan.quotes.marks.findLastIndex((quote) => quote.mark === opener);
  const beforeWord = WORD_CHARACTER.test(input.charAt(index + 1));
  if (depth >= 0 && !((mark === "'" || mark === '’') && beforeWord)) {
    scan.quotes.marks.splice(depth);
    if (scan.quotes.marks.length === 0) scan.quotes.buffered.length = 0;
    keep(scan, QUOTE_MARK);
    return;
  }
  const afterWord = WORD_CHARACTER.test(input.charAt(index - 1));
  if (OPENING_MARKS.has(mark) && !(mark === "'" && afterWord)) {
    scan.quotes.marks.push({ mark });
  }
  keep(scan, mark);
}

function takeTag(scan: BlockScan, match: RegExpExecArray): void {
  const element = match.groups?.['element']?.toLowerCase() ?? '';
  if (!QUOTATION_ELEMENTS.has(element)) {
    keep(scan, QUOTE_MARK);
    return;
  }
  const opened = scan.open.lastIndexOf(element);
  if (match.groups?.['closing'] === '') {
    keep(scan, QUOTE_MARK);
    scan.open.push(element);
  } else if (opened === -1) {
    keep(scan, QUOTE_MARK);
  } else {
    scan.open.splice(opened);
  }
}

function takeToken(scan: BlockScan, match: RegExpExecArray): void {
  const groups = match.groups ?? {};
  if (groups['quoteLine'] !== undefined) {
    keep(scan, QUOTE_MARK);
    scan.quoted = true;
  } else if (groups['element'] !== undefined) {
    takeTag(scan, match);
  } else if (groups['comment'] !== undefined || groups['span'] !== undefined) {
    keep(scan, QUOTE_MARK);
  } else if (groups['mark'] !== undefined) {
    takeMark(scan, match);
  } else {
    keep(scan, match[0]);
  }
}

function ownInlineWordsOf(source: string, open: string[], quotes: QuoteState): string[] {
  const scan: BlockScan = { words: [], quotes, open, quoted: false };
  let end = 0;
  for (const match of source.matchAll(INLINE_TOKEN)) {
    keep(scan, source.slice(end, match.index));
    takeToken(scan, match);
    end = match.index + match[0].length;
  }
  keep(scan, source.slice(end));
  return scan.words;
}

function ownBlockWordsOf(
  type: NodeType,
  info: string | null,
  literal: string | null,
  source: string,
  open: string[],
  quotes: QuoteState,
): string[] {
  if (type === 'block_quote') return [QUOTE_MARK];
  if (type === 'code_block') {
    return info !== null && open.length === 0
      ? [QUOTE_MARK, ownWordsOf(literal ?? ''), QUOTE_MARK]
      : [QUOTE_MARK];
  }
  return ownInlineWordsOf(source, open, quotes);
}

function ownWordsOf(markdown: string): string {
  const masked = maskReferenceDefinitions(markdown);
  const sourceLines = masked.split('\n');
  const lines: string[][][] = sourceLines.map((line) => [[line]]);
  const open: string[] = [];
  const quotes: QuoteState = { marks: [], buffered: [] };
  const walker = new Parser().parse(masked).walker();
  for (let step = walker.next(); step !== null; step = walker.next()) {
    const { node, entering } = step;
    if (!entering || !MASKED_BLOCKS.has(node.type)) continue;
    const [[start, column], [end]] = node.sourcepos;
    const [head = '', ...tail] = sourceLines.slice(start - 1, end);
    if (node.type === 'block_quote') walker.resumeAt(node, false);
    const source = [head.slice(column - 1), ...tail].join('\n');
    const words = ownBlockWordsOf(node.type, node.info, node.literal, source, open, quotes);
    lines.fill([[]], start - 1, end);
    lines[start - 1] = [[head.slice(0, column - 1)], words];
  }
  for (const { words, text } of quotes.buffered) words.push(text);
  return lines.map((line) => line.flatMap((part) => part).join('')).join('\n');
}

interface Fence {
  readonly mark: string;
  readonly size: number;
}

function fenceMarkOf(line: string): string | undefined {
  return /^[ ]{0,3}(?<mark>`{3,}|~{3,})/u.exec(line)?.groups?.['mark'];
}

function closesFence(mark: string | undefined, fence: Fence): boolean {
  return mark !== undefined && mark[0] === fence.mark[0] && mark.length >= fence.size;
}

function referenceDefinitionContinues(line: string | undefined): boolean {
  return line !== undefined && /^[ \t]+\S/u.test(line);
}

function isReferenceDefinition(line: string): boolean {
  return /^[ ]{0,3}\[[^\]\n]+\]:/u.test(line);
}

function maskReferenceDefinitions(markdown: string): string {
  const lines = markdown.split('\n');
  let fence: Fence | undefined;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const fenceLine = fenceMarkOf(line);
    if (fence !== undefined) {
      if (closesFence(fenceLine, fence)) fence = undefined;
      continue;
    }
    if (fenceLine !== undefined) {
      fence = { mark: fenceLine, size: fenceLine.length };
      continue;
    }
    if (!isReferenceDefinition(line)) continue;
    lines[index] = '';
    if (referenceDefinitionContinues(lines[index + 1])) {
      index += 1;
      lines[index] = '';
    }
  }
  return lines.join('\n');
}

function statesNoRedFiles(text: string): boolean {
  if (redFilesOf(text).length > 0) return false;
  return NO_RED_FILES.test(ownWordsOf(text.replaceAll(/\r\n?/gu, '\n')));
}

function issueNumbersOf(body: string): readonly number[] {
  return [...new Set(Array.from(body.matchAll(CLOSES_LINE), (match) => Number(match[1])))];
}

function issueOf(body: string): Result<number, PlanEvidenceError> {
  const numbers = issueNumbersOf(body);
  const [first] = numbers;
  if (first === undefined) return refuse('the pull request body has no "Closes #<n>" line');
  if (numbers.length > 1) {
    const named = numbers.map((number) => `#${String(number)}`).join(', ');
    return refuse(`the pull request body closes more than one issue (${named})`);
  }
  return ok(first);
}

function originOf(env: Variables): Result<string, PlanEvidenceError> {
  const origin = env['GITHUB_API_URL'];
  if (origin === undefined || origin === '') return ok(GITHUB_API_ORIGIN);
  return URL.canParse(origin) ? ok(origin) : refuse('GITHUB_API_URL is not a URL');
}

function branchProblem(env: Variables, issue: number): string | undefined {
  const branch = env['GITHUB_HEAD_REF'] ?? '';
  const named = BRANCH_PATTERN.exec(branch)?.[1];
  if (named === undefined || Number(named) === issue) return undefined;
  return `the branch ${branch} does not match "Closes #${String(issue)}"`;
}

export function targetOf(env: Variables, body: string): Result<PlanTarget, PlanEvidenceError> {
  const token = env['GITHUB_TOKEN'] ?? '';
  if (token === '') return refuse('GITHUB_TOKEN is missing');
  const repository = env['GITHUB_REPOSITORY'] ?? '';
  if (!REPOSITORY_PATTERN.test(repository)) {
    return refuse('GITHUB_REPOSITORY is missing or malformed');
  }
  const origin = originOf(env);
  if (origin.kind !== 'ok') return origin;
  const issue = issueOf(body);
  if (issue.kind !== 'ok') return issue;
  const problem = branchProblem(env, issue.value);
  if (problem !== undefined) return refuse(problem);
  return ok({ origin: origin.value, repository, token, issue: issue.value });
}

export function botsOfConfig(text: string): readonly string[] {
  const parsed = parseJson(text);
  const github =
    parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['github'] : undefined;
  const actsFor = isRecord(github) ? github['actsFor'] : undefined;
  return isRecord(actsFor) ? Object.keys(actsFor).filter((name) => name.endsWith(BOT_SUFFIX)) : [];
}

function isTrusted(entry: Readonly<Record<string, unknown>>, bots: readonly string[]): boolean {
  const { author_association: association, user } = entry;
  if (isString(association) && TRUSTED_ASSOCIATIONS.includes(association)) return true;
  const login = isRecord(user) ? user['login'] : undefined;
  return isString(login) && login.endsWith(BOT_SUFFIX) && bots.includes(login);
}

function commentOf(entry: unknown, bots: readonly string[]): Comment | undefined {
  if (!isRecord(entry)) return undefined;
  const { id, body, created_at: createdAt, updated_at: updatedAt } = entry;
  if (typeof id !== 'number' || !isString(body) || !isString(createdAt) || !isString(updatedAt)) {
    return undefined;
  }
  const created = Date.parse(createdAt);
  return isTrusted(entry, bots) && !Number.isNaN(created)
    ? { id, body, createdAt, updatedAt, created }
    : undefined;
}

async function commentsOf(
  getJSON: GetJSON,
  target: PlanTarget,
): Promise<Result<readonly Comment[], PlanEvidenceError>> {
  const comments: Comment[] = [];
  const base = `/repos/${target.repository}/issues/${String(target.issue)}/comments?per_page=${String(COMMENT_PAGE_SIZE)}`;
  for (let page = 1; page <= MAX_COMMENT_PAGES; page += 1) {
    const reply = await getJSON(target.origin, `${base}&page=${String(page)}`, target.token);
    if (reply.kind === 'failure') return refuse(reply.error.message);
    if (reply.kind !== 'ok') return reply;
    if (!Array.isArray(reply.value)) return refuse('the comments answer is not a list');
    for (const entry of reply.value) {
      const comment = commentOf(entry, target.bots ?? []);
      if (comment !== undefined) comments.push(comment);
    }
    if (reply.value.length < COMMENT_PAGE_SIZE) return ok(comments);
  }
  return refuse(`the issue has more than ${String(MAX_COMMENT_PAGES)} pages of comments`);
}

function newestFirst(left: Comment, right: Comment): number {
  const byTime = right.created - left.created;
  return byTime === 0 ? right.id - left.id : byTime;
}

function newestVerdict(comments: readonly Comment[]): Comment | undefined {
  return comments
    .filter((comment) => {
      const text = comment.body.trimStart();
      return VERDICT_START.test(text) && VERDICT_STAGE.test(text);
    })
    .toSorted(newestFirst)[0];
}

function newestPlanBefore(comments: readonly Comment[], verdict: Comment): Comment | undefined {
  return comments
    .filter(
      (comment) =>
        PLAN_READY_START.test(comment.body.trimStart()) && newestFirst(comment, verdict) > 0,
    )
    .toSorted(newestFirst)[0];
}

export async function approvedRedFiles(
  getJSON: GetJSON,
  target: PlanTarget,
): Promise<Result<ApprovedPlan, PlanEvidenceError>> {
  const comments = await commentsOf(getJSON, target);
  if (comments.kind !== 'ok') return comments;
  const verdict = newestVerdict(comments.value);
  if (verdict === undefined) return refuse(MISSING_VERDICT);
  if (VERDICT_START.exec(verdict.body.trimStart())?.[1] !== APPROVED) {
    return refuse(
      `the newest plan-review verdict is CHANGES_REQUESTED (comment ${String(verdict.id)}); ${MISSING_VERDICT}`,
    );
  }
  const plan = newestPlanBefore(comments.value, verdict);
  if (plan === undefined) return refuse(MISSING_PLAN);
  if (!(Date.parse(plan.updatedAt) <= verdict.created)) {
    return refuse(
      `plan comment ${String(plan.id)} was edited at ${plan.updatedAt}, after the approving verdict at ${verdict.createdAt}`,
    );
  }
  return ok({
    issue: target.issue,
    commentId: plan.id,
    files: redFilesOf(plan.body),
    noRedFiles: statesNoRedFiles(plan.body),
  });
}
