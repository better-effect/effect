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

const REPO_COMMENTS: Readonly<RegExp> = Object.freeze(
  /^repos\/[^/]+\/[^/]+\/issues\/comments(?:\?|$)/u,
);
const GRAPH_KINDS: readonly (readonly [Readonly<RegExp>, string])[] = Object.freeze([
  Object.freeze([Object.freeze(/\bi\d+:issueOrPullRequest\(/u), 'items'] as const),
  Object.freeze([Object.freeze(/\bupdateIssueComment\(/u), 'edit'] as const),
  Object.freeze([Object.freeze(/\bmutation\b/u), 'write'] as const),
  Object.freeze([Object.freeze(/\bissues\(first:\d+,orderBy:/u), 'changes'] as const),
  Object.freeze([Object.freeze(/\bpullRequests\(/u), 'heads'] as const),
  Object.freeze([Object.freeze(/\bpullRequest\(/u), 'pull'] as const),
]);

function graphKind(args: readonly string[]): string {
  if (args.includes('--input')) return 'graphql.edit';
  const query = args.find((arg) => arg.startsWith('query=')) ?? '';
  const found = GRAPH_KINDS.find(([shape]) => shape.test(query));
  return found === undefined ? 'graphql' : `graphql.${found[1]}`;
}

function commandKind([first = 'gh', second]: readonly string[]): string {
  return second === undefined || second.startsWith('-') ? first : `${first}.${second}`;
}

export function ghKindOf(args: readonly string[]): string {
  const call = apiCallOf(args);
  if (call === undefined) return commandKind(args);
  if (call.path === 'graphql') return graphKind(args);
  if (call.method === 'GET' && REPO_COMMENTS.test(call.path)) return 'issues.comments.all';
  const { words, single } = wordsOf(call.path);
  const shape = single && call.method === 'GET' ? [...words, 'get'] : words;
  const verb = call.method === 'GET' ? [] : [call.method.toLowerCase()];
  return [...shape, ...verb].join('.');
}
