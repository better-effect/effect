import { all, idempotent, op, race, timeout } from '../../src/index.ts';
import type { Op, Result, RunContext, TimeoutLimitError } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';

declare const byHand: (deps: object, ctx?: RunContext) => Promise<Result<number, never>>;

typeOnly(() => {
  const asOp: Op<number> = byHand;
  expectType<Op<number>>()(asOp);
  const joined: Op<number[]> = all([byHand, byHand]);
  expectType<Op<number[]>>()(joined);
  const raced: Op<number> = race([byHand, byHand]);
  expectType<Op<number>>()(raced);
  const limited: Op<number, TimeoutLimitError> = timeout(byHand, 1);
  expectType<Op<number, TimeoutLimitError>>()(limited);
  expectType<true>()(idempotent(byHand).idempotent);
  return op('useByHand')(async (ctx) => ctx.use(byHand));
});
