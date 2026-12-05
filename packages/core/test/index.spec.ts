import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_RELEASE_DEADLINE_MS,
  NamedError,
  TimeoutLimitError,
  airlock,
  all,
  asResult,
  op,
  recover,
  resource,
  run,
  settle,
  timeout,
} from '../src/index.ts';
import type { Clock, ErrorOf, Op, Result } from '../src/index.ts';
import { AbandonedWork, scope } from '../../kernel/src/scope.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { classifyingAirlock } from '../../kernel/test/support/classifying-airlock.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  parseJsonObject,
  pathExists,
  readJson,
  readText,
  typescriptFilesUnder,
} from '../../kernel/test/support/files.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { runNode } from '../../kernel/test/support/node-child.ts';
import {
  flush,
  flushAll,
  throwNow,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { COMPILE_TIMEOUT_MS, compileScratch } from '../../kernel/test/support/scratch-compile.ts';
import type { ScratchProject } from '../../kernel/test/support/scratch-compile.ts';

const CORE_DIR = fileURLToPath(new URL('..', import.meta.url));
const ENTRY_PATH = join(CORE_DIR, 'src', 'index.ts');
const DIST_PATH = join(CORE_DIR, 'dist', 'index.js');
const SMOKE_PATH = join(CORE_DIR, 'test', 'smoke.ts');
const PACKAGE_PATH = join(CORE_DIR, 'package.json');
const REPOSITORY_DIR = join(CORE_DIR, '..', '..');
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: join(CORE_DIR, 'node_modules'),
  typetestConfigPath: join(CORE_DIR, 'test', 'tsconfig.typetest.json'),
  baseConfigPath: join(REPOSITORY_DIR, 'tsconfig.base.json'),
  tscPath: join(REPOSITORY_DIR, 'node_modules', 'typescript', 'lib', 'tsc.js'),
};
const STUBBORN_ABANDON_MS = 100;
const ENTRY_NAME_COUNT = 36;

const CONSTANT_TYPES: ReadonlyMap<string, string> = new Map([
  ['AIRLOCK_RETRY_BASE', 'number'],
  ['AIRLOCK_RETRY_FACTOR', 'number'],
  ['AIRLOCK_RETRY_MAX_DELAY', 'number'],
  ['AIRLOCK_RETRY_TIMES', 'number'],
  ['DEFAULT_ABANDON_AFTER', 'number'],
  ['DEFAULT_ON_EXIT', 'string'],
  ['DEFAULT_RELEASE_DEADLINE_MS', 'number'],
]);

const SOURCE_BINDINGS: [string, 'airlock' | 'scope'][] = [
  ['AIRLOCK_RETRY_BASE', 'airlock'],
  ['AIRLOCK_RETRY_FACTOR', 'airlock'],
  ['AIRLOCK_RETRY_MAX_DELAY', 'airlock'],
  ['AIRLOCK_RETRY_TIMES', 'airlock'],
  ['AbandonedWork', 'scope'],
  ['DEFAULT_ABANDON_AFTER', 'scope'],
  ['DEFAULT_ON_EXIT', 'scope'],
  ['scope', 'scope'],
];

const REMOVED_NAMES: readonly string[] = [
  'runOrThrow',
  'OpFailure',
  'fromPromise',
  'TYPED_FAILURE_MESSAGE',
  'START_SETTLE_TURNS',
];

const INTERNAL_NAMES: readonly string[] = [
  'FailSignal',
  'invoke',
  'NEVER_ABORTED_SIGNAL',
  'DEFAULT_CONCURRENCY',
  'MAX_SYNC_DEPTH',
  'LOSER_ABORT_MESSAGE',
  'linkAbort',
  'combine',
  'settleTurns',
  'REAL_CLOCK',
  'INVALID_ON_EXIT_MESSAGE',
  'INVALID_ABANDON_AFTER_MESSAGE',
];

const TYPE_CONSUMER = [
  "import type { FailureClass, ScopeOptions } from '../../src/index.ts';",
  "import type { FailureClass as AirlockFailureClass } from '../../../kernel/src/airlock.ts';",
  "import type { ScopeOptions as ScopeModuleOptions } from '../../../kernel/src/scope.ts';",
  "import { expectEqual } from '../../../kernel/test/support/expect-type.ts';",
  '',
  'expectEqual<FailureClass, AirlockFailureClass>();',
  'expectEqual<ScopeOptions, ScopeModuleOptions>();',
  '',
].join('\n');

