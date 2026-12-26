import { notImplemented } from '@better-effect/kernel';
import type { ApiRule } from '../lint-api-types.ts';

export const NO_NODE_BUILTINS_IN_ROOT_RULE = 'no-node-builtins-in-root';

export const NODE_BUILTIN_MESSAGE =
  'is a Node builtin that the root entry reaches: move the code that needs it to a subpath entry, so the root entry runs in every runtime (PC-047)';

export const noNodeBuiltinsInRoot: ApiRule = {
  id: NO_NODE_BUILTINS_IN_ROOT_RULE,
  check: notImplemented,
};
