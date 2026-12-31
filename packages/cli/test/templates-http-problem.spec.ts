import { ok as assert } from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execPath } from 'node:process';
import { afterAll, describe, expect, it, rstest } from '@rstest/core';
import { TEMPLATES } from '../src/generate.ts';
import { cleanupProjects, linkWorkspace, makeProject, realPorts } from './support/project.ts';
import { FIXTURE_TIMEOUT_MS, PACKAGES_STYLE, tscPath } from './support/templates-sql-cases.ts';
import { policyFiles } from './support/policies.ts';

const HTTP_ID = 'airlocks/http.ts';
const PROBLEM_TYPE = 'application/problem+json';
const CHUNK_BYTES = 7;

interface Row {
  readonly id: string;
  readonly status: number;
  readonly type: string;
  readonly text: string;
}

const FULL = Object.freeze({
  type: 'https://service.test/problems/out-of-stock',
  title: 'Out of stock: éééééééé',
  status: 404,
  detail: 'Item 7 is sold out.',
  instance: '/items/7',
});
const FULL_TEXT = JSON.stringify(FULL);
const LENIENT_TEXT =
  '{"type":5,"title":["x"],"status":"409","detail":"kept","instance":{},"balance":30}';
const WRONG_DETAIL_TEXT = '{"type":"https://service.test/problems/gone","detail":false}';

const BROKEN = Object.freeze([
  { id: 'HPR-05', text: '' },
  { id: 'HPR-15', text: '{"type":' },
  { id: 'HPR-16', text: 'null' },
  { id: 'HPR-17', text: '[]' },
  { id: 'HPR-18', text: '"a"' },
  { id: 'HPR-19', text: '7' },
] as const);

const OTHER_TYPES = Object.freeze([
  { id: 'HPR-06', type: 'application/json' },
  { id: 'HPR-20', type: 'application/problem+jsonx' },
  { id: 'HPR-21', type: 'text/plain' },
] as const);

const ROWS: readonly Row[] = Object.freeze([
  { id: 'full-404', status: 404, type: PROBLEM_TYPE, text: FULL_TEXT },
  { id: 'full-503', status: 503, type: PROBLEM_TYPE, text: FULL_TEXT },
  {
    id: 'parameter',
    status: 404,
    type: 'Application/Problem+JSON; charset=utf-8',
    text: FULL_TEXT,
  },
  { id: 'spaced', status: 404, type: 'APPLICATION/PROBLEM+JSON ;v=1', text: FULL_TEXT },
  { id: 'lenient', status: 409, type: PROBLEM_TYPE, text: LENIENT_TEXT },
  { id: 'wrong-detail', status: 404, type: PROBLEM_TYPE, text: WRONG_DETAIL_TEXT },
  { id: 'empty-object', status: 404, type: PROBLEM_TYPE, text: '{}' },
  ...BROKEN.map(({ id, text }) => ({ id, status: 404, type: PROBLEM_TYPE, text })),
  ...OTHER_TYPES.map(({ id, type }) => ({ id, status: 503, type, text: FULL_TEXT })),
]);

const TYPES = String.raw`
import type { HTTPProblem, HTTPStatus, HTTPUnavailable } from './airlocks/http.ts';

export const problemOf = (failure: HTTPStatus | HTTPUnavailable): HTTPProblem | undefined => failure.problem;
export const typeOf = (problem: HTTPProblem): string => problem.type;
`;

