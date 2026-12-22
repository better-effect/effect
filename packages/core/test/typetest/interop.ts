import { all, idempotent, op, race, timeout } from '../../src/index.ts';
import type { Op, TimeoutLimitError } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import { asOp } from '../../../kernel/test/support/call.ts';

const byHand = asOp<number>(async () => Promise.resolve({ kind: 'ok', value: 1 }));

typeOnly(() => {
  const assigned: Op<number> = byHand;
  expectType<Op<number>>()(assigned);
  const joined: Op<number[]> = all([byHand, byHand]);
  expectType<Op<number[]>>()(joined);
  const raced: Op<number> = race([byHand, byHand]);
  expectType<Op<number>>()(raced);
  const limited: Op<number, TimeoutLimitError> = timeout(byHand, 1);
  expectType<Op<number, TimeoutLimitError>>()(limited);
  expectType<true>()(idempotent(byHand).idempotent);
  return op('useByHand')(async (ctx) => ctx.use(byHand));
});
