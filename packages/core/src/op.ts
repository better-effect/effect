// op: builder for typed ops. Stub: the signature is final, the body is not written yet.
/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-generated-empty-object-type -- final signatures use {} as the empty deps default */
import type { Op, OpContext, OpSpec, SpecDeps, SpecErrors } from './types.ts';

function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

export function op<Spec extends OpSpec = {}>(): <A>(
  body: (ctx: OpContext<SpecErrors<Spec>, SpecDeps<Spec>>) => Promise<A>,
) => Op<A, SpecErrors<Spec>, SpecDeps<Spec>> {
  return notImplemented();
}
