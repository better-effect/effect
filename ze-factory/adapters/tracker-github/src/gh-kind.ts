const VALUE_FLAGS: ReadonlySet<string> = new Set([
  '-H',
  '--header',
  '-X',
  '--method',
  '-f',
  '--raw-field',
  '-F',
  '--field',
  '-q',
  '--jq',
  '-t',
  '--template',
  '-p',
  '--preview',
  '--input',
  '--cache',
  '--hostname',
]);
const BODY_FLAGS: ReadonlySet<string> = new Set(['-f', '--raw-field', '-F', '--field', '--input']);
const METHOD_FLAGS: ReadonlySet<string> = new Set(['-X', '--method']);
const WORD: Readonly<RegExp> = Object.freeze(/^[a-z][a-z_-]*$/u);
const NUMBER: Readonly<RegExp> = Object.freeze(/^\d+$/u);
const KIND_DEPTH = 2;
const REPOSITORY_DEPTH = 3;

export interface ApiCall {
  readonly path: string;
  readonly method: string;
  readonly paged: boolean;
}

function flagValue(arg: string): boolean {
  return VALUE_FLAGS.has(arg);
}

interface Scan {
  path: string | undefined;
  method: string | undefined;
  body: boolean;
  paged: boolean;
}

function scanned(scan: Scan, arg: string, next: string | undefined): void {
  if (METHOD_FLAGS.has(arg)) scan.method = (next ?? '').toUpperCase();
  if (BODY_FLAGS.has(arg)) scan.body = true;
  if (arg === '--paginate') scan.paged = true;
  if (!arg.startsWith('-')) scan.path ??= arg;
}

export function apiCallOf(args: readonly string[]): ApiCall | undefined {
  if (args[0] !== 'api') return undefined;
  const scan: Scan = { path: undefined, method: undefined, body: false, paged: false };
  for (let index = 1; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    scanned(scan, arg, args[index + 1]);
    if (flagValue(arg)) index += 1;
  }
  if (scan.path === undefined) return undefined;
  return {
    path: scan.path,
    method: scan.method ?? (scan.body ? 'POST' : 'GET'),
    paged: scan.paged,
  };
}

function wordsOf(path: string): { readonly words: readonly string[]; readonly single: boolean } {
  const [bare = ''] = path.split('?');
  const parts = bare.split('/').filter((part) => part !== '');
  const rest = parts[0] === 'repos' ? parts.slice(REPOSITORY_DEPTH) : parts;
  const words: string[] = [];
  for (const part of rest) {
    if (NUMBER.test(part)) continue;
    if (!WORD.test(part) || words.length === KIND_DEPTH) break;
    words.push(part);
  }
  const last = rest.at(-1) ?? '';
  return { words: words.length === 0 ? ['repo'] : words, single: NUMBER.test(last) };
}

export const GH_PURPOSES = Object.freeze([
  'beat',
  'claim-walk',
  'snapshot',
  'finish',
  'look-ahead',
  'sweep-log',
  'stage-rebuild',
  'probe',
  'other',
] as const);
export type GhPurpose = (typeof GH_PURPOSES)[number];

const PROBE_PATHS: ReadonlySet<string> = new Set(['rate_limit', 'user']);
const REPOSITORY_PATH: Readonly<RegExp> = Object.freeze(/^repos\/[^/]+\/[^/]+$/u);
const REFS_PATH: Readonly<RegExp> = Object.freeze(/\/git\/(?:refs|matching-refs)(?:\/|$)/u);
const COMMENT_PATH: Readonly<RegExp> = Object.freeze(/\/issues\/comments\/\d+$/u);
const MUTATION_ARG: Readonly<RegExp> = Object.freeze(/^query=\s*mutation\b/u);

function graphPurposeOf(args: readonly string[]): GhPurpose {
  return args.some((arg) => MUTATION_ARG.test(arg)) ? 'other' : 'snapshot';
}

export function ghPurposeOf(args: readonly string[]): GhPurpose {
  const call = apiCallOf(args);
  if (call === undefined) return 'other';
  const [path = ''] = call.path.split('?');
  if (path === 'graphql') return graphPurposeOf(args);
  if (PROBE_PATHS.has(path) || REPOSITORY_PATH.test(path)) return 'probe';
  if (REFS_PATH.test(path)) return 'claim-walk';
  if (call.method === 'PATCH' && COMMENT_PATH.test(path)) return 'beat';
  return call.method === 'GET' ? 'snapshot' : 'other';
}

export function ghKindOf(args: readonly string[]): string {
  const call = apiCallOf(args);
  if (call === undefined) {
    const [first = 'gh', second] = args;
    return second === undefined || second.startsWith('-') ? first : `${first}.${second}`;
  }
  if (call.path === 'graphql') return 'graphql';
  const { words, single } = wordsOf(call.path);
  const shape = single && call.method === 'GET' ? [...words, 'get'] : words;
  const verb = call.method === 'GET' ? [] : [call.method.toLowerCase()];
  return [...shape, ...verb].join('.');
}
