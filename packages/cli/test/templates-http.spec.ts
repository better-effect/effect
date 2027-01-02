import { ok as assert } from 'node:assert/strict';
import { execPath } from 'node:process';
import { afterAll, describe, expect, it, rstest } from '@rstest/core';
import { generateModules } from '../src/generate.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import { HTTP_ID, RESPONSE_ID, httpFiles, httpText } from './support/http-files.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { FIXTURE_TIMEOUT_MS, PACKAGES_STYLE, tscPath } from './support/templates-sql-cases.ts';
import { policyFiles } from './support/policies.ts';

const IMPORT = "import { send } from '../airlocks/http.ts';\nexport const s = send;\n";
const TRANSIENT = Object.freeze([408, 429, 500, 502, 503, 504]);
const NOW = '2026-12-05T08:49:34Z';
const FIFTY_YEARS = Date.parse('2076-12-05T08:49:34Z') - Date.parse(NOW);

const HINTS: readonly { header: string; at: string; hint?: number }[] = Object.freeze([
  { header: '2', at: NOW, hint: 2000 },
  { header: 'Sat, 05 Dec 2026 08:49:37 GMT', at: NOW, hint: 3000 },
  { header: 'Saturday, 05-Dec-26 08:49:37 GMT', at: NOW, hint: 3000 },
  { header: 'Sat Dec  5 08:49:37 2026', at: NOW, hint: 3000 },
  { header: 'Sat, 05 Dec 2026 08:49:31 GMT', at: NOW, hint: 0 },
  { header: 'Saturday, 05-Dec-76 08:49:34 GMT', at: NOW, hint: FIFTY_YEARS },
  { header: 'Sunday, 05-Dec-76 08:49:35 GMT', at: NOW, hint: 0 },
  { header: 'Saturday, 01-Jan-00 00:00:00 GMT', at: '1999-12-31T23:59:58Z', hint: 2000 },
  { header: 'Sat, 31 Dec 2016 23:59:60 GMT', at: '2016-12-31T23:59:59Z', hint: 1000 },
  { header: 'soon', at: NOW },
  { header: '-1', at: NOW },
  { header: '2026-12-05', at: NOW },
  { header: 'Tue, 31 Feb 2026 08:49:37 GMT', at: NOW },
]);