const PROBE = String.raw`
import { isTransient, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { send } from './airlocks/http.ts';
import type { HTTPDeps, HTTPFailure } from './airlocks/http.ts';
import { ROWS } from './rows.ts';

declare const process: { stdout: { write(text: string): void }; exit(code: number): never };

type Bytes = Uint8Array<ArrayBuffer>;
type Step = Bytes | 'reset' | 'wait' | undefined;
type Fetch = HTTPDeps['fetch'];

const TARGET = 'https://service.test/items/7';
const PROBLEM = 'application/problem+json';
const LIMIT = 65_536;
const CHUNK = 16_384;
const encoder = new TextEncoder();
const hostTurn = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

function chunksOf(text: string, size: number): (index: number) => Step {
  const bytes = encoder.encode(text);
  return (index) => {
    const chunk = bytes.slice(index * size, (index + 1) * size);
    return chunk.length === 0 ? undefined : chunk;
  };
}

function watch(stepAt: (index: number) => Step, cancel: () => Promise<void> = () => Promise.resolve()) {
  const seen = { pulled: 0, closed: false, cancelled: false };
  const body = new ReadableStream<Bytes>({
    async pull(controller) {
      const step = stepAt(seen.pulled);
      seen.pulled += 1;
      if (step === 'wait') await new Promise<void>(() => undefined);
      else if (step === 'reset') controller.error(new Error('connection reset'));
      else if (step === undefined) { seen.closed = true; controller.close(); }
      else controller.enqueue(step);
    },
    cancel() { seen.cancelled = true; return cancel(); },
  }, { highWaterMark: 0 });
  return { body, seen };
}

function facts(result: Result<Response, HTTPFailure>) {
  const error = result.kind === 'failure' ? result.error : undefined;
  return {
    kind: result.kind,
    name: error?.name,
    status: error !== undefined && 'status' in error ? error.status : undefined,
    transient: error === undefined ? undefined : isTransient(error),
    retryAfter: error !== undefined && 'retryAfter' in error ? error.retryAfter : undefined,
    carries: error !== undefined && Object.hasOwn(error, 'problem'),
    problem: error !== undefined && 'problem' in error ? error.problem : undefined,
  };
}

const respond = (body: ReadableStream<Bytes> | null, status: number, headers: Record<string, string>): Response =>
  new Response(body, { status, headers: { 'retry-after': '2', ...headers } });
const problemResponse = (body: ReadableStream<Bytes> | null, status = 404): Response =>
  respond(body, status, { 'content-type': PROBLEM });
const replies = (response: Response): Fetch => () => Promise.resolve(response);
const sent = (fetch: Fetch, options = {}) => run(send(TARGET), { fetch }, options);

async function ask(source: ReturnType<typeof watch>, status = 404, type = PROBLEM, options = {}) {
  const result = await sent(replies(respond(source.body, status, { 'content-type': type })), options);
  await hostTurn();
  return { ...facts(result), ...source.seen };
}

async function brief(source: ReturnType<typeof watch>) {
  return { ...(await ask(source)), problem: undefined };
}

const rows: Record<string, unknown> = {};
for (const row of ROWS) rows[row.id] = await ask(watch(chunksOf(row.text, 7)), row.status, row.type);

const detailOf = (bytes: number): string => 'é'.repeat(Math.floor((bytes - 13) / 2)) + 'a'.repeat((bytes - 13) % 2);
const bodyOf = (bytes: number): string => '{"detail":"' + detailOf(bytes) + '"}';
const filler = encoder.encode('a'.repeat(CHUNK)).slice();
const exact = await ask(watch(chunksOf(bodyOf(LIMIT), CHUNK)));
const limits = {
  exact: { ...exact, problem: undefined },
  decoded: Reflect.get(Object(exact.problem), 'detail') === detailOf(LIMIT),
  over: await brief(watch(chunksOf(bodyOf(LIMIT + 1), CHUNK))),
  endless: await brief(watch(() => filler)),
};

const foreignSeen = { pulled: 0, cancelled: false };
const foreign = new ReadableStream({
  pull(controller) { foreignSeen.pulled += 1; controller.enqueue('{}'); },
  cancel() { foreignSeen.cancelled = true; },
}, { highWaterMark: 0 });

const locked = problemResponse(watch(() => undefined).body);
locked.body?.getReader();
const faults = {
  reset: await ask(watch((index) => (index === 0 ? encoder.encode('{').slice() : 'reset'))),
  locked: facts(await sent(replies(locked))),
  stuck: await brief(watch(() => filler, () => new Promise<void>(() => undefined))),
  empty: facts(await sent(replies(problemResponse(null)))),
  foreign: { ...facts(await sent(replies(problemResponse(foreign)))), ...foreignSeen },
};

const small = watch(chunksOf('{"title":"small"}', 7));
const large = watch(() => filler);
const lengths = {
  overstated: facts(await sent(replies(respond(small.body, 404, { 'content-type': PROBLEM, 'content-length': '999999' })))),
  understated: {
    ...facts(await sent(replies(respond(large.body, 404, { 'content-type': PROBLEM, 'content-length': '2' })))),
    ...large.seen,
  },
};

const quietStop = new AbortController();
const whole = encoder.encode('{"title":"whole"}').slice();
const quiet = ask(
  watch((index) => (index === 0 ? whole : 'wait')), 404, PROBLEM, { signal: quietStop.signal },
);
await hostTurn();
quietStop.abort();
const linkedStop = new AbortController();
const linkedBody = new ReadableStream<Bytes>({
  start(stream) {
    linkedStop.signal.addEventListener('abort', () => { stream.error(linkedStop.signal.reason); }, { once: true });
  },
});
const linked = sent(replies(problemResponse(linkedBody)), { signal: linkedStop.signal });
await hostTurn();
linkedStop.abort();
const earlyStop = new AbortController();
const earlySource = watch(() => 'wait');
const early = sent(() => {
  earlyStop.abort();
  return Promise.resolve(problemResponse(earlySource.body));
}, { signal: earlyStop.signal });
const earlyFacts = facts(await early);
await hostTurn();
const aborts = {
  quiet: await quiet,
  linked: facts(await linked),
  early: { ...earlyFacts, ...earlySource.seen },
};

const fineSource = watch(chunksOf('{}', 7));
const fineResponse = problemResponse(fineSource.body, 200);
const fineResult = await sent(replies(fineResponse));
await hostTurn();
const fine = {
  same: fineResult.kind === 'ok' && fineResult.value === fineResponse,
  bodyUsed: fineResponse.bodyUsed,
  ...fineSource.seen,
};

const clock = fakeClock({ now: Date.parse('2026-12-05T08:49:34Z') });
const startedAt = clock.now();
const dated = encoder.encode(ROWS[0]?.text ?? '').slice();
let datedPulls = 0;
const slowBody = new ReadableStream<Bytes>({
  async pull(controller) {
    datedPulls += 1;
    if (datedPulls > 1) { controller.close(); return; }
    await clock.advance(1000);
    controller.enqueue(dated);
  },
}, { highWaterMark: 0 });
const datedResult = await sent(
  replies(respond(slowBody, 503, { 'content-type': PROBLEM, 'retry-after': 'Sat, 05 Dec 2026 08:49:37 GMT' })),
  { clock },
);
const hint = { ...facts(datedResult), waited: clock.now() - startedAt };

async function listening(source: ReturnType<typeof watch>) {
  const left = new Set<unknown>();
  let listened = false;
  await sent((_input, init) => {
    const signal = init?.signal;
    if (signal instanceof AbortSignal) {
      const add = signal.addEventListener.bind(signal);
      const remove = signal.removeEventListener.bind(signal);
      Object.defineProperty(signal, 'addEventListener', {
        value: (type: string, listener: EventListener, options?: AddEventListenerOptions) => {
          if (type === 'abort') { listened = true; left.add(listener); }
          add(type, listener, options);
        },
      });
      Object.defineProperty(signal, 'removeEventListener', {
        value: (type: string, listener: EventListener) => {
          if (type === 'abort') left.delete(listener);
          remove(type, listener);
        },
      });
    }
    return Promise.resolve(problemResponse(source.body));
  }, { signal: new AbortController().signal });
  return { listened, left: left.size };
}

const listeners = {
  ended: await listening(watch(chunksOf('{}', 7))),
  over: await listening(watch(() => filler)),
};

async function reading(type: string) {
  const response = respond(watch(chunksOf('{}', 7)).body, 404, { 'content-type': type });
  const { body } = response;
  let reads = 0;
  Object.defineProperty(response, 'body', { get: () => { reads += 1; return body; } });
  const result = await sent(replies(response));
  return { reads, carries: facts(result).carries };
}

const reads = { problem: await reading(PROBLEM), other: await reading('text/plain') };

await hostTurn();
process.stdout.write(JSON.stringify({ rows, limits, faults, lengths, aborts, fine, hint, listeners, reads }));
process.exit(0);
`;

