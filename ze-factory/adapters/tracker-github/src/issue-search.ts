import { err } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { TrackerError } from '@better-effect/zf-model';
import type { IssueRef } from '@better-effect/zf-model';
import type { GhTools } from './gh-tools.ts';
import { numberField, textField, textOrEmpty } from './row-fields.ts';
import { decodeAll } from './tracker-decode.ts';

export const SEARCH_ROWS = 20;
export const SEARCH_QUERY =
  'query($q:String!,$n:Int!){search(query:$q,type:ISSUE,first:$n){nodes{__typename ... on Issue{number title state labels(first:50){nodes{name}}} ... on PullRequest{number title state isDraft merged headRefName baseRefName labels(first:50){nodes{name}}}}}}';
export const SEARCH_FILTER =
  '.data.search.nodes[] | select(.number != null) | {kind: (if .__typename == "PullRequest" then "pr" else "issue" end), number, title, state: (.state | ascii_downcase), labels: [(.labels.nodes // [])[].name], merged, draft: .isDraft, head: .headRefName, base: .baseRefName}';

const SPACES: Readonly<RegExp> = Object.freeze(/\s+/u);
const SCOPE_WORDS: readonly string[] = Object.freeze(['repo:', 'org:', 'user:', 'owner:']);
const PULL_WORDS: ReadonlySet<string> = new Set([
  'is:pr',
  'is:pull-request',
  'type:pr',
  'type:pull-request',
  'is:merged',
  'is:unmerged',
]);
const STATE_WORDS: ReadonlySet<string> = new Set([
  'is:open',
  'is:closed',
  'is:merged',
  'is:unmerged',
]);
const STATE_PREFIXES: readonly string[] = Object.freeze(['state:', 'closed:', 'merged:']);
const FIELD_PREFIX = 'in:';
const OPEN_ONLY = 'is:open';
const TITLE_AND_BODY = 'in:title,body';

export interface FoundRef extends IssueRef {
  readonly kind: 'issue' | 'pr';
  readonly merged?: boolean;
  readonly draft?: boolean;
  readonly head?: string;
  readonly base?: string;
}

export type SearchText =
  | { readonly kind: 'query'; readonly text: string }
  | { readonly kind: 'refused'; readonly reason: string };

function qualifiersOf(query: string): readonly string[] {
  return query
    .replaceAll(/"[^"]*"/gu, ' ')
    .split(SPACES)
    .filter((word) => word !== '')
    .map((word) => word.toLowerCase());
}

function scopeOf(words: readonly string[]): string | undefined {
  return words.find((word) =>
    SCOPE_WORDS.some((scope) => word.startsWith(scope) || word.startsWith(`-${scope}`)),
  );
}

export function searchTextOf(repository: string, query: string): SearchText {
  const asked = query.trim();
  if (asked === '') return { kind: 'refused', reason: 'the query is empty' };
  const words = qualifiersOf(asked);
  const scope = scopeOf(words);
  if (scope !== undefined) {
    return {
      kind: 'refused',
      reason: `the search reads only ${repository}: send the query without \`${scope}\``,
    };
  }
  const pulls = words.some((word) => PULL_WORDS.has(word));
  const stated = words.some(
    (word) => STATE_WORDS.has(word) || STATE_PREFIXES.some((prefix) => word.startsWith(prefix)),
  );
  const fielded = words.some((word) => word.startsWith(FIELD_PREFIX));
  const added = [...(pulls || stated ? [] : [OPEN_ONLY]), ...(fielded ? [] : [TITLE_AND_BODY])];
  return { kind: 'query', text: [`repo:${repository}`, asked, ...added].join(' ') };
}

function labelsOf(value: unknown): readonly string[] {
  return isArray(value) ? value.filter((label) => typeof label === 'string') : [];
}

function pullFields(row: Readonly<Record<string, unknown>>): Omit<FoundRef, keyof IssueRef> {
  const head = textField(row, 'head');
  const base = textField(row, 'base');
  return {
    kind: 'pr',
    merged: row['merged'] === true,
    draft: row['draft'] === true,
    ...(head === undefined ? {} : { head }),
    ...(base === undefined ? {} : { base }),
  };
}

export function toFoundRef(row: unknown): FoundRef | undefined {
  if (!isRecord(row)) return undefined;
  const number = numberField(row, 'number');
  const state = textField(row, 'state');
  if (number === undefined || state === undefined) return undefined;
  return {
    number,
    title: textOrEmpty(row, 'title'),
    state,
    labels: labelsOf(row['labels']),
    ...(row['kind'] === 'pr' ? pullFields(row) : { kind: 'issue' }),
  };
}

function refused(reason: string): Op<readonly FoundRef[], TrackerError> {
  const failure = new TrackerError({
    message: `search refused: ${reason}`,
    class: 'unrecognized',
    status: undefined,
    write: false,
  });
  return async () => Promise.resolve(err(failure));
}

export function searchOf(
  tools: Pick<GhTools, 'rows'>,
  repository: string,
  query: string,
): Op<readonly FoundRef[], TrackerError> {
  const asked = searchTextOf(repository, query);
  if (asked.kind === 'refused') return refused(asked.reason);
  return tools.rows(
    'search',
    [
      'api',
      'graphql',
      '-f',
      `query=${SEARCH_QUERY}`,
      '-f',
      `q=${asked.text}`,
      '-F',
      `n=${String(SEARCH_ROWS)}`,
      '--jq',
      SEARCH_FILTER,
    ],
    (lines) => decodeAll(lines, toFoundRef),
  );
}
