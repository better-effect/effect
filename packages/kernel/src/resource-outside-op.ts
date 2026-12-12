import { NamedError } from './named-error.ts';

export const RESOURCE_OUTSIDE_OP_MESSAGE =
  'resource needs a running op: take it with await use() inside an op body';

export class ResourceOutsideOp extends NamedError('ResourceOutsideOp')<{
  readonly message: string;
}> {
  constructor() {
    super({ message: RESOURCE_OUTSIDE_OP_MESSAGE });
  }
}