const PROBE = String.raw`
import { isTransient, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import { fakeClock } from '@better-effect/test';
import { HTTPNoResponse, HTTPStatus, send, TRANSIENT_STATUSES } from './airlocks/http.ts';
import type { HTTPDeps, HTTPFailure } from './airlocks/http.ts';
import { send as retryingSend } from './airlocks/http-retrying.ts';
import { HINTS } from './hints.ts';

declare const process: { readonly env: Record<string, string | undefined>; stdout: { write(text: string): void }; exit(code: number): never };

process.env['TZ'] = 'Pacific/Honolulu';

type Fetch = HTTPDeps['fetch'];
const TARGET = 'https://service.test/items';
const hostTurn = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });
const replies = (reply: () => Response): Fetch => () => Promise.resolve(reply());
const answers = (status: number, headers: Record<string, string> = {}): Fetch =>
  replies(() => new Response(null, { status, headers }));
const call = (fetch: Fetch, options = {}) => run(send(TARGET), { fetch }, options);

function facts(result: Result<Response, HTTPFailure>) {
  const error = result.kind === 'failure' ? result.error : undefined;
  return {
    kind: result.kind,
    name: error?.name,
    status: error !== undefined && 'status' in error ? error.status : undefined,
    transient: error === undefined ? undefined : isTransient(error),
    hinted: error !== undefined && Object.hasOwn(error, 'retryAfter'),
    retryAfter: error !== undefined && 'retryAfter' in error ? error.retryAfter : undefined,
  };
}

const statuses: Record<string, unknown> = {};
for (const status of [...TRANSIENT_STATUSES, 400, 404, 501]) {
  statuses[String(status)] = facts(await call(answers(status)));
}

const rejections = [];
for (const cause of [new TypeError('fetch failed'), new DOMException('request timed out', 'TimeoutError')]) {
  const result = await call(() => Promise.reject(cause));
  const error = result.kind === 'failure' ? result.error : undefined;
  rejections.push({ ...facts(result), sameCause: error instanceof HTTPNoResponse && error.cause === cause });
}

const clock = fakeClock({ now: Date.parse('2026-12-05T08:49:34Z') });
const startedAt = clock.now();
const calls: number[] = [];
const throttledOnce: Fetch = () => {
  calls.push(clock.now() - startedAt);
  return calls.length === 1
    ? answers(429, { 'Retry-After': '2' })(TARGET)
    : Promise.resolve(new Response('fine'));
};
const retrying = run(
  retry(send(TARGET), {
    retryOnError: isTransient,
    policy: ({ attempt }) => (attempt > 3 ? undefined : 200 * 2 ** (attempt - 1)),
  }),
  { fetch: throttledOnce },
  { clock },
);
for (let turn = 0; turn < 1_000 && clock.pending().length === 0; turn += 1) await Promise.resolve();
const armed = clock.pending().map((due) => due - startedAt);
await clock.advance(1999);
const early = calls.length;
await clock.advance(1);
const migrated = { armed, early, calls, kind: (await retrying).kind };

const hints = [];
for (const row of HINTS) {
  const at = fakeClock({ now: Date.parse(row.at) });
  hints.push(facts(await call(answers(503, { 'Retry-After': row.header }), { clock: at })));
}

let sent = 0;
const down = await call((input) => { sent += 1; return answers(503)(input); });
const once = { sent, name: facts(down).name };

async function cancelling(status: number, cancel: () => Promise<void>) {
  let started = false;
  const body = new ReadableStream({ cancel: () => { started = true; return cancel(); } });
  let seen: ReturnType<typeof facts> | undefined;
  const done = call(replies(() => new Response(body, { status }))).then((result) => {
    seen = facts(result);
  });
  await hostTurn();
  return { observed: { ...seen, started }, done };
}

const rejected = () => Promise.reject(new Error('cancel failed'));
const cancels: Record<string, unknown> = {};
cancels['clean-503'] = (await cancelling(503, () => Promise.resolve())).observed;
for (const status of [503, 404]) {
  cancels['rejects-' + String(status)] = (await cancelling(status, rejected)).observed;
  const gate = Promise.withResolvers<void>();
  const pending = await cancelling(status, () => gate.promise);
  gate.resolve();
  await pending.done;
  cancels['pending-' + String(status)] = pending.observed;
}
await hostTurn();

const response = new Response('fine');
const fine = await call(replies(() => response));
const unread = { same: fine.kind === 'ok' && fine.value === response, bodyUsed: response.bodyUsed };

const controller = new AbortController();
const stalled = call(
  (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => { reject(init.signal?.reason); }, { once: true });
    }),
  { signal: controller.signal },
);
await hostTurn();
controller.abort();
const aborted = facts(await stalled);

const bodies: string[] = [];
const readsBody: Fetch = async (input, init) => {
  bodies.push(await new Request(input, init).text());
  return new Response(null, { status: bodies.length === 1 ? 503 : 200 });
};
const post = () => new Request(TARGET, { method: 'POST', body: 'payload' });
const request = post();
const resending = await run(
  retry(send(request), {
    retryOnError: isTransient,
    policy: ({ attempt }) => (attempt > 1 ? undefined : 0),
  }),
  { fetch: readsBody },
);
const resent = { ...facts(resending), bodies, bodyUsed: request.bodyUsed };

const used = post();
await used.text();
const reused = facts(await run(send(used), { fetch: readsBody }));

async function resend(input: Request, init: { readonly body: string | null }) {
  const sentBodies: string[] = [];
  const fetch: Fetch = async (target, options) => {
    sentBodies.push(await new Request(target, options).text());
    return new Response(null, { status: sentBodies.length === 1 ? 503 : 200 });
  };
  const result = await run(
    retry(send(input, init), {
      retryOnError: isTransient,
      policy: ({ attempt }) => (attempt > 1 ? undefined : 0),
    }),
    { fetch },
  );
  return { ...facts(result), bodies: sentBodies };
}
const replaced = {
  other: await resend(used, { body: 'other' }),
  empty: await resend(used, { body: '' }),
};
const nullBody = await resend(post(), { body: null });

const given = new HTTPStatus({ status: 418 });
const thrown = await call(() => Promise.reject(given));
const wrapped = { ...facts(thrown), same: thrown.kind === 'failure' && thrown.error === given };

async function answeredOnce(status: number) {
  let count = 0;
  const fetch: Fetch = () => {
    count += 1;
    return Promise.resolve(new Response(null, { status: count === 1 ? status : 200 }));
  };
  const result = await run(retryingSend(TARGET), { fetch });
  return { sent: count, kind: result.kind };
}
const retried = { unavailable: await answeredOnce(503), missing: await answeredOnce(404) };

process.stdout.write(JSON.stringify({
  listed: TRANSIENT_STATUSES, statuses, rejections, migrated, hints, once, cancels, unread, aborted,
  resent, reused, replaced, nullBody, wrapped, retried,
}));
process.exit(0);
`;

