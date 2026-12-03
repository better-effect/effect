// Runs the conformance table for one family in a fresh Node process and prints a ChildReport.
// Usage: node [--disallow-code-generation-from-strings] --conditions=@better-effect/source
//        conformance-child.ts <family> [--setup <file>]
// Test code only; frozen once committed.
import { pathToFileURL } from 'node:url';
import { run, settle } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { decode, encode, ParseError } from '../../src/index.ts';
import type { StandardSchema } from '../../src/index.ts';
import type {
  CaseSummary,
  ChildFamily,
  ChildReport,
  Family,
  FamilySchemas,
} from './conformance-cases.ts';

/** How long K17 waits for the aborted run while the validator is still held. */
const IN_FLIGHT_DEADLINE_MS = 2000;
const ADA = { name: 'Ada', age: 36 };
const WRONG_USER = { name: 1, age: 'x' };
const SECRET = 'hunter2';
const ADOPTED = 'adopted';

const LOADERS: Record<Family, () => Promise<{ readonly schemas: FamilySchemas }>> = {
  zod: () => import('./conformance-zod.ts'),
  'zod-mini': () => import('./conformance-zod-mini.ts'),
};

type Field = 'value' | 'errorName' | 'issuePaths';
type Checks = Readonly<Record<string, boolean>>;

function nameOf(thrown: unknown): string {
  return thrown instanceof Error ? thrown.name : typeof thrown;
}

function pathsOf(error: unknown): (string | number)[][] {
  if (!(error instanceof ParseError)) return [];
  return error.issues.map((issue) =>
    issue.path.map((key) => (typeof key === 'symbol' ? String(key) : key)),
  );
}

function errorNameOf(result: Result<unknown, unknown>): { readonly errorName?: string } {
  if (result.kind === 'failure') return { errorName: nameOf(result.error) };
  if (result.kind === 'defect') return { errorName: nameOf(result.defect) };
  return {};
}

/** A summary with exactly the named fields, as far as the result has them. */
function summary(
  id: string,
  result: Result<unknown, unknown>,
  fields: readonly Field[],
  checks?: Checks,
): CaseSummary {
  return {
    id,
    kind: result.kind,
    ...(fields.includes('value') && result.kind === 'ok' ? { value: result.value } : {}),
    ...(fields.includes('errorName') ? errorNameOf(result) : {}),
    ...(fields.includes('issuePaths') && result.kind === 'failure'
      ? { issuePaths: pathsOf(result.error) }
      : {}),
    ...(checks === undefined ? {} : { checks }),
  };
}

/** The first result that is not ok, else the first one: the kind of a case with several runs. */
function worst<A, E>(first: Result<A, E>, ...rest: readonly Result<A, E>[]): Result<A, E> {
  return [first, ...rest].find((result) => result.kind !== 'ok') ?? first;
}

function isOkWith(result: Result<unknown, unknown>, value: unknown): boolean {
  return result.kind === 'ok' && Object.is(result.value, value);
}

function isSettledWith(result: Result<Result<unknown, unknown>, never>, value: unknown): boolean {
  return result.kind === 'ok' && isOkWith(result.value, value);
}

function counter(): { readonly check: () => boolean; readonly calls: () => number } {
  let calls = 0;
  return {
    check: () => {
      calls += 1;
      return true;
    },
    calls: () => calls,
  };
}

/** The value `pending` settles with, or `undefined` after `ms`. */
async function within<T>(pending: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      resolve(undefined);
    }, ms);
  });
  try {
    return await Promise.race([pending, expired]);
  } finally {
    clearTimeout(timer);
  }
}

async function userCase(schema: StandardSchema): Promise<CaseSummary> {
  const target = decode(schema)(ADA);
  const result = await run(target, {});
  return summary('K01', result, ['value', 'errorName'], { namedDecode: target.name === 'decode' });
}

async function transformCase(schemas: FamilySchemas): Promise<CaseSummary> {
  return summary('K02', await run(decode(schemas.numberFromString())('42'), {}), ['value']);
}

async function wrongUserCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const result = await run(decode(schemas.user())(WRONG_USER), {});
  return summary('K03', result, ['errorName', 'issuePaths']);
}

async function redactionCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const result = await run(decode(schemas.password())({ password: SECRET }), {});
  let inputAbsent = false;
  if (result.kind === 'failure' && result.error instanceof ParseError) {
    const { message, issues } = result.error;
    const texts = [message, ...issues.map((issue) => issue.message), JSON.stringify(result.error)];
    inputAbsent = texts.every((text) => !text.includes(SECRET));
  }
  return summary('K04', result, ['errorName', 'issuePaths'], { inputAbsent });
}

async function throwingRefinementCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const boom = new Error('boom');
  const schema = schemas.refinedString(() => {
    throw boom;
  });
  const result = await run(decode(schema)('a'), {});
  return summary('K05', result, [], {
    sameThrown: result.kind === 'defect' && result.defect === boom,
  });
}

