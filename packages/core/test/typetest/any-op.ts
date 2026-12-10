import { op, settle, timeout } from '../../src/index.ts';
import type { AnyOp, Deps, ErrorOf, Op, ValueOf } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { adminPage, loadUser } from './fixtures.ts';

declare const unknownOp: Op<unknown, unknown, never>;
declare const anyValue: ValueOf<AnyOp>;
declare const anyError: ErrorOf<AnyOp>;
declare const anyDeps: Deps<AnyOp>;

typeOnly(() => {
  expectType<AnyOp>()(unknownOp);
  expectType<unknown>()(anyValue);
  expectType<unknown>()(anyError);
  expectType<never>()(anyDeps);
  const members: AnyOp[] = [
    loadUser('1'),
    adminPage('1'),
    op('plain')(async () => Promise.resolve(1)),
    timeout(loadUser('1'), 1),
    settle(loadUser('1')),
  ];
  expectType<AnyOp[]>()(members);
});