interface Facts {
  readonly kind: string;
  readonly name?: string;
  readonly status?: number;
  readonly transient?: boolean;
  readonly hinted: boolean;
  readonly retryAfter?: number;
}

interface Resent extends Facts {
  readonly bodies: readonly string[];
}

interface Probe {
  readonly listed: readonly number[];
  readonly statuses: Readonly<Record<string, Facts>>;
  readonly rejections: readonly (Facts & { readonly sameCause: boolean })[];
  readonly migrated: {
    readonly armed: readonly number[];
    readonly early: number;
    readonly calls: readonly number[];
    readonly kind: string;
  };
  readonly hints: readonly Facts[];
  readonly once: { readonly sent: number; readonly name?: string };
  readonly cancels: Readonly<Record<string, Facts & { readonly started: boolean }>>;
  readonly unread: { readonly same: boolean; readonly bodyUsed: boolean };
  readonly aborted: Facts;
  readonly resent: Facts & { readonly bodies: readonly string[]; readonly bodyUsed: boolean };
  readonly reused: Facts;
  readonly replaced: Readonly<Record<'other' | 'empty', Resent>>;
  readonly nullBody: Resent;
  readonly wrapped: Facts & { readonly same: boolean };
  readonly retried: Readonly<
    Record<'unavailable' | 'missing', { readonly sent: number; readonly kind: string }>
  >;
}

const PROBE_KEYS: readonly string[] = Object.freeze([
  ...'listed statuses rejections migrated hints once cancels unread aborted'.split(' '),
  ...'resent reused replaced nullBody wrapped retried'.split(' '),
]);

const isProbe = (value: unknown): value is Probe =>
  typeof value === 'object' && value !== null && PROBE_KEYS.every((key) => key in value);

const withoutOptOut = (text: string): string => text.replace(/^ *retryOnError: false,\n/m, '');

let projectPromise: Promise<string> | undefined;