async function asyncRefinementCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const schema = schemas.refinedString(() => Promise.resolve(true));
  return summary('K06', await run(decode(schema)('a'), {}), ['value']);
}

async function coldCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const counted = counter();
  const target = decode(schemas.refinedUser(counted.check))(ADA);
  const coldBeforeRun = counted.calls() === 0;
  const first = await run(target, {});
  const second = await run(target, {});
  return summary('K07', worst(first, second), [], {
    coldBeforeRun,
    validatedTwice: counted.calls() === 2,
    distinctResults:
      first.kind === 'ok' && second.kind === 'ok' && !Object.is(first.value, second.value),
  });
}

async function passThroughCase(schemas: FamilySchemas): Promise<CaseSummary> {
  let functionCalls = 0;
  let thenCalls = 0;
  const lookAlike = { kind: 'ok', value: 1 };
  const callable = (): void => {
    functionCalls += 1;
  };
  const thenable = {
    // oxlint-disable-next-line unicorn/no-thenable -- a thenable nested in an array is the input under test
    then(): void {
      thenCalls += 1;
    },
  };
  const references: readonly unknown[] = [lookAlike, callable, [lookAlike, callable, thenable]];
  const primitives: readonly unknown[] = [-0, 0n, null, undefined];
  const schema = schemas.anything();
  const read = async (input: unknown) => {
    const direct = await run(decode(schema)(input), {});
    const settled = await run(settle(decode(schema)(input)), {});
    return { input, direct, settled };
  };
  const byReference = [];
  for (const input of references) byReference.push(await read(input));
  const byValue = [];
  for (const input of primitives) byValue.push(await read(input));
  const all = [...byReference, ...byValue];
  const kinds = all.flatMap((entry): Result<unknown, unknown>[] => [
    entry.direct,
    entry.settled.kind === 'ok' ? entry.settled.value : entry.settled,
  ]);
  const first = kinds.find((result) => result.kind !== 'ok') ?? { kind: 'ok', value: undefined };
  return summary('K08', first, [], {
    sameReferences: byReference.every((entry) => isOkWith(entry.direct, entry.input)),
    settledReferences: byReference.every((entry) => isSettledWith(entry.settled, entry.input)),
    functionNotCalled: functionCalls === 0,
    nestedThenNotCalled: thenCalls === 0,
    primitivesKept: byValue.every(
      (entry) => isOkWith(entry.direct, entry.input) && isSettledWith(entry.settled, entry.input),
    ),
  });
}

async function settleCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const target = decode(schemas.user())(WRONG_USER);
  const settled = await run(settle(target), {});
  const direct = await run(target, {});
  const inner = settled.kind === 'ok' ? settled.value : settled;
  const settleAgrees =
    inner.kind === 'failure' &&
    direct.kind === 'failure' &&
    nameOf(inner.error) === nameOf(direct.error) &&
    JSON.stringify(pathsOf(inner.error)) === JSON.stringify(pathsOf(direct.error));
  return summary('K09', direct, ['errorName', 'issuePaths'], { settleAgrees });
}

async function setCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const input = new Set([{ value: 'a', extra: true }]);
  const result = await run(decode(schemas.objectSet())(input), {});
  const newSet = result.kind === 'ok' && result.value instanceof Set && result.value !== input;
  const members: Result<unknown, unknown> =
    result.kind === 'ok' && result.value instanceof Set
      ? { kind: 'ok', value: [...result.value] }
      : result;
  return summary('K10', members, ['value', 'errorName'], { newSet });
}

async function wrongSetCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const result = await run(decode(schemas.objectSet())(new Set([{ value: 1 }])), {});
  return summary('K11', result, ['errorName']);
}

async function optionalKeyCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const schema = schemas.optionalValue();
  const missing = await run(decode(schema)({}), {});
  const present = await run(decode(schema)({ value: 'x' }), {});
  const read = (result: Result<unknown, unknown>): object | undefined =>
    result.kind === 'ok' && typeof result.value === 'object' && result.value !== null
      ? result.value
      : undefined;
  const first = read(missing);
  const second = read(present);
  const combined = present.kind === 'ok' ? missing : present;
  return summary('K12', combined, ['value', 'errorName'], {
    keyAbsent: first !== undefined && !Object.hasOwn(first, 'value'),
    keyKept: second !== undefined && Reflect.get(second, 'value') === 'x',
  });
}

async function abortedBeforeCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const counted = counter();
  const controller = new AbortController();
  controller.abort(new Error('sentinel'));
  const target = decode(schemas.refinedUser(counted.check))(ADA);
  const result = await run(target, {}, { signal: controller.signal });
  return summary('K13', result, ['errorName'], { validateNotCalled: counted.calls() === 0 });
}

