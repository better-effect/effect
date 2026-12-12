import { NamedError } from './named-error.ts';

export const RESOURCE_OUTSIDE_OP_MESSAGE =
  'resource needs a running op: take it with await use() inside an op body';

/**
 * The defect a resource ends with when no op is running to release it.
 *
 * @see https://better-effect.dev/api/core/ResourceOutsideOp
 */
export class ResourceOutsideOp extends NamedError('ResourceOutsideOp')<{
  readonly message: string;
}> {
  constructor() {
    super({ message: RESOURCE_OUTSIDE_OP_MESSAGE });
  }
}
