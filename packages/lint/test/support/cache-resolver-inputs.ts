import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from './cases.ts';

export const IMPORTS = "import { Effect, Request, RequestResolver } from 'effect';";
export const BATCH_IMPORT = "import { batch } from '@better-effect/cache';";
export const LIST = 'requests: ReadonlyArray<GetUser>';
export const COMPLETE = 'Request.completeEffect(request, load(request.id))';
export const EACH = `Effect.forEach(requests, (request) => ${COMPLETE})`;
export const LOADER = `(${LIST}) => ${EACH}`;
export const MADE = `RequestResolver.makeBatched(${LOADER})`;
export const USERS = `const Users = ${MADE};`;
export const GET_USER = 'export const getUser = (id: string) => Effect.request({ id }, Users);';

export const lines = (...rows: string[]): string => rows.join('\n');
export const file = (...rows: string[]): string => lines(IMPORTS, ...rows);

export interface Written {
  readonly type?: string;
  readonly value?: string;
  readonly concurrency?: string;
  readonly options?: string;
  readonly batch?: string;
  readonly run?: string;
}

export function emitted({
  type = 'GetUser',
  value = 'load(request.id)',
  concurrency = '1',
  options = '',
  batch = 'batch',
  run = 'run',
}: Written = {}): string {
  const all = `allSettled(requests.map((request) => ${value}), { concurrency: ${concurrency} })`;
  return `${batch}((requests: readonly ${type}[], context) => ${run}(${all}, {}, context)${options})`;
}

export const resolverOf = (loader: string): string =>
  `const Users = RequestResolver.makeBatched(${loader});`;

export const completing = (value: string): string =>
  resolverOf(`(${LIST}) => Effect.forEach(requests, (request) => ${value})`);

export const generating = (...statements: string[]): string =>
  resolverOf(`(${LIST}) => Effect.gen(function* () { ${statements.join(' ')} })`);

export const rewritten = (name: string, code: string, output: string, count = 1): InvalidCase => ({
  name,
  code,
  errors: Array.from({ length: count }, () => report('autoBatch')),
  output,
});

export const simple = (name: string, source: string, written: Written = {}): InvalidCase =>
  rewritten(name, file(`const Users = ${source};`), file(`const Users = ${emitted(written)};`));

export const reported = (name: string, code: string, count = 1): InvalidCase => ({
  name,
  code,
  errors: Array.from({ length: count }, () => report('fallbackResolver')),
  output: null,
});

export const unknownRequest = (name: string, code: string): InvalidCase => ({
  name,
  code,
  errors: [report('fallbackRequestCall')],
  output: null,
});

export const valid: ValidCase[] = [
  {
    name: '[MRS-22] [regression] another constructor is left to migrate-imports',
    code: file('const Users = RequestResolver.make(load);'),
  },
  {
    name: '[MRS-50] [regression] a RequestResolver of another module is left alone',
    code: lines(
      "import { RequestResolver } from './resolvers.ts';",
      'const Users = RequestResolver.makeBatched(load);',
    ),
  },
  {
    name: '[MRS-51] [regression] a nested var that hides the import is left alone',
    code: file(
      'function open() { var RequestResolver = local; RequestResolver.makeBatched(load); }',
    ),
  },
  {
    name: '[MRS-52] [regression] the words in a string and in a comment are left alone',
    code: file(
      "const text = 'RequestResolver.makeBatched(load)';",
      '/* Effect.request({ id }, Users) */',
    ),
  },
];