type Facts = Readonly<Record<string, unknown>>;

interface Probe {
  readonly rows: Readonly<Record<string, Facts>>;
  readonly limits: {
    readonly exact: Facts;
    readonly decoded: boolean;
    readonly over: Facts;
    readonly endless: Facts;
  };
  readonly faults: Readonly<Record<'reset' | 'locked' | 'stuck' | 'empty' | 'foreign', Facts>>;
  readonly lengths: Readonly<Record<'overstated' | 'understated', Facts>>;
  readonly aborts: Readonly<Record<'quiet' | 'linked' | 'early', Facts>>;
  readonly fine: Facts;
  readonly hint: Facts;
  readonly listeners: Readonly<Record<'ended' | 'over', Facts>>;
  readonly reads: Readonly<Record<'problem' | 'other', Facts>>;
}

const PROBE_KEYS: readonly string[] = Object.freeze(
  'rows limits faults lengths aborts fine hint listeners reads'.split(' '),
);

const isProbe = (value: unknown): value is Probe =>
  typeof value === 'object' && value !== null && PROBE_KEYS.every((key) => key in value);

let projectPromise: Promise<string> | undefined;

async function project(): Promise<string> {
  projectPromise ??= (async (): Promise<string> => {
    const dir = await makeProject({
      ...policyFiles(),
      'probe.ts': PROBE,
      'types.ts': TYPES,
      'rows.ts': `export const ROWS = ${JSON.stringify(ROWS)};\n`,
      'package.json': '{"type":"module"}',
      [HTTP_ID]: TEMPLATES[HTTP_ID].text(PACKAGES_STYLE),
    });
    await linkWorkspace(dir, ['core', 'test']);
    return dir;
  })();
  return await projectPromise;
}

