import { projectOf } from './gh-project.ts';
import type { Project } from './gh-project.ts';

export const API_ORIGIN = 'https://api.github.com';
const GRAPHQL = 'graphql';
const TAG_HEADER = 'If-None-Match: ';
const WHOLE: Readonly<RegExp> = Object.freeze(/^-?\d{1,15}$/u);
const MUTATION: Readonly<RegExp> = Object.freeze(/\bmutation\b/u);
const LITERALS: ReadonlyMap<string, boolean | null> = new Map<string, boolean | null>([
  ['true', true],
  ['false', false],
  ['null', null],
]);

export interface GhRequest {
  readonly url: string;
  readonly method: 'GET' | 'POST';
  readonly etag: string | undefined;
  readonly body: string | undefined;
  readonly headed: boolean;
  readonly paged: boolean;
  readonly project: Project;
  readonly filtered: boolean;
  readonly write?: boolean;
}

type Field = string | number | boolean | null;

interface Scan {
  path: string | undefined;
  etag: string | undefined;
  filter: string | undefined;
  headed: boolean;
  paged: boolean;
  readonly fields: Map<string, Field>;
}

function typedField(value: string): Field | undefined {
  if (value.startsWith('@')) return undefined;
  const literal = LITERALS.get(value);
  if (literal !== undefined) return literal;
  return WHOLE.test(value) ? Number(value) : value;
}

function fieldTaken(scan: Scan, text: string, typed: boolean): boolean {
  const at = text.indexOf('=');
  const name = text.slice(0, at);
  if (at < 1 || name.includes('[')) return false;
  const value = typed ? typedField(text.slice(at + 1)) : text.slice(at + 1);
  if (value === undefined) return false;
  scan.fields.set(name, value);
  return true;
}

function flagTaken(scan: Scan, flag: string, value: string): boolean {
  switch (flag) {
    case '-H':
      if (!value.startsWith(TAG_HEADER)) return false;
      scan.etag = value.slice(TAG_HEADER.length);
      return true;
    case '--jq':
      scan.filter = value;
      return true;
    case '-f':
      return fieldTaken(scan, value, false);
    case '-F':
      return fieldTaken(scan, value, true);
    default:
      return false;
  }
}

function scanOf(args: readonly string[]): Scan | undefined {
  const scan: Scan = {
    path: undefined,
    etag: undefined,
    filter: undefined,
    headed: false,
    paged: false,
    fields: new Map(),
  };
  for (let index = 1; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '-i') scan.headed = true;
    else if (arg === '--paginate') scan.paged = true;
    else if (arg.startsWith('-')) {
      const value = args[index + 1];
      if (value === undefined || !flagTaken(scan, arg, value)) return undefined;
      index += 1;
    } else if (scan.path === undefined) scan.path = arg;
    else return undefined;
  }
  return scan;
}

function graphBody(fields: ReadonlyMap<string, Field>): string | undefined {
  const query = fields.get('query');
  if (typeof query !== 'string' || MUTATION.test(query)) return undefined;
  const variables = Object.fromEntries([...fields].filter(([name]) => name !== 'query'));
  return JSON.stringify({ query, variables });
}

type Target = Pick<GhRequest, 'url' | 'method' | 'body'>;

function restTarget(path: string, scan: Scan): Target | undefined {
  const odd = path.startsWith('/') || path.includes('://') || path.includes('{');
  if (odd || scan.fields.size > 0) return undefined;
  if (scan.paged && scan.filter === undefined) return undefined;
  return { url: `${API_ORIGIN}/${path}`, method: 'GET', body: undefined };
}

function graphTarget(scan: Scan): Target | undefined {
  const body = scan.paged ? undefined : graphBody(scan.fields);
  return body === undefined ? undefined : { url: `${API_ORIGIN}/${GRAPHQL}`, method: 'POST', body };
}

function targetOf(scan: Scan): Target | undefined {
  if (scan.path === undefined) return undefined;
  return scan.path === GRAPHQL ? graphTarget(scan) : restTarget(scan.path, scan);
}

export function requestOf(args: readonly string[]): GhRequest | undefined {
  const scan = args[0] === 'api' ? scanOf(args) : undefined;
  if (scan === undefined) return undefined;
  const project = projectOf(scan.filter);
  const target = targetOf(scan);
  if (project === undefined || target === undefined) return undefined;
  const { etag, headed, paged } = scan;
  return { ...target, etag, headed, paged, project, filtered: scan.filter !== undefined };
}
