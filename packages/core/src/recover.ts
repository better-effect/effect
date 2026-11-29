/* eslint-disable @typescript-eslint/no-unused-vars -- stub: parameters are used once the body exists */
// recover: handles typed failures by their _tag; handled tags leave the failure union.
import type { AnyOp, ErrorOf, Handlers, Recovered, UnknownTags } from './types.ts';

export function recover<O extends AnyOp, H extends Handlers<ErrorOf<O>>>(
  _op: O,
  _handlers: H,
  ..._unknownTags: UnknownTags<ErrorOf<O>, H>
): Recovered<O, H> {
  throw new Error('not implemented');
}