let probePromise: Promise<Probe> | undefined;

async function probe(): Promise<Probe> {
  probePromise ??= (async (): Promise<Probe> => {
    const ran = await realPorts.exec.run(
      execPath,
      ['--unhandled-rejections=strict', '--conditions=@better-effect/source', 'probe.ts'],
      await project(),
    );
    assert(ran.code === 0, `probe failed (${String(ran.code)}): ${ran.stderr}`);
    const printed: unknown = JSON.parse(ran.stdout);
    assert(isProbe(printed), 'the probe printed no probe object');
    return printed;
  })();
  return await probePromise;
}

const pullsOf = (text: string): number => Math.ceil(Buffer.byteLength(text) / CHUNK_BYTES) + 1;

const NOT_FOUND = Object.freeze({
  kind: 'failure',
  name: 'HTTPStatus',
  status: 404,
  transient: false,
});
const PLAIN = Object.freeze({ ...NOT_FOUND, carries: false });
const UNAVAILABLE = Object.freeze({
  kind: 'failure',
  name: 'HTTPUnavailable',
  status: 503,
  transient: true,
});
const READ = Object.freeze({ closed: true, cancelled: false });
const CUT = Object.freeze({ ...PLAIN, pulled: 5, closed: false, cancelled: true });
const found = (problem: Facts): Facts => ({ carries: true, problem });
const readOf = (text: string): Facts => ({ ...READ, pulled: pullsOf(text) });

rstest.setConfig({ testTimeout: FIXTURE_TIMEOUT_MS });
afterAll(cleanupProjects);

