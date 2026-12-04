import { op } from '../../src/op.ts';
import { run } from '../../src/run.ts';
import { defectOf } from './ops.ts';

export async function thrownBy(thunk: () => unknown): Promise<unknown> {
  return defectOf(await run(op('thrown-by')(() => Promise.resolve(thunk()))));
}

export async function rejectionOf(pending: PromiseLike<unknown>): Promise<unknown> {
  return defectOf(await run(op('rejection-of')(() => Promise.resolve(pending))));
}