async function project(): Promise<string> {
  projectPromise ??= (async (): Promise<string> => {
    const dir = await makeProject({
      ...policyFiles(),
      'probe.ts': PROBE,
      'hints.ts': `export const HINTS = ${JSON.stringify(HINTS)};\n`,
      'package.json': '{"type":"module"}',
      ...httpFiles(PACKAGES_STYLE),
      'airlocks/http-retrying.ts': withoutOptOut(httpFiles(PACKAGES_STYLE)[HTTP_ID] ?? ''),
    });
    await linkWorkspace(dir, ['core', 'schedule', 'test']);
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

const failureOf = (name: string, status: number, transient: boolean) => ({
  kind: 'failure',
  name,
  status,
  transient,
});

rstest.setConfig({ testTimeout: FIXTURE_TIMEOUT_MS });
afterAll(cleanupProjects);

describe('templates-http: airlocks/http.ts', () => {
  it('[RP-17] an import of airlocks/http.ts with no file writes both files; an existing file is left alone @D-55', async () => {
    const dir = await makeProject({ 'src/a.ts': IMPORT });
    const result = await generateModules(await projectInfo(dir), ['src/a.ts'], realPorts);
    expect(result).toStrictEqual([
      { module: HTTP_ID, path: HTTP_ID, status: 'written' },
      { module: RESPONSE_ID, path: RESPONSE_ID, status: 'written' },
    ]);
    const texts = httpFiles(PACKAGES_STYLE);
    for (const id of [HTTP_ID, RESPONSE_ID]) {
      expect(await readFileText(dir, id)).toBe(
        `// better-effect template ${id} ${CLI_VERSION}\n${texts[id] ?? ''}`,
      );
    }
    const mine = await makeProject({ 'src/a.ts': IMPORT, [HTTP_ID]: '// mine\n' });
    const again = await generateModules(await projectInfo(mine), ['src/a.ts'], realPorts);
    expect(again).toStrictEqual([
      { module: HTTP_ID, path: HTTP_ID, status: 'present' },
      { module: RESPONSE_ID, path: RESPONSE_ID, status: 'written' },
    ]);
    expect(await readFileText(mine, HTTP_ID)).toBe('// mine\n');
  });

  it('[RP-18] [regression] the http template type-checks under strict @D-55', async () => {
    const checked = await realPorts.exec.run(
      execPath,
      [tscPath, '--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'],
      await project(),
    );
    expect(checked.stdout + checked.stderr).toBe('');
    expect(checked.code).toBe(0);
  });

  for (const status of TRANSIENT) {
    it(`[DL-243] a ${String(status)} response fails with HTTPUnavailable, which is transient`, async () => {
      const { listed, statuses } = await probe();
      expect(listed).toStrictEqual(TRANSIENT);
      expect(statuses[String(status)]).toMatchObject(failureOf('HTTPUnavailable', status, true));
    });
  }

  for (const status of [400, 404, 501]) {
    it(`[DL-243] a ${String(status)} response fails with HTTPStatus, which is not transient`, async () => {
      const { statuses } = await probe();
      expect(statuses[String(status)]).toMatchObject(failureOf('HTTPStatus', status, false));
    });
  }

  it('[DL-243] a network failure and a timeout fail with HTTPNoResponse, which is transient', async () => {
    const { rejections } = await probe();
    const noResponse = {
      kind: 'failure',
      name: 'HTTPNoResponse',
      transient: true,
      sameCause: true,
    };
    expect(rejections).toMatchObject([noResponse, noResponse]);
  });

  it('[DL-243] the migrated retryTransient waits the Retry-After delay, then sends again', async () => {
    const { migrated } = await probe();
    expect(migrated).toStrictEqual({ armed: [2000], early: 1, calls: [0, 2000], kind: 'ok' });
  });

  for (const [index, { header, at, hint }] of HINTS.entries()) {
    it(`[D-55] Retry-After yields the expected millisecond hint for ${header} at ${at}`, async () => {
      const { hints } = await probe();
      expect(hints[index]).toMatchObject({ name: 'HTTPUnavailable', hinted: hint !== undefined });
      expect(hints[index]?.retryAfter).toBe(hint);
    });
  }

  it('[DL-54] send alone tries once', async () => {
    const { once } = await probe();
    expect(once).toStrictEqual({ sent: 1, name: 'HTTPUnavailable' });
  });

  it('[D-55] a non-ok body starts cancellation', async () => {
    const { cancels } = await probe();
    expect(cancels['clean-503']).toMatchObject({
      ...failureOf('HTTPUnavailable', 503, true),
      started: true,
    });
  });

  for (const [status, name] of [
    [503, 'HTTPUnavailable'],
    [404, 'HTTPStatus'],
  ] as const) {
    const expected = { ...failureOf(name, status, status === 503), started: true };
    it(`[D-55] a ${String(status)} response keeps its failure if cancellation rejects`, async () => {
      const { cancels } = await probe();
      expect(cancels[`rejects-${String(status)}`]).toMatchObject(expected);
    });
    it(`[D-55] a ${String(status)} response settles while cancellation is pending`, async () => {
      const { cancels } = await probe();
      expect(cancels[`pending-${String(status)}`]).toMatchObject(expected);
    });
  }

  it('[D-55] an ok response is returned unread', async () => {
    const { unread } = await probe();
    expect(unread).toStrictEqual({ same: true, bodyUsed: false });
  });

  it('[D-55] an aborted run ends aborted, not with a failure', async () => {
    const { aborted } = await probe();
    expect(aborted).toStrictEqual({ kind: 'aborted', hinted: false });
  });

  it('[HTR-01] a retried Request with a body sends the same body on the second attempt @DL-243', async () => {
    const { resent } = await probe();
    expect(resent).toStrictEqual({
      kind: 'ok',
      hinted: false,
      bodies: ['payload', 'payload'],
      bodyUsed: false,
    });
  });

  it('[HTR-02] [regression] a Request whose body was already read fails with HTTPNoResponse @DL-243', async () => {
    const { reused } = await probe();
    expect(reused).toStrictEqual({
      kind: 'failure',
      name: 'HTTPNoResponse',
      transient: true,
      hinted: false,
    });
  });

  it('[HTR-03] [regression] a used Request with a new init.body sends that body on each attempt @DL-243', async () => {
    const { replaced } = await probe();
    const sentTwice = (body: string) => ({ kind: 'ok', hinted: false, bodies: [body, body] });
    expect(replaced).toStrictEqual({ other: sentTwice('other'), empty: sentTwice('') });
  });

  it('[HTR-04] a retried Request with a null init.body sends its own body on each attempt @DL-243', async () => {
    const { nullBody } = await probe();
    expect(nullBody).toStrictEqual({ kind: 'ok', hinted: false, bodies: ['payload', 'payload'] });
  });

  it('[HTR-05] [regression] a status failure thrown by the given fetch stays that failure @DL-243', async () => {
    const { wrapped } = await probe();
    expect(wrapped).toStrictEqual({
      ...failureOf('HTTPStatus', 418, false),
      hinted: false,
      same: true,
    });
  });

  it('[HTR-06] [regression] with the retry opt-out removed, send repeats a 503 and not a 404 @DL-54', async () => {
    const { retried } = await probe();
    expect(retried).toStrictEqual({
      unavailable: { sent: 2, kind: 'ok' },
      missing: { sent: 1, kind: 'failure' },
    });
  });

  it('[RP-01] [regression] the template names its transient statuses and holds no retry number, no platform error name and no comment', () => {
    for (const importStyle of ['packages', 'kit'] as const) {
      const text = httpText({ importStyle, extension: '.ts' });
      expect(text).toContain(
        'export const TRANSIENT_STATUSES = [408, 429, 500, 502, 503, 504] as const;',
      );
      expect(text).toContain('retryOnError: false');
      expect(text).toContain('times: network.times');
      expect(text).toContain('policy: network.policy');
      expect(text).toContain('op<');
      expect(text).toContain("'http.send'");
      expect(text.split('readonly transient = true')).toHaveLength(3);
      expect(text.split('readonly transient = false')).toHaveLength(2);
      const withoutPolicyFields = text
        .replace('times: network.times', '')
        .replace('policy: network.policy', '');
      for (const banned of [
        'times',
        'delay',
        'policy',
        'NetworkError',
        'TimeoutError',
        '_tag',
        '//',
        '/*',
      ]) {
        expect(withoutPolicyFields, banned).not.toContain(banned);
      }
    }
  });
});