async function roundTripCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const schema = schemas.isoDate();
  const result = await run(encode(schema)(new Date(0)), {});
  let roundTrip = false;
  if (result.kind === 'ok') {
    const back = await run(decode(schema)(result.value), {});
    roundTrip = back.kind === 'ok' && back.value instanceof Date && back.value.getTime() === 0;
  }
  return summary('K14', result, ['value', 'errorName'], { roundTrip });
}

async function unencodableCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const result = await run(encode(schemas.datedObject())({ at: 'nope' }), {});
  return summary('K15', result, ['errorName']);
}

async function throwingEncodeCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const boom = new Error('boom');
  const result = await run(encode(schemas.throwingCodec(boom))('x'), {});
  return summary('K16', result, [], {
    sameThrown: result.kind === 'defect' && result.defect === boom,
  });
}

async function abortedDuringCase(schemas: FamilySchemas): Promise<CaseSummary> {
  const started = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  let finished = false;
  // A validator may call the refinement more than once; every call shares the two promises.
  const schema = schemas.refinedString(async () => {
    started.resolve(undefined);
    await release.promise;
    finished = true;
    return true;
  });
  const controller = new AbortController();
  const sentinel = new Error('sentinel');
  const running = run(decode(schema)('a'), {}, { signal: controller.signal });
  await Promise.race([started.promise, running]);
  controller.abort(sentinel);
  const early = await within(running, IN_FLIGHT_DEADLINE_MS);
  const exitBeforeRelease = early?.kind === 'aborted' && !finished;
  const reasonKept = early?.kind === 'aborted' && Object.is(early.reason, sentinel);
  release.resolve(undefined);
  const result = await running;
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  return summary('K17', result, ['errorName'], { exitBeforeRelease, reasonKept });
}

async function thenableOutputCase(schemas: FamilySchemas): Promise<CaseSummary> {
  let calls = 0;
  const thenable = {
    // oxlint-disable-next-line unicorn/no-thenable -- a thenable output is the input under test
    then(resolve: (value: string) => void): void {
      calls += 1;
      resolve(ADOPTED);
    },
  };
  const schema = schemas.anything();
  // The values stay inside their Result objects: returning one from an async function would adopt it.
  const direct = await run(decode(schema)(thenable), {});
  const settled = await run(settle(decode(schema)(thenable)), {});
  const inner: Result<unknown, unknown> = settled.kind === 'ok' ? settled.value : settled;
  return summary('K18', worst(direct, inner), ['errorName'], {
    runKeepsThenable: isOkWith(direct, thenable),
    settledKeepsThenable: isSettledWith(settled, thenable),
    thenNotCalled: calls === 0,
  });
}

const CASES: readonly ((schemas: FamilySchemas) => Promise<CaseSummary>)[] = [
  (schemas) => userCase(schemas.user()),
  transformCase,
  wrongUserCase,
  redactionCase,
  throwingRefinementCase,
  asyncRefinementCase,
  coldCase,
  passThroughCase,
  settleCase,
  setCase,
  wrongSetCase,
  optionalKeyCase,
  abortedBeforeCase,
  roundTripCase,
  unencodableCase,
  throwingEncodeCase,
  abortedDuringCase,
  thenableOutputCase,
];

/** The negative control: a validator that generates code and otherwise accepts its input. */
const codegenFixture: StandardSchema = {
  '~standard': {
    version: 1,
    vendor: 'fixture',
    validate: (value) => {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func -- generating code is what this fixture is for
      const generated = new Function('return true') as () => boolean;
      generated();
      return { value };
    },
  },
};

function codegenState(): ChildReport['codegen'] {
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func -- the probe for the Node flag
    new Function('return 1');
    return 'allowed';
  } catch {
    return 'blocked';
  }
}

function familyOf(argument: string | undefined): ChildFamily {
  if (argument === 'zod' || argument === 'zod-mini' || argument === 'codegen-fixture') {
    return argument;
  }
  throw new Error(`unknown family: ${String(argument)}`);
}

async function report(args: readonly string[]): Promise<ChildReport> {
  const [first, option, file] = args;
  const family = familyOf(first);
  if (option !== undefined) {
    if (option !== '--setup' || file === undefined) throw new Error(`unknown argument: ${option}`);
    await import(pathToFileURL(file).href);
  }
  const codegen = codegenState();
  if (family === 'codegen-fixture') {
    return { codegen, jitless: false, summaries: [await userCase(codegenFixture)] };
  }
  const { schemas } = await LOADERS[family]();
  const jitless = schemas.jitless();
  const summaries: CaseSummary[] = [];
  for (const runCase of CASES) summaries.push(await runCase(schemas));
  return { codegen, jitless, summaries };
}

process.stdout.write(JSON.stringify(await report(process.argv.slice(2))));
