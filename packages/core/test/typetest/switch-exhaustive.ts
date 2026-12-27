import { run } from '../../src/index.ts';
import type { Op } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import type { NotFound } from './fixtures.ts';

typeOnly(async (target: Op<number, NotFound>) => {
  const outcome = await run(target);
  switch (outcome.kind) {
    case 'ok':
      return outcome.value;
    case 'failure':
      expectType<NotFound>()(outcome.error);
      expectType<readonly unknown[] | undefined>()(outcome.errors);
      return 0;
    case 'defect':
      expectType<unknown>()(outcome.defect);
      return 1;
    case 'aborted':
      expectType<unknown>()(outcome.reason);
      return 2;
    default:
      return outcome satisfies never;
  }
});

typeOnly(async (target: Op<number, NotFound>) => {
  const outcome = await run(target);
  if (outcome.kind === 'ok') return outcome.value;
  if (outcome.kind === 'failure') return 0;
  if (outcome.kind === 'defect') return 1;
  // @ts-expect-error -- the aborted kind is not handled
  return outcome satisfies never;
});

typeOnly(async (target: Op<number, NotFound>) => {
  const outcome = await run(target);
  // @ts-expect-error -- the ok and aborted kinds have no error field
  return outcome.error;
});