const WAVE_A_NAMES = [
  'AIRLOCK_RETRY_BASE',
  'AIRLOCK_RETRY_FACTOR',
  'AIRLOCK_RETRY_MAX_DELAY',
  'AIRLOCK_RETRY_TIMES',
  'AbandonedWork',
  'DEFAULT_ABANDON_AFTER',
  'DEFAULT_ON_EXIT',
  'DEFAULT_RELEASE_DEADLINE_MS',
  'NamedError',
  'TimeoutLimitError',
  'airlock',
  'all',
  'allSettled',
  'any',
  'asResult',
  'err',
  'idempotent',
  'isTransient',
  'map',
  'mapError',
  'ok',
  'op',
  'orElse',
  'provide',
  'race',
  'recover',
  'resource',
  'run',
  'scope',
  'settle',
  'shield',
  'tap',
  'timeout',
  'unreachable',
  'unwrap',
  'yieldNow',
];

async function namespace(): Promise<Record<string, unknown>> {
  return { ...(await import('../src/index.ts')) };
}

function moduleUrl(path: string): string {
  return JSON.stringify(pathToFileURL(path).href);
}

interface User {
  readonly id: string;
  readonly admin: boolean;
}

interface Db {
  query(
    sql: string,
    args: readonly unknown[],
    options: { readonly signal: AbortSignal },
  ): Promise<readonly unknown[]>;
}

function isUserRow(row: unknown): row is User {
  return (
    typeof row === 'object' &&
    row !== null &&
    'id' in row &&
    typeof row.id === 'string' &&
    'admin' in row &&
    typeof row.admin === 'boolean'
  );
}

function errors() {
  class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}
  class DbError extends NamedError('DbError')<{ readonly cause: unknown }> {}
  class Forbidden extends NamedError('Forbidden') {}
  return { NotFound, DbError, Forbidden };
}

function fakeDb(rows: Record<string, readonly unknown[] | Error>): Db {
  return {
    query(_sql, args) {
      const key = String(args[0]);
      const found = rows[key];
      if (found instanceof Error) return Promise.reject(found);
      return Promise.resolve(found ?? []);
    },
  };
}

function userFixtures() {
  const { NotFound, DbError, Forbidden } = errors();
  type NotFoundError = InstanceType<typeof NotFound>;
  type DbFailure = InstanceType<typeof DbError>;
  type ForbiddenError = InstanceType<typeof Forbidden>;
  const dbCall = classifyingAirlock((cause) => new DbError({ cause }));
  const decodeUser = (row: unknown) =>
    op('decodeUser')(() =>
      isUserRow(row)
        ? Promise.resolve(row)
        : throwNow(new Error('users row has an unexpected shape')),
    );
  const loadUser = (id: string) =>
    op<{ errors: NotFoundError | DbFailure; deps: { db: Db } }>('loadUser')(async (ctx) => {
      const rows = await ctx.use(dbCall((signal) => ctx.deps.db.query('select', [id], { signal })));
      if (rows.length === 0) return ctx.fail(new NotFound({ id }));
      return ctx.use(decodeUser(rows[0]));
    });
  const adminPage = (id: string) =>
    op<{
      errors: NotFoundError | DbFailure | ForbiddenError;
      deps: { db: Db };
    }>('adminPage')(async (ctx) => {
      const user = await ctx.use(loadUser(id));
      if (!user.admin) return ctx.fail(new Forbidden());
      return { user, at: ctx.now() };
    });
  const page = (id: string) => recover(adminPage(id), { Forbidden: () => '/login' as const });
  return { NotFound, DbError, Forbidden, loadUser, adminPage, page };
}