describe('templates-http: problem details of airlocks/http.ts', () => {
  it('[HPR-01] a 404 with a problem body fails with HTTPStatus that carries the five problem fields', async () => {
    const { rows } = await probe();
    expect(rows['full-404']).toStrictEqual({ ...NOT_FOUND, ...found(FULL), ...readOf(FULL_TEXT) });
  });

  it('[HPR-02] a 503 with a problem body stays HTTPUnavailable, transient, with its Retry-After hint', async () => {
    const { rows } = await probe();
    expect(rows['full-503']).toStrictEqual({
      ...UNAVAILABLE,
      retryAfter: 2000,
      ...found(FULL),
      ...readOf(FULL_TEXT),
    });
  });

  it('[HPR-03] the media type matches in any letter case and with a parameter', async () => {
    const { rows } = await probe();
    const expected = { ...NOT_FOUND, ...found(FULL), ...readOf(FULL_TEXT) };
    expect([rows['parameter'], rows['spaced']]).toStrictEqual([expected, expected]);
  });

  it('[HPR-04] a field of the wrong type and an unknown field are left out, and a missing type is about:blank', async () => {
    const { rows } = await probe();
    expect([rows['lenient'], rows['wrong-detail'], rows['empty-object']]).toStrictEqual([
      {
        ...NOT_FOUND,
        status: 409,
        ...found({ type: 'about:blank', detail: 'kept' }),
        ...readOf(LENIENT_TEXT),
      },
      {
        ...NOT_FOUND,
        ...found({ type: 'https://service.test/problems/gone' }),
        ...readOf(WRONG_DETAIL_TEXT),
      },
      { ...NOT_FOUND, ...found({ type: 'about:blank' }), ...readOf('{}') },
    ]);
  });

  for (const { id, text } of BROKEN) {
    it(`[${id}] the problem body ${JSON.stringify(text)} is read to its end and gives the plain status failure`, async () => {
      const { rows } = await probe();
      expect(rows[id]).toStrictEqual({ ...PLAIN, ...readOf(text) });
    });
  }

  for (const { id, type } of OTHER_TYPES) {
    it(`[${id}] [regression] a body of type ${type} is cancelled unread`, async () => {
      const { rows } = await probe();
      expect(rows[id]).toStrictEqual({
        ...UNAVAILABLE,
        retryAfter: 2000,
        carries: false,
        pulled: 0,
        closed: false,
        cancelled: true,
      });
    });
  }

  it('[HPR-07] a body of 65536 bytes is read, and one byte more stops the read and cancels the body', async () => {
    const { limits } = await probe();
    expect(limits).toStrictEqual({
      exact: { ...NOT_FOUND, carries: true, pulled: 5, ...READ },
      decoded: true,
      over: CUT,
      endless: CUT,
    });
  });

  it('[HPR-08] a body that breaks while it is read gives the plain status failure', async () => {
    const { faults } = await probe();
    expect(faults.reset).toStrictEqual({ ...PLAIN, pulled: 2, closed: false, cancelled: false });
  });

  it('[HPR-09] [regression] a locked body gives the plain status failure', async () => {
    const { faults } = await probe();
    expect(faults.locked).toStrictEqual(PLAIN);
  });

  it('[HPR-10] a body over the limit settles while its cancellation is pending', async () => {
    const { faults } = await probe();
    expect(faults.stuck).toStrictEqual(CUT);
  });

  it('[HPR-11] a run aborted while the body is read ends aborted and cancels the body', async () => {
    const { aborts } = await probe();
    const aborted = { kind: 'aborted', carries: false };
    expect(aborts).toStrictEqual({
      quiet: { ...aborted, pulled: 2, closed: false, cancelled: true },
      linked: aborted,
      early: { ...aborted, pulled: 0, closed: false, cancelled: true },
    });
  });

  it('[HPR-12] [regression] an ok response with the problem media type is returned unread', async () => {
    const { fine } = await probe();
    expect(fine).toStrictEqual({
      same: true,
      bodyUsed: false,
      pulled: 0,
      closed: false,
      cancelled: false,
    });
  });

  it('[HPR-13] both status failures type their problem field under strict', async () => {
    const checked = await realPorts.exec.run(
      execPath,
      [tscPath, '--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'],
      await project(),
    );
    expect({ output: checked.stdout + checked.stderr, code: checked.code }).toStrictEqual({
      output: '',
      code: 0,
    });
  });

  it('[HPR-14] the template names its byte limit as an exported constant in both import styles', () => {
    const declared = (['packages', 'kit'] as const).map((importStyle) =>
      TEMPLATES[HTTP_ID]
        .text({ importStyle, extension: '.ts' })
        .split('\n')
        .filter((line) => line.includes('PROBLEM_BYTES_MAX =')),
    );
    const line = 'export const PROBLEM_BYTES_MAX = 65_536;';
    expect(declared).toStrictEqual([[line], [line]]);
  });

  it('[HPR-22] the Retry-After hint of a date counts from the arrival of the response, not from the end of the body', async () => {
    const { hint } = await probe();
    expect(hint).toStrictEqual({ ...UNAVAILABLE, retryAfter: 3000, ...found(FULL), waited: 1000 });
  });

  it('[HPR-23] [regression] a problem response with no body gives the plain status failure', async () => {
    const { faults } = await probe();
    expect(faults.empty).toStrictEqual(PLAIN);
  });

  it('[HPR-24] the size is counted from the bytes that arrive, not taken from content-length', async () => {
    const { lengths } = await probe();
    expect(lengths).toStrictEqual({
      overstated: { ...NOT_FOUND, ...found({ type: 'about:blank', title: 'small' }) },
      understated: CUT,
    });
  });

  it('[HPR-25] the abort listener of the read is removed when the read ends', async () => {
    const { listeners } = await probe();
    const removed = { listened: true, left: 0 };
    expect(listeners).toStrictEqual({ ended: removed, over: removed });
  });

  it('[HPR-26] send reads the body property of a non-ok response once', async () => {
    const { reads } = await probe();
    expect(reads).toStrictEqual({
      problem: { reads: 1, carries: true },
      other: { reads: 1, carries: false },
    });
  });

  it('[HPR-27] a body chunk that is no byte array gives the plain status failure', async () => {
    const { faults } = await probe();
    expect(faults.foreign).toStrictEqual({ ...PLAIN, pulled: 1, cancelled: true });
  });
});
