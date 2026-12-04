import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noUnusedDepsRule } from '../../src/rules/no-unused-deps.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const removal = (line: number, column: number, output: string): ExpectedReport => ({
  ...reportAt('unusedDep', line, column),
  suggestions: [{ messageId: 'unusedDep', output }],
});

const OP = "import { op } from '@better-effect/core';";
const DB = 'interface Db { read(): Promise<string> }';
const CLOCK = 'interface Clock { now(): number }';
const STORE = 'type Store = { get(key: string): string };';

const valid: ValidCase[] = [
  // @rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
  {
    name: '[no-unused-deps] valid, every declared dep is read',
    code: lines(
      OP,
      DB,
      CLOCK,
      STORE,
      'export const a = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps }) => deps.clock.now() + (await deps.db.read()).length);',
      'export const b = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps: { db, clock: c } }) => c.now() + (await db.read()).length);',
      "export const c = op<{ deps: { store: Store; 'clock': Clock } }>()(async function c({ deps: d }) {",
      '  const { clock } = d;',
      "  return clock.now() + d.store.get('k').length;",
      '});',
    ),
  },
  // @rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
  {
    name: '[no-unused-deps] valid, deps used whole are silent: passed to a call, spread, indexed by a computed key, collected by a rest element, or the context passed whole',
    code: lines(
      OP,
      DB,
      CLOCK,
      'declare function helper(value: unknown): number;',
      'declare const key: "db" | "clock";',
      'export const a = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps }) => helper(deps));',
      'export const b = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps }) => helper({ ...deps }));',
      'export const c = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps }) => helper(deps[key]));',
      'export const d = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps: { db, ...rest } }) => helper([db, rest]));',
      'export const e = op<{ deps: { db: Db; clock: Clock } }>()(async (ctx) => helper(ctx));',
      'export const f = op<{ deps: { db: Db; clock: Clock } }>()(async ({ fail, ...rest }) => helper([fail, rest]));',
      'export const g = op<{ deps: { db: Db; clock: Clock } }>()(async (ctx) => helper(ctx.deps));',
      'export const h = op<{ deps: { db: Db; clock: Clock } }>()(async ({ deps }) => { const all = deps; return helper(all); });',
    ),
  },
  // @rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
  {
    name: '[no-unused-deps] valid, a body that reaches `use` is silent, because `use(sub)` hands the declared deps on to the sub-op',
    code: lines(
      OP,
      DB,
      CLOCK,
      'declare const sub: () => Promise<number>;',
      'export const a = op<{ deps: { db: Db; clock: Clock } }>()(async ({ use }) => use(sub as never));',
      'export const b = op<{ deps: { db: Db; clock: Clock } }>()(async (ctx) => ctx.use(sub as never));',
    ),
  },
  // @rule:no-unused-deps @catalogue:59 @fix:none @G8-EA-07
  {
    name: '[no-unused-deps] valid, not judged (syntax-subset): a spec or deps from a named type or an intersection, `op()` without a type argument, a body that is not a function, an `op` not imported from core',
    code: lines(
      OP,
      DB,
      CLOCK,
      'type AppDeps = { db: Db; clock: Clock };',
      'type Spec = { deps: AppDeps };',
      'declare const handler: () => Promise<number>;',
      'export const a = op<{ deps: AppDeps }>()(async () => 1);',
      'export const b = op<Spec>()(async () => 1);',
      'export const c = op<{ deps: { db: Db } & { clock: Clock } }>()(async () => 1);',
      'export const d = op()(async () => 1);',
      'export const e = op<{ deps: { db: Db } }>()(handler);',
      'declare function local<S>(): (body: () => Promise<number>) => S;',
      'export const f = local<{ deps: { db: Db } }>()(async () => 1);',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] a dep the body never reads is reported on its key, the suggestion removes it',
    code: lines(
      OP,
      DB,
      CLOCK,
      'export const load = op<{ deps: { db: Db; clock: Clock } }>()(async function load({ deps }) {',
      '  return deps.db.read();',
      '});',
    ),
    errors: [
      removal(
        4,
        42,
        lines(
          OP,
          DB,
          CLOCK,
          'export const load = op<{ deps: { db: Db } }>()(async function load({ deps }) {',
          '  return deps.db.read();',
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] a destructured parameter reads only the keys it names; a member followed by another member is removed up to the next one',
    code: lines(
      OP,
      DB,
      CLOCK,
      'export const stamp = op<{',
      '  deps: {',
      '    db: Db;',
      '    clock: Clock;',
      '  };',
      '}>()(async ({ deps: { clock } }) => clock.now());',
    ),
    errors: [
      removal(
        6,
        5,
        lines(
          OP,
          DB,
          CLOCK,
          'export const stamp = op<{',
          '  deps: {',
          '    clock: Clock;',
          '  };',
          '}>()(async ({ deps: { clock } }) => clock.now());',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] an alias of deps, a destructuring in the body and a bracket read with a string count as reads',
    code: lines(
      OP,
      'type Port = { send(text: string): void };',
      'export const notify = op<{ deps: { log: Port; audit: Port; mail: Port; } }>()(async ({ deps: d, signal }) => {',
      '  const { log } = d;',
      '  log.send(String(signal.aborted));',
      "  d['audit'].send('done');",
      '});',
    ),
    errors: [
      removal(
        3,
        60,
        lines(
          OP,
          'type Port = { send(text: string): void };',
          'export const notify = op<{ deps: { log: Port; audit: Port; } }>()(async ({ deps: d, signal }) => {',
          '  const { log } = d;',
          '  log.send(String(signal.aborted));',
          "  d['audit'].send('done');",
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] a context parameter reads deps through `ctx.deps`, with the alias import `op as build`',
    code: lines(
      "import { op as build } from '@better-effect/core';",
      STORE,
      'export const read = build<{ deps: { store: Store; cache: Store } }>()(async (ctx) => {',
      '  const { store } = ctx.deps;',
      "  return ctx.now() > 0 ? store.get('a') : ctx.deps.store.get('b');",
      '});',
    ),
    errors: [
      removal(
        3,
        51,
        lines(
          "import { op as build } from '@better-effect/core';",
          STORE,
          'export const read = build<{ deps: { store: Store } }>()(async (ctx) => {',
          '  const { store } = ctx.deps;',
          "  return ctx.now() > 0 ? store.get('a') : ctx.deps.store.get('b');",
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] exceptional, a body without a context parameter leaves every dep unread; the only member turns the literal into `{}`',
    code: lines(
      OP,
      STORE,
      "export const ping = op<{ deps: { store: Store } }>()(async () => 'pong');",
    ),
    errors: [
      removal(
        3,
        34,
        lines(OP, STORE, "export const ping = op<{ deps: {} }>()(async () => 'pong');"),
      ),
    ],
    output: null,
  },
  // @rule:no-unused-deps @catalogue:59 @fix:suggest @G8-EA-07
  {
    name: '[no-unused-deps] exceptional, two unread deps are each reported with their own suggestion',
    code: lines(
      OP,
      STORE,
      'export const ping = op<{ deps: { a: Store; b: Store } }>()(async ({ signal }) => String(signal.aborted));',
    ),
    errors: [
      removal(
        3,
        34,
        lines(
          OP,
          STORE,
          'export const ping = op<{ deps: { b: Store } }>()(async ({ signal }) => String(signal.aborted));',
        ),
      ),
      removal(
        3,
        44,
        lines(
          OP,
          STORE,
          'export const ping = op<{ deps: { a: Store } }>()(async ({ signal }) => String(signal.aborted));',
        ),
      ),
    ],
    output: null,
  },
];

runRuleCases(
  'no-unused-deps',
  noUnusedDepsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