describe('core/index', () => {
  it('[new] the entry exports exactly the 36 runtime names', async () => {
    const keys = Object.keys(await namespace()).sort();
    expect(keys).toEqual([...WAVE_A_NAMES].sort());
    expect(keys).toHaveLength(ENTRY_NAME_COUNT);
  });

  it('[new] isTransient is the binding of the airlock module', async () => {
    const own: unknown = Reflect.get(await import('../../kernel/src/airlock.ts'), 'isTransient');
    expect(typeof own).toBe('function');
    expect(Reflect.get(await namespace(), 'isTransient')).toBe(own);
  });

  for (const [name, module] of SOURCE_BINDINGS) {
    it(`[PS-01] ${name} is the binding of the ${module} module`, async () => {
      const source: Record<string, unknown> = {
        ...(module === 'airlock'
          ? await import('../../kernel/src/airlock.ts')
          : await import('../../kernel/src/scope.ts')),
      };
      expect(source[name]).toBeDefined();
      expect((await namespace())[name]).toBe(source[name]);
    });
  }

  for (const removed of REMOVED_NAMES) {
    it(`[new] removed names are not exported: ${removed}`, async () => {
      const ns = await namespace();
      expect(Object.keys(ns)).not.toContain(removed);
      expect(Object.keys(ns)).toContain('run');
    });
  }

  it('[new] there is no default export and no namespace object', async () => {
    const ns = await namespace();
    expect(Object.keys(ns)).not.toContain('default');
    expect(Object.keys(ns).length).toBeGreaterThan(2);
    for (const [name, value] of Object.entries(ns)) {
      expect(typeof value, name).toBe(CONSTANT_TYPES.get(name) ?? 'function');
    }
  });

  for (const internal of INTERNAL_NAMES) {
    it(`[new] internal helpers and defaults are not exported: ${internal}`, async () => {
      const ns = await namespace();
      expect(Object.keys(ns)).not.toContain(internal);
      expect(Object.keys(ns)).toContain('run');
    });
  }

  it('[new] the public release bound is the number 30000', () => {
    expect(DEFAULT_RELEASE_DEADLINE_MS).toBe(30000);
    expect(typeof DEFAULT_RELEASE_DEADLINE_MS).toBe('number');
  });

  it('[new] every exported default constant is a named constant with its documented value', async () => {
    const ns = await namespace();
    const constants = Object.entries(ns)
      .filter(([, value]) => typeof value !== 'function')
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    expect(constants).toEqual([
      ['AIRLOCK_RETRY_BASE', 100],
      ['AIRLOCK_RETRY_FACTOR', 2],
      ['AIRLOCK_RETRY_MAX_DELAY', 2000],
      ['AIRLOCK_RETRY_TIMES', 3],
      ['DEFAULT_ABANDON_AFTER', Infinity],
      ['DEFAULT_ON_EXIT', 'abort'],
      ['DEFAULT_RELEASE_DEADLINE_MS', 30000],
    ]);
  });

  it('[new] classes are real classes', () => {
    const timeoutError = new TimeoutLimitError({ ms: 5 });
    expect(timeoutError).toBeInstanceOf(Error);
    expect(timeoutError).toBeInstanceOf(TimeoutLimitError);
    class X extends NamedError('X') {}
    const instance = new X();
    expect(instance).toBeInstanceOf(Error);
    expect(instance.name).toBe('X');
  });

  it('[new] type-only names are not runtime keys', async () => {
    const keys = Object.keys(await namespace());
    expect(keys).toContain('run');
    for (const name of [
      'Op',
      'Result',
      'Result',
      'Scope',
      'Task',
      'Clock',
      'RunContext',
      'OpContext',
      'Resource',
      'Airlock',
      'SleepOptions',
      'ScopeOptions',
      'FailureClass',
    ]) {
      expect(keys).not.toContain(name);
    }
  });

  it(
    '[PS-02] the scope options and failure class types are importable from the entry',
    () => {
      expect(compileScratch(SCRATCH_PROJECT, TYPE_CONSUMER)).toEqual({ status: 0, codes: [] });
    },
    COMPILE_TIMEOUT_MS,
  );

  it('[new] the entry file has no wildcard re-export and no namespace import', () => {
    const text = readText(ENTRY_PATH);
    expect(text).not.toMatch(/export\s+(type\s+)?\*/);
    expect(text).not.toMatch(/import\s+\*\s+as/);
    const exportLines = text.split('\n').filter((line) => line.startsWith('export'));
    expect(exportLines.length).toBeGreaterThan(0);
    for (const line of exportLines) {
      expect(line).toMatch(/^export (type )?\{/);
    }
    for (const name of WAVE_A_NAMES) expect(text).toContain(name);
  });

  it('[new] importing the entry has no side effects', () => {
    const child = runNode(['--input-type=module', '-e', `await import(${moduleUrl(ENTRY_PATH)});`]);
    expect(child.stdout).toBe('');
    expect(child.stderr).toBe('');
    expect(child.status).toBe(0);
    const listed = runNode([
      '--input-type=module',
      '-e',
      `const ns = await import(${moduleUrl(ENTRY_PATH)}); process.stdout.write(Object.keys(ns).length.toString());`,
    ]);
    expect(listed.stdout).toBe(String(ENTRY_NAME_COUNT));
  });

  it('[new] the built entry has no side effects either', () => {
    expect(readJson(PACKAGE_PATH)['sideEffects']).toBe(false);
    if (!pathExists(DIST_PATH)) return;
    const child = runNode([
      '--input-type=module',
      '-e',
      `const ns = await import(${moduleUrl(DIST_PATH)}); process.stdout.write(JSON.stringify({ count: Object.keys(ns).length, active: process.getActiveResourcesInfo() }));`,
    ]);
    expect(child.stderr).toBe('');
    expect(child.status).toBe(0);
    const report = parseJsonObject(child.stdout);
    expect(report['active']).not.toContain('Timeout');
    expect(report['active']).not.toContain('Immediate');
  });

  it('[new] PR 55 style import works with the phase 3 names', async () => {
    for (const fn of [op, run, airlock, recover, timeout, all, NamedError]) {
      expect(typeof fn).toBe('function');
    }
    const ns = await import('../src/index.ts');
    // @ts-expect-error -- fromPromise is not exported any more
    expect(ns.fromPromise).toBeUndefined();
    // @ts-expect-error -- runOrThrow is not exported any more
    expect(ns.runOrThrow).toBeUndefined();
    const outcome = await run(op('index-618')(() => Promise.resolve(1)));
    expect(outcome).toEqual({ kind: 'ok', value: 1 });
  });

  it('[new] the package has only the root entry', () => {
    const exportsMap = readJson(PACKAGE_PATH)['exports'];
    expect(typeof exportsMap).toBe('object');
    const keys = Object.keys(exportsMap as Record<string, unknown>).filter(
      (key) => key !== './package.json',
    );
    expect(keys).toEqual(['.']);
    expect(keys.some((key) => key.startsWith('./'))).toBe(false);
  });

  it('[new] ex1 declared errors and deps, recover removes the handled tag', async () => {
    const { NotFound, DbError, page } = userFixtures();
    const db = fakeDb({
      '42': [{ id: '42', admin: false }],
      none: [],
      boom: new Error('down'),
    });
    expect(await run(page('42'), { db })).toEqual({
      kind: 'ok',
      value: '/login',
    });
    const missing = await run(page('none'), { db });
    expect(missing).toEqual({
      kind: 'failure',
      error: new NotFound({ id: 'none' }),
    });
    if (missing.kind === 'failure') expect(missing.error).toBeInstanceOf(NotFound);
    const boom = await run(page('boom'), { db });
    expect(boom.kind).toBe('failure');
    if (boom.kind === 'failure') {
      expect(boom.error).toBeInstanceOf(DbError);
      expect(boom.error).toHaveProperty('cause', new Error('down'));
    }
  });

  it('[new] ex1 a row of the wrong shape is a defect, not a typed failure', async () => {
    const { page } = userFixtures();
    const outcome = await run(page('bad'), {
      db: fakeDb({ bad: [{ id: 7 }] }),
    });
    expect(outcome.kind).toBe('defect');
    if (outcome.kind === 'defect') {
      expect(outcome.defect).toBeInstanceOf(Error);
      expect(outcome.defect).toHaveProperty('message', 'users row has an unexpected shape');
    }
  });

  it('[new] ex1 an admin user passes through', async () => {
    const { adminPage } = userFixtures();
    const clock: Clock = { now: () => 1000, sleep: () => Promise.resolve() };
    const outcome = await run(
      adminPage('1'),
      { db: fakeDb({ '1': [{ id: '1', admin: true }] }) },
      { clock },
    );
    expect(outcome).toEqual({
      kind: 'ok',
      value: { user: { id: '1', admin: true }, at: 1000 },
    });
  });

  describe('ex2 the edge switches on the outcome kind', () => {
    interface Reply {
      readonly status: number;
      readonly body?: unknown;
    }
    async function handler(
      target: Op<unknown, { readonly name: string }>,
      signal: AbortSignal,
      report: (error: unknown) => void,
    ): Promise<Reply> {
      const outcome = await run(target, {}, { signal });
      switch (outcome.kind) {
        case 'ok':
          return { status: 200, body: outcome.value };
        case 'failure':
          return { status: outcome.error.name === 'NotFound' ? 404 : 503 };
        case 'aborted':
          return { status: 499 };
        case 'defect':
          report(outcome.defect);
          return { status: 500 };
        default:
          return outcome satisfies never;
      }
    }

    const bug = new Error('bug');
    const endings: readonly (readonly [string, () => Op<unknown, { readonly name: string }>])[] = [
      ['with a value', () => op('index-706')(() => Promise.resolve('v'))],
      [
        'with NotFound',
        () => {
          const { NotFound } = errors();
          return op<{ errors: InstanceType<typeof NotFound> }>('index-711')((ctx) =>
            ctx.fail(new NotFound({ id: 'x' })),
          );
        },
      ],
      [
        'with DbError',
        () => {
          const { DbError } = errors();
          return op<{ errors: InstanceType<typeof DbError> }>('index-720')((ctx) =>
            ctx.fail(new DbError({ cause: 1 })),
          );
        },
      ],
      [
        'because the request signal is aborted',
        () => op('index-727')((ctx) => untilAborted(ctx.signal)),
      ],
      ['with a defect Error("bug")', () => throwing(bug)],
    ];
    const expected: readonly Reply[] = [
      { status: 200, body: 'v' },
      { status: 404 },
      { status: 503 },
      { status: 499 },
      { status: 500 },
    ];

    for (const [index, [label, build]] of endings.entries()) {
      const reply = expected[index];
      it(`[new] the handler maps the ending ${label}`, async () => {
        const controller = abortController();
        if (label.startsWith('because')) controller.abort('stop');
        const reported: unknown[] = [];
        const result = await handler(build(), controller.signal, (e) => reported.push(e));
        expect(result).toEqual(reply);
        if (reply?.status === 500) expect(reported[0]).toBe(bug);
        else expect(reported).toEqual([]);
      });
    }

    it('[new] ex2 run never rejects for any ending and the switch is exhaustive', async () => {
      const controller = abortController();
      controller.abort('stop');
      const { NotFound } = errors();
      const failing = op<{ errors: InstanceType<typeof NotFound> }>('failing')((ctx) =>
        ctx.fail(new NotFound({ id: 'x' })),
      );
      const outcomes = [
        await run(op('index-767')(() => Promise.resolve(1))),
        await run(failing),
        await run(throwing(new Error('bug'))),
        await run(
          op('index-775')(() => Promise.resolve(1)),
          {},
          { signal: controller.signal },
        ),
      ];
      expect(outcomes.map((o) => o.kind)).toEqual(['ok', 'failure', 'defect', 'aborted']);
    });
  });

  describe('ex3 compensation', () => {
    interface Payments {
      charge(orderId: string, options: { readonly signal: AbortSignal }): Promise<string>;
      refund(chargeId: string): Promise<void>;
    }
    function ex3() {
      class ChargeFailed extends NamedError('ChargeFailed')<{
        readonly cause: unknown;
      }> {}
      class OutOfStock extends NamedError('OutOfStock')<{
        readonly sku: string;
      }> {}
      type ChargeFailure = InstanceType<typeof ChargeFailed>;
      type Stock = InstanceType<typeof OutOfStock>;
      const refunds: string[] = [];
      const chargeCall = classifyingAirlock((cause) => new ChargeFailed({ cause }));
      const charge = (orderId: string) =>
        op<{ errors: ChargeFailure; deps: { pay: Payments } }>('charge')((ctx) =>
          ctx.use(chargeCall((signal) => ctx.deps.pay.charge(orderId, { signal }))),
        );
      const pay: Payments = {
        charge: () => Promise.resolve('ch-1'),
        refund: (chargeId) => {
          refunds.push(chargeId);
          return Promise.resolve();
        },
      };
      const placeOrder = (orderId: string, reserve: (id: string) => Op<void, Stock>) =>
        op<{ errors: ChargeFailure | Stock; deps: { pay: Payments } }>('index-808')(async (ctx) => {
          const chargeId = await ctx.use(charge(orderId));
          const reserved = await ctx.use(settle(reserve(orderId)));
          if (reserved.kind !== 'ok') await ctx.deps.pay.refund(chargeId);
          switch (reserved.kind) {
            case 'ok':
              return { orderId, chargeId };
            case 'failure':
              return ctx.fail(reserved.error);
            case 'defect':
              return throwNow(reserved.defect);
            case 'aborted':
              return throwNow(reserved.reason);
            default:
              return reserved satisfies never;
          }
        });
      const tryCharge = (orderId: string) =>
        op<{ deps: { pay: Payments } }>('tryCharge')(async (ctx) => {
          const r = await ctx.use(asResult(charge(orderId)));
          if (r.kind === 'failure') return { paid: false as const, why: r.error.name };
          if (r.kind !== 'ok') return throwNow(new Error(`unexpected ${r.kind}`));
          return { paid: true as const, chargeId: r.value };
        });
      return {
        ChargeFailed,
        OutOfStock,
        refunds,
        pay,
        placeOrder,
        tryCharge,
        charge,
      };
    }

    it('[new] ex3 placeOrder compensates with a refund when reserve fails', async () => {
      const { OutOfStock, refunds, pay, placeOrder } = ex3();
      const outcome = await run(
        placeOrder('o1', () =>
          op<{ errors: InstanceType<typeof OutOfStock> }>('index-841')((ctx) =>
            ctx.fail(new OutOfStock({ sku: 's1' })),
          ),
        ),
        { pay },
      );
      expect(outcome).toEqual({
        kind: 'failure',
        error: new OutOfStock({ sku: 's1' }),
      });
      expect(refunds).toEqual(['ch-1']);
    });

    it('[new] ex3 refund also happens for a defect of reserve', async () => {
      const { refunds, pay, placeOrder } = ex3();
      const crash = new Error('db-crash');
      const outcome = await run(
        placeOrder('o1', () => throwing(crash)),
        { pay },
      );
      expect(refunds).toEqual(['ch-1']);
      expect(outcome).toEqual({ kind: 'defect', defect: crash });
      if (outcome.kind === 'defect') expect(outcome.defect).toBe(crash);
    });

    it('[new] ex3 refund also happens for an abort of reserve', async () => {
      const { refunds, pay, placeOrder } = ex3();
      const controller = abortController();
      const pending = run(
        placeOrder('o1', () => op('index-871')((ctx) => untilAborted(ctx.signal))),
        { pay },
        { signal: controller.signal },
      );
      await flush();
      controller.abort('stop');
      expect(await pending).toEqual({ kind: 'aborted', reason: 'stop' });
      expect(refunds).toEqual(['ch-1']);
    });

    it('[new] ex3 refund is not called when reserve succeeds', async () => {
      const { refunds, pay, placeOrder } = ex3();
      const outcome = await run(
        placeOrder('o1', () => op('index-884')(() => Promise.resolve(undefined))),
        { pay },
      );
      expect(outcome).toEqual({
        kind: 'ok',
        value: { orderId: 'o1', chargeId: 'ch-1' },
      });
      expect(refunds).toEqual([]);
    });

    const chargeBehaviours = [
      ['resolves "ch-9"', () => Promise.resolve('ch-9'), { paid: true, chargeId: 'ch-9' }],
      [
        'rejects with Error("x")',
        () => Promise.reject(new Error('x')),
        { paid: false, why: 'ChargeFailed' },
      ],
    ] as const;
    for (const [label, behave, value] of chargeBehaviours) {
      it(`[new] ex3 tryCharge turns the typed failure into data: ${label}`, async () => {
        const { tryCharge } = ex3();
        const pay: Payments = {
          charge: behave,
          refund: () => Promise.resolve(),
        };
        expect(await run(tryCharge('o1'), { pay })).toEqual({
          kind: 'ok',
          value,
        });
      });
    }

    it('[new] ex3 tryCharge still reports a defect as a defect', async () => {
      const m = { code: 1 };
      const classifier = classifyingAirlock((): never => throwNow(m));
      const target = op('target')((ctx) =>
        ctx.use(asResult(classifier(() => Promise.reject(new Error('x'))))),
      );
      const outcome = await run(target);
      expect(outcome.kind).toBe('defect');
      if (outcome.kind === 'defect') expect(outcome.defect).toBe(m);
    });
  });

  describe('ex4 concurrency', () => {
    function ex4(delays: Record<string, number>, firstDelay = 0) {
      const { NotFound } = errors();
      type NotFoundError = InstanceType<typeof NotFound>;
      type DbFailure = InstanceType<ReturnType<typeof errors>['DbError']>;
      const log = {
        inFlight: 0,
        peak: 0,
        stopped: [] as string[],
        aborted: [] as string[],
      };
      const loadUser = (id: string, ms: number | undefined = delays[id]) =>
        op<{ errors: NotFoundError | DbFailure }>('index-930')(async (ctx) => {
          log.inFlight += 1;
          log.peak = Math.max(log.peak, log.inFlight);
          using finalizers = new DisposableStack();
          finalizers.defer(() => {
            log.inFlight -= 1;
            log.stopped.push(id);
            if (ctx.signal.aborted) log.aborted.push(id);
          });
          if (id === 'b-fails') return ctx.fail(new NotFound({ id }));
          await ctx.sleep(ms ?? 0);
          return { id };
        });
      const dashboard = (ids: readonly string[]) =>
        op<{ errors: NotFoundError | DbFailure }>('dashboard')(async (ctx) => {
          const users = await ctx.use(
            all(
              ids.map((id) => loadUser(id)),
              { concurrency: 4 },
            ),
          );
          const bounded = timeout(loadUser(ids[0] ?? '', firstDelay), 2000);
          const guarded = recover(bounded, { TimeoutLimitError: () => undefined });
          const first = await ctx.use(guarded);
          return { users, first };
        });
      return { NotFound, log, loadUser, dashboard };
    }

    it('[new] ex4 dashboard runs ops with bounded concurrency in input order', async () => {
      const { log, dashboard } = ex4({ a: 10, b: 5, c: 1 });
      const clock = manualClock();
      const pending = run(dashboard(['a', 'b', 'c']), {}, { clock });
      await clock.advance(10);
      await clock.advance(10);
      const outcome = await pending;
      expect(outcome.kind).toBe('ok');
      if (outcome.kind === 'ok') {
        expect(outcome.value.users).toEqual([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
      }
      expect(log.peak).toBeLessThanOrEqual(4);
    });

    it('[new] ex4 timeout is handled by tag with a fallback value', async () => {
      const { log, dashboard } = ex4({ slow: 0 }, 5000);
      const clock = manualClock();
      const pending = run(dashboard(['slow']), {}, { clock });
      await clock.advance(2000);
      const outcome = await pending;
      expect(outcome.kind).toBe('ok');
      if (outcome.kind === 'ok') expect(outcome.value.first).toBeUndefined();
      expect(log.stopped).toContain('slow');
      expect(log.inFlight).toBe(0);
    });

    it('[new] ex4 one failing id fails the whole dashboard and the others are aborted', async () => {
      const { NotFound, log, dashboard } = ex4({ a: 100, c: 100 });
      const clock = manualClock();
      const outcome = await run(dashboard(['a', 'b-fails', 'c']), {}, { clock });
      expect(outcome).toEqual({
        kind: 'failure',
        error: new NotFound({ id: 'b-fails' }),
      });
      expect(log.aborted.sort()).toEqual(['a', 'c']);
    });

    it('[PS-03] ex4 the dashboard loads run as children of a scope from the entry', async () => {
      expect((await namespace())['scope']).toBe(scope);
      const { loadUser } = ex4({ a: 10, b: 5, c: 1 });
      type LoadError = ErrorOf<ReturnType<typeof loadUser>>;
      const sizes: number[] = [];
      const dashboard = scope<readonly Result<{ id: string }, LoadError>[], LoadError>(
        async (group) => {
          const tasks = ['a', 'b', 'c'].map((id) => group.spawn(loadUser(id)));
          sizes.push(group.size);
          const results: Result<{ id: string }, LoadError>[] = [];
          for (const task of tasks) results.push(await task.done);
          return results;
        },
        { onExit: 'join' },
      );
      const clock = manualClock();
      const pending = run(dashboard, {}, { clock });
      await clock.advance(10);
      expect(await pending).toEqual({
        kind: 'ok',
        value: [
          { kind: 'ok', value: { id: 'a' } },
          { kind: 'ok', value: { id: 'b' } },
          { kind: 'ok', value: { id: 'c' } },
        ],
      });
      expect(sizes).toEqual([3]);
    });

    it('[PS-04] AbandonedWork from the entry is the defect of an abandoned scope', async () => {
      expect((await namespace())['AbandonedWork']).toBe(AbandonedWork);
      const gate = deferred<undefined>();
      const stuck = op('stuck')(async () => {
        await gate.promise;
        return 'late';
      });
      const target = scope(
        (group) => {
          group.spawn(stuck);
          return Promise.resolve(1);
        },
        { onExit: 'abort', abandonAfter: STUBBORN_ABANDON_MS },
      );
      const clock = manualClock();
      const pending = run(target, {}, { clock });
      await flushAll();
      await clock.advance(STUBBORN_ABANDON_MS);
      const outcome = await pending;
      expect(outcome.kind).toBe('defect');
      if (outcome.kind === 'defect') {
        expect(outcome.defect).toBeInstanceOf(AbandonedWork);
        expect(outcome.defect).toMatchObject({ names: ['stuck'], ms: STUBBORN_ABANDON_MS });
      }
      gate.resolve(undefined);
      await flush();
    });
  });

  describe('ex5 resources', () => {
    interface Conn {
      query(signal: AbortSignal): Promise<number>;
      close(): Promise<void>;
    }
    function ex5(dial: (signal: AbortSignal) => Promise<Conn>) {
      class ConnectFailed extends NamedError('ConnectFailed')<{
        readonly cause: unknown;
      }> {}
      const connect = classifyingAirlock((cause) => new ConnectFailed({ cause }))(dial);
      const countUsers = op<{ errors: InstanceType<typeof ConnectFailed> }>('countUsers')(async (
        ctx,
      ) => {
        await using lease = await ctx.use(resource(connect, (conn) => conn.close()));
        return await lease.value.query(ctx.signal);
      });
      return { ConnectFailed, countUsers };
    }
    function conn(query: (signal: AbortSignal) => Promise<number>) {
      const closed = { count: 0 };
      const value: Conn = {
        query,
        close: () => {
          closed.count += 1;
          return Promise.resolve();
        },
      };
      return { closed, value };
    }

    it('[new] ex5 connect releases the connection once after countUsers', async () => {
      const c = conn(() => Promise.resolve(3));
      const { countUsers } = ex5(() => Promise.resolve(c.value));
      expect(await run(countUsers)).toEqual({ kind: 'ok', value: 3 });
      expect(c.closed.count).toBe(1);
    });

    it('[new] ex5 close runs when the query rejects (defect)', async () => {
      const boom = new Error('q');
      const c = conn(() => Promise.reject(boom));
      const { countUsers } = ex5(() => Promise.resolve(c.value));
      expect(await run(countUsers)).toEqual({ kind: 'defect', defect: boom });
      expect(c.closed.count).toBe(1);
    });

    it('[new] ex5 close runs when the run is aborted', async () => {
      const c = conn((signal) => untilAborted(signal));
      const { countUsers } = ex5(() => Promise.resolve(c.value));
      const controller = abortController();
      const pending = run(countUsers, {}, { signal: controller.signal });
      await flush();
      controller.abort('stop');
      expect(await pending).toEqual({ kind: 'aborted', reason: 'stop' });
      expect(c.closed.count).toBe(1);
    });

    it('[new] ex5 a failed dial is a typed ConnectFailed and nothing is closed', async () => {
      const c = conn(() => Promise.resolve(1));
      const refused = new Error('refused');
      const { ConnectFailed, countUsers } = ex5(() => Promise.reject(refused));
      const outcome = await run(countUsers);
      expect(outcome.kind).toBe('failure');
      if (outcome.kind === 'failure') {
        expect(outcome.error).toBeInstanceOf(ConnectFailed);
        expect(outcome.error).toHaveProperty('cause', refused);
      }
      expect(c.closed.count).toBe(0);
    });
  });

  it('[new] ex6 poll runs on a manual clock without real waiting', async () => {
    const time = { now: 0 };
    const clock: Clock = {
      now: () => time.now,
      sleep: (ms) => {
        time.now += ms;
        return Promise.resolve();
      },
      monotonic: () => time.now,
    };
    const poll = op('poll')(async (ctx) => {
      const started = ctx.now();
      await ctx.sleep(5 * 60000);
      return ctx.now() - started;
    });
    const began = performance.now();
    expect(await run(poll, {}, { clock })).toEqual({
      kind: 'ok',
      value: 300000,
    });
    expect(performance.now() - began).toBeLessThan(1000);
  });

  it('[new] ex6 a run without a clock uses the real one and still works', async () => {
    const measured = op('measured')(async (ctx) => {
      const started = ctx.now();
      await ctx.sleep(1);
      return ctx.now() - started;
    });
    const outcome = await run(measured);
    expect(outcome.kind).toBe('ok');
    if (outcome.kind === 'ok') expect(outcome.value).toBeGreaterThanOrEqual(0);
  });

  it('[new] the package runs under native type stripping with no loader and no build', () => {
    const child = runNode([SMOKE_PATH]);
    expect(child.status).toBe(0);
    expect(child.stdout).toContain('core smoke ok');
    expect(child.stderr).toBe('');
  });

  it('[new] any mismatch in the smoke file makes the child exit non-zero', () => {
    const child = runNode([SMOKE_PATH], { env: { CORE_SMOKE_BREAK: '1' } });
    expect(child.status).toBe(1);
    expect(child.stdout).not.toContain('core smoke ok');
  });

  it('[new] running under an older Node without disposal support is not supported', () => {
    expect(readJson(PACKAGE_PATH)['engines']).toEqual({ node: '>=24' });
    for (const file of typescriptFilesUnder(join(CORE_DIR, 'src'))) {
      const text = readText(file);
      expect(text).not.toMatch(/Symbol\.asyncDispose\s*=[^=]/);
      expect(text).not.toMatch(/Symbol\.dispose\s*=[^=]/);
      expect(text).not.toMatch(/defineProperty\(\s*Symbol\s*,\s*['"](async)?[dD]ispose/);
    }
  });
});
