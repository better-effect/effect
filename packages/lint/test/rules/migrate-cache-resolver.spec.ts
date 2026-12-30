import assert from 'node:assert/strict';
import { rules } from '../../src/rules/index.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';

const IMPORTS = "import { Effect, Request, RequestResolver } from 'effect';";
const BATCH_IMPORT = "import { batch } from '@better-effect/cache';";
const LIST = 'requests: ReadonlyArray<GetUser>';
const COMPLETE = 'Request.completeEffect(request, load(request.id))';
const EACH = `Effect.forEach(requests, (request) => ${COMPLETE})`;
const LOADER = `(${LIST}) => ${EACH}`;
const MADE = `RequestResolver.makeBatched(${LOADER})`;
const USERS = `const Users = ${MADE};`;
const GET_USER = 'export const getUser = (id: string) => Effect.request({ id }, Users);';

const lines = (...rows: string[]): string => rows.join('\n');
const file = (...rows: string[]): string => lines(IMPORTS, ...rows);

interface Written {
  readonly type?: string;
  readonly value?: string;
  readonly concurrency?: string;
  readonly options?: string;
  readonly batch?: string;
  readonly run?: string;
}

function emitted({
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

const resolverOf = (loader: string): string =>
  `const Users = RequestResolver.makeBatched(${loader});`;

const completing = (value: string): string =>
  resolverOf(`(${LIST}) => Effect.forEach(requests, (request) => ${value})`);

const generating = (...statements: string[]): string =>
  resolverOf(`(${LIST}) => Effect.gen(function* () { ${statements.join(' ')} })`);

const rewritten = (name: string, code: string, output: string, count = 1): InvalidCase => ({
  name,
  code,
  errors: Array.from({ length: count }, () => report('autoBatch')),
  output,
});

const simple = (name: string, source: string, written: Written = {}): InvalidCase =>
  rewritten(name, file(`const Users = ${source};`), file(`const Users = ${emitted(written)};`));

const reported = (name: string, code: string, count = 1): InvalidCase => ({
  name,
  code,
  errors: Array.from({ length: count }, () => report('fallbackResolver')),
  output: null,
});

const unknownRequest = (name: string, code: string): InvalidCase => ({
  name,
  code,
  errors: [report('fallbackRequestCall')],
  output: null,
});

const valid: ValidCase[] = [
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

const rewrites: InvalidCase[] = [
  simple('[MRS-01] a completion for each key becomes a batch loader with no options', MADE),
  rewritten(
    '[MRS-02] a readonly list type and a plain list type are read',
    file(
      resolverOf(`(requests: readonly GetUser[]) => ${EACH}`),
      `const Posts = RequestResolver.makeBatched((requests: GetPost[]) => ${EACH});`,
    ),
    file(`const Users = ${emitted()};`, `const Posts = ${emitted({ type: 'GetPost' })};`),
    2,
  ),
  simple(
    '[MRS-03] a stated concurrency stays and discard goes',
    `RequestResolver.makeBatched((${LIST}) => Effect.forEach(requests, (request) => ${COMPLETE}, { concurrency: 4, discard: true }))`,
    { concurrency: '4' },
  ),
  rewritten(
    '[MRS-04] a generator returns the completion of its last statement',
    file(
      resolverOf(
        `(requests: Array<GetUser>) => Effect.gen(function* () { yield* audit(requests); yield* Effect.forEach(requests, (request) => ${COMPLETE}, { discard: true }); })`,
      ),
    ),
    file(
      'const Users = batch((requests: readonly GetUser[], context) => run(Effect.gen(function* () { yield* audit(requests); return yield* allSettled(requests.map((request) => load(request.id)), { concurrency: 1 }); }), {}, context));',
    ),
  ),
  simple('[MRS-05] batchN of 1 gives the smallest maxBatch', `RequestResolver.batchN(${MADE}, 1)`, {
    options: ', { maxBatch: 1 }',
  }),
  simple(
    '[MRS-06] batchN around setDelay gives both options',
    `RequestResolver.batchN(RequestResolver.setDelay(${MADE}, 5), 2)`,
    { options: ', { maxBatch: 2, window: 5 }' },
  ),
  simple(
    '[MRS-07] a computed member with a literal name is read',
    `RequestResolver['makeBatched'](${LOADER})`,
  ),
  rewritten(
    '[MRS-08] a resolver that is exported by a specifier or a declaration is rewritten',
    file(USERS, 'export { Users };', `export const Posts = ${MADE};`),
    file(`const Users = ${emitted()};`, 'export { Users };', `export const Posts = ${emitted()};`),
    2,
  ),
  rewritten(
    '[MRS-09] the names run and batch of the file get aliases',
    file('const run = 1;', 'const batch = 2;', USERS),
    file(
      'const run = 1;',
      'const batch = 2;',
      `const Users = ${emitted({ batch: 'batchOp', run: 'runOp' })};`,
    ),
  ),
  rewritten(
    '[MRS-10] a type-only import of batch is not used as the value',
    file("import type { batch } from '@better-effect/cache';", USERS),
    file(
      "import type { batch } from '@better-effect/cache';",
      `const Users = ${emitted({ batch: 'batchOp' })};`,
    ),
  ),
  rewritten(
    '[MRS-11] a comment in the kept value stays in place',
    file(completing('Request.completeEffect(request, load(/* by id */ request.id))')),
    file(`const Users = ${emitted({ value: 'load(/* by id */ request.id)' })};`),
  ),
  rewritten(
    '[MRS-12] a comment in replaced text moves before the statement',
    file(completing('Request.completeEffect(request /* asker */, load(request.id))')),
    file(`/* asker */ const Users = ${emitted()};`),
  ),
  {
    name: '[MRS-13] two resolvers in one statement are both rewritten',
    code: file(`const Users = ${MADE}, Posts = ${MADE};`),
    errors: [report('autoBatch'), report('autoBatch')],
    output: file(`const Users = ${emitted()}, Posts = ${emitted()};`),
  },
  rewritten(
    '[MRS-14] renamed imports are followed',
    lines(
      "import { Effect as E, Request as Req, RequestResolver as Resolvers } from 'effect';",
      `const Users = Resolvers.makeBatched((${LIST}) => E.forEach(requests, (request) => Req.completeEffect(request, load(request.id))));`,
    ),
    lines(
      "import { Effect as E, Request as Req, RequestResolver as Resolvers } from 'effect';",
      `const Users = ${emitted()};`,
    ),
  ),
  {
    name: '[MRS-15] subpath imports are read as a namespace and as a bare name',
    code: lines(
      "import * as Effect from 'effect/Effect';",
      "import * as Request from 'effect/Request';",
      "import * as Resolvers from 'effect/RequestResolver';",
      "import { makeBatched } from 'effect/RequestResolver';",
      `const Users = Resolvers.makeBatched(${LOADER});`,
      `const Posts = makeBatched(${LOADER});`,
    ),
    errors: [report('autoBatch'), report('autoBatch')],
    output: lines(
      "import * as Effect from 'effect/Effect';",
      "import * as Request from 'effect/Request';",
      "import * as Resolvers from 'effect/RequestResolver';",
      "import { makeBatched } from 'effect/RequestResolver';",
      `const Users = ${emitted()};`,
      `const Posts = ${emitted()};`,
    ),
  },
  {
    name: '[MRS-16] a request on a resolver of the file is a call of the loader',
    code: file(USERS, GET_USER),
    errors: [report('autoBatch'), report('autoBatchCall')],
    output: file(
      `const Users = ${emitted()};`,
      'export const getUser = (id: string) => Users({ id });',
    ),
  },
  {
    name: '[MRS-17] a request on a batch that is already there is a call',
    code: file(BATCH_IMPORT, 'const Users = batch(load);', GET_USER),
    errors: [report('autoBatchCall')],
    output: file(
      BATCH_IMPORT,
      'const Users = batch(load);',
      'export const getUser = (id: string) => Users({ id });',
    ),
  },
  rewritten(
    '[MRS-46] an inner scope of the loader that holds run gets an alias',
    file(completing('Request.completeEffect(request, load((run: number) => run))')),
    file(`const Users = ${emitted({ value: 'load((run: number) => run)', run: 'runOp' })};`),
  ),
  rewritten(
    '[MRS-53] a value that is a comma expression keeps its parentheses',
    file(completing('Request.completeEffect(request, (log(request), load(request.id)))')),
    file(`const Users = ${emitted({ value: '(log(request), load(request.id))' })};`),
  ),
  {
    name: '[MRS-54] a request that is a comma expression keeps its parentheses',
    code: file(
      BATCH_IMPORT,
      'const Users = batch(load);',
      'Effect.request((touch(), { id }), Users);',
    ),
    errors: [report('autoBatchCall')],
    output: file(BATCH_IMPORT, 'const Users = batch(load);', 'Users((touch(), { id }));'),
  },
  rewritten(
    '[MRS-58] a loader that uses an outer signal is rewritten',
    file(completing('Request.completeEffect(request, load(request.id, signal))')),
    file(`const Users = ${emitted({ value: 'load(request.id, signal)' })};`),
  ),
  rewritten(
    '[MRS-59] an outer context that the loader does not use changes nothing',
    file('const context = {};', USERS),
    file('const context = {};', `const Users = ${emitted()};`),
  ),
  {
    name: '[MRS-60] a request on a batch that the file does not declare yet is a call',
    code: file('const Users = batch(load);', GET_USER),
    errors: [report('autoBatchCall')],
    output: file(
      'const Users = batch(load);',
      'export const getUser = (id: string) => Users({ id });',
    ),
  },
  simple(
    '[MRS-61] setDelay alone with a text duration gives window in milliseconds',
    `RequestResolver.setDelay(${MADE}, '2 seconds')`,
    { options: ', { window: 2_000 }' },
  ),
];

const reports: InvalidCase[] = [
  reported(
    '[MRS-20] a union of request types is reported',
    file(resolverOf(`(requests: ReadonlyArray<GetUser | GetPost>) => ${EACH}`)),
  ),
  reported('[MRS-21] a list with no type is reported', file(resolverOf(`(requests) => ${EACH}`))),
  reported('[MRS-23] makeBatched with no loader is reported', file(resolverOf(''))),
  reported(
    '[MRS-24] batchN of 0 is reported',
    file(`const Users = RequestResolver.batchN(${MADE}, 0);`),
  ),
  reported(
    '[MRS-25] batchN of a variable is reported',
    file(`const Users = RequestResolver.batchN(${MADE}, size);`),
  ),
  reported(
    '[MRS-26] batchN twice is reported once',
    file(`const Users = RequestResolver.batchN(RequestResolver.batchN(${MADE}, 2), 3);`),
  ),
  reported(
    '[MRS-27] a declared type on the const is reported',
    file(`const Users: Resolver = ${MADE};`),
  ),
  reported(
    '[MRS-28] typeof of the resolver in a type is reported',
    file(USERS, 'type Loader = typeof Users;'),
  ),
  reported(
    '[MRS-29] a second name and a use as a value are reported',
    file(USERS, 'const Other = Users;', `const Posts = ${MADE};`, 'register(Posts);'),
    2,
  ),
  reported(
    '[MRS-30] a cast around the resolver is reported',
    file(`const Users = ${MADE} as Resolver;`),
  ),
  reported('[MRS-31] a let is reported', file(`let Users = ${MADE};`)),
  reported(
    '[MRS-32] a loader that recovers after the loop is reported',
    file(resolverOf(`(${LIST}) => ${EACH}.pipe(Effect.ignore)`)),
  ),
  reported(
    '[MRS-33] a completion of another request is reported',
    file(completing('Request.completeEffect(other, load(request.id))')),
  ),
  reported(
    '[MRS-34] two completions are reported once',
    file(generating('yield* Request.completeEffect(first, load(1));', `yield* ${EACH};`)),
  ),
  reported(
    '[MRS-35] an early return in the generator is reported',
    file(generating('if (requests.length === 0) return;', `yield* ${EACH};`)),
  ),
  reported(
    '[MRS-36] the name context as a property, an outer name or an own name is reported',
    file(
      completing('Request.completeEffect(request, load(request.context))'),
      `const Posts = RequestResolver.makeBatched((${LIST}) => Effect.forEach(requests, (request) => Request.completeEffect(request, load(context))));`,
      `const Tags = RequestResolver.makeBatched((${LIST}) => Effect.forEach(requests, (request) => Request.completeEffect(request, load((context: string) => context))));`,
    ),
    3,
  ),
  reported(
    '[MRS-37] a loop option that allSettled lacks is reported',
    file(
      resolverOf(
        `(${LIST}) => Effect.forEach(requests, (request) => ${COMPLETE}, { batching: true })`,
      ),
    ),
  ),
  reported('[MRS-38] a completion outside a resolver is reported', file(`${COMPLETE};`)),
  unknownRequest(
    '[MRS-39] a request on an imported resolver is reported',
    file("import { Users } from './users.ts';", GET_USER),
  ),
  unknownRequest(
    '[MRS-40] a request on the result of a local function named batch is reported',
    file('function batch(load) { return load; }', 'const Users = batch(load);', GET_USER),
  ),
  reported(
    '[MRS-41] a return type on the loader is reported',
    file(resolverOf(`(${LIST}): Effect.Effect<void> => ${EACH}`)),
  ),
  reported(
    '[MRS-42] a return type on the callback of the loop is reported',
    file(
      resolverOf(
        `(${LIST}) => Effect.forEach(requests, (request): Effect.Effect<void> => ${COMPLETE})`,
      ),
    ),
  ),
  reported(
    '[MRS-43] a return type on the generator is reported',
    file(resolverOf(`(${LIST}) => Effect.gen(function* (): Generator { yield* ${EACH}; })`)),
  ),
  reported(
    '[MRS-44] a list that the generator declares is reported',
    file(generating('const requests = yield* pending;', `yield* ${EACH};`)),
  ),
  reported(
    '[MRS-45] a list that is assigned before the loop is reported',
    file(generating('requests = requests.toReversed();', `yield* ${EACH};`)),
  ),
  reported(
    '[MRS-47] a parameter of the loader that hides the import of run is reported',
    file(
      "import { run } from '@better-effect/core';",
      resolverOf(
        '(run: ReadonlyArray<GetUser>) => Effect.forEach(run, (request) => Request.completeEffect(request, load(request.id)))',
      ),
    ),
  ),
  reported(
    '[MRS-48] satisfies around the resolver is reported',
    file(`const Users = ${MADE} satisfies Resolver;`),
  ),
  reported(
    '[MRS-49] a non-null mark after the resolver is reported',
    file(`const Users = ${MADE}!;`),
  ),
  reported('[MRS-55] new of the resolver is reported', file(USERS, 'new Users();')),
  reported(
    '[MRS-56] a list type that the file declares is reported',
    file('type ReadonlyArray<T> = Set<T>;', USERS),
  ),
  reported(
    '[MRS-57] an async callback is reported',
    file(resolverOf(`(${LIST}) => Effect.forEach(requests, async (request) => ${COMPLETE})`)),
  ),
  reported(
    '[MRS-62] a delay that cannot be read is reported',
    file(`const Users = RequestResolver.setDelay(${MADE}, delay);`),
  ),
  reported(
    '[MRS-63] setDelay twice is reported once',
    file(`const Users = RequestResolver.setDelay(RequestResolver.setDelay(${MADE}, 5), 6);`),
  ),
  reported(
    '[MRS-64] batchN of a fraction is reported',
    file(`const Users = RequestResolver.batchN(${MADE}, 1.5);`),
  ),
  reported('[MRS-66] an async loader is reported', file(resolverOf(`async (${LIST}) => ${EACH}`))),
  reported(
    '[MRS-67] a statement after the loop in the generator is reported',
    file(generating(`yield* ${EACH};`, 'yield* audit(requests);')),
  ),
];

const rule = rules['migrate-cache'];
assert(rule !== undefined);

runRuleCases(
  'migrate-cache',
  rule,
  { valid, invalid: [...rewrites, ...reports] },
  { hosts: ['eslint', 'oxlint'] },
);
