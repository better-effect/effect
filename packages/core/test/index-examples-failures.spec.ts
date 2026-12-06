import { describe, expect, it } from '@rstest/core';
import { NamedError, asResult, op, recover, run, settle } from '../src/index.ts';
import type { Clock, Op } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { classifyingAirlock } from '../../kernel/test/support/classifying-airlock.ts';
import { flush, throwNow, throwing, untilAborted } from '../../kernel/test/support/ops.ts';
import { DbError, Forbidden, NotFound } from './support/entry-fixtures.ts';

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
  const dbCall = classifyingAirlock((cause) => new DbError({ cause }));
  const decodeUser = (row: unknown) =>
    op('decodeUser')(() =>
      isUserRow(row)
        ? Promise.resolve(row)
        : throwNow(new Error('users row has an unexpected shape')),
    );
  const loadUser = (id: string) =>
    op<{ errors: NotFound | DbError; deps: { db: Db } }>('loadUser')(async (ctx) => {
      const rows = await ctx.use(dbCall((signal) => ctx.deps.db.query('select', [id], { signal })));
      if (rows.length === 0) return ctx.fail(new NotFound({ id }));
      return ctx.use(decodeUser(rows[0]));
    });
  const adminPage = (id: string) =>
    op<{
      errors: NotFound | DbError | Forbidden;
      deps: { db: Db };
    }>('adminPage')(async (ctx) => {
      const user = await ctx.use(loadUser(id));
      if (!user.admin) return ctx.fail(new Forbidden());
      return { user, at: ctx.now() };
    });
  const page = (id: string) => recover(adminPage(id), { Forbidden: () => '/login' as const });
  return { loadUser, adminPage, page };
}

describe('core/index', () => {
  it('[new] ex1 declared errors and deps, recover removes the handled tag', async () => {
    const { page } = userFixtures();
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
    if (missing.kind !== 'failure') throw new Error('expected outcome kind failure');
    expect(missing.error).toBeInstanceOf(NotFound);
    const boom = await run(page('boom'), { db });
    expect(boom.kind).toBe('failure');
    if (boom.kind !== 'failure') throw new Error('expected outcome kind failure');
    expect(boom.error).toBeInstanceOf(DbError);
    expect(boom.error).toHaveProperty('cause', new Error('down'));
  });

  it('[new] ex1 a row of the wrong shape is a defect, not a typed failure', async () => {
    const { page } = userFixtures();
    const outcome = await run(page('bad'), {
      db: fakeDb({ bad: [{ id: 7 }] }),
    });
    expect(outcome.kind).toBe('defect');
    if (outcome.kind !== 'defect') throw new Error('expected outcome kind defect');
    expect(outcome.defect).toBeInstanceOf(Error);
    expect(outcome.defect).toHaveProperty('message', 'users row has an unexpected shape');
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
        () => op<{ errors: NotFound }>('index-711')((ctx) => ctx.fail(new NotFound({ id: 'x' }))),
      ],
      [
        'with DbError',
        () => op<{ errors: DbError }>('index-720')((ctx) => ctx.fail(new DbError({ cause: 1 }))),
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
        const bugReply = reply?.status === 500;
        expect(bugReply ? reported[0] : undefined).toBe(bugReply ? bug : undefined);
        expect(bugReply ? [] : reported).toEqual([]);
      });
    }

    it('[new] ex2 run never rejects for any ending and the switch is exhaustive', async () => {
      const controller = abortController();
      controller.abort('stop');
      const failing = op<{ errors: NotFound }>('failing')((ctx) =>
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
      if (outcome.kind !== 'defect') throw new Error('expected outcome kind defect');
      expect(outcome.defect).toBe(crash);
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
      if (outcome.kind !== 'defect') throw new Error('expected outcome kind defect');
      expect(outcome.defect).toBe(m);
    });
  });
});
